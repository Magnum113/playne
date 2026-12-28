import { createEffects } from './combat-audio.js';
import { relativeMotor, roadside } from './acoustics.js';
import { moisture } from './asphalt.js';
import { motors, sampleRate, motorRPM, revFraction } from './motors.js';
import { AudioListener, PositionalAudio } from 'three';
import { clamp, sm } from './course.js';

// Веб-версия загружает только машины на старте и те, которые слушают в гараже.
// В автономном HTML Vite встраивает эти же фрагменты без сетевых запросов.
const banks = import.meta.glob('../sound/recordings/*.json', { import: 'default' });
const buffers = new Map();
const expanded = Float32Array.from({ length: 256 }, (_, i) => {
  const x = (i - 128) / 127;
  return (Math.sign(x) * (128 ** Math.abs(x) - 1)) / 127;
});
let ctx, out, listener, noise, road, rumble, scrub, tyre, preview, crashBus;
let effects, enginesBus, field, air, room;
let lastLanding = 0;
let active = null;
let engines = [];
let enabled = true;
try {
  enabled = localStorage.getItem('rally.sound') !== 'off';
} catch {}
export const audible = () => enabled;
function unpack(code, rate) {
  const bytes = atob(code);
  const buffer = ctx.createBuffer(1, bytes.length, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bytes.length; i++) data[i] = expanded[bytes.charCodeAt(i)];
  return buffer;
}

function decode(id) {
  if (!buffers.has(id)) {
    const load = banks['../sound/recordings/' + motors[id].key + '.json'];
    const pending = load()
      .then((bank) => bank.map(([rpm, code]) => ({ rpm, buffer: unpack(code, sampleRate) })))
      .catch((error) => {
        buffers.delete(id);
        console.warn('Не загрузился звук мотора', motors[id].key, error);
        return null;
      });
    buffers.set(id, pending);
  }
  return buffers.get(id);
}

export function prepare(grid, battle = false) {
  if (!enabled || !ctx) return;
  effects.prepare(battle);
  for (const id of grid) decode(id);
}

function gain(to, level = 0) {
  const g = ctx.createGain();
  g.gain.value = level;
  g.connect(to);
  return g;
}
function filter(to, type, f, q) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = f;
  node.Q.value = q;
  node.connect(to);
  return node;
}
function set(param, value, t, lag = 0.026) {
  param.setTargetAtTime(value, t, lag);
}

function startAudio() {
  try {
    if (!ctx) {
      listener = new AudioListener();
      ctx = listener.context;
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -11;
      limit.knee.value = 9;
      limit.ratio.value = 5;
      limit.attack.value = 0.005;
      limit.release.value = 0.17;
      limit.connect(ctx.destination);
      out = gain(limit);
      field = gain(out, 1);
      enginesBus = gain(field, 1);
      effects = createEffects(ctx, field, unpack);
      listener.gain.disconnect();
      listener.gain.connect(enginesBus);
      // Система координат смещается вместе с пилотом, слушатель всегда в нуле.
      listener.updateMatrixWorld(true);
      listener.timeDelta = 0.022;
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      air = source;
      source.buffer = noise;
      source.loop = true;
      road = gain(out);
      source.connect(filter(road, 'bandpass', 1180, 0.65));
      rumble = gain(out);
      source.connect(filter(rumble, 'lowpass', 212, 0.8));
      scrub = gain(out);
      tyre = filter(scrub, 'bandpass', 810, 8.5);
      source.connect(tyre);
      source.start();
      crashBus = Array.from({ length: 5 }, () => positioned(3.6, 0.65));
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function toggle() {
  enabled = !enabled;
  try {
    localStorage.setItem('rally.sound', enabled ? 'on' : 'off');
  } catch {}
  if (enabled) wake();
  else silence();
}
export function wake() {
  if (enabled) startAudio();
}
export function silence() {
  if (!ctx) return;
  set(out.gain, 0, ctx.currentTime, 0.009);
  effects.stop();
  room?.silence();
  set(enginesBus.gain, 1, ctx.currentTime);
  for (const voice of engines) voice?.stop();
  engines = [];
  active = null;
  stopPreview();
}

function positioned(distance, falloff) {
  const pan = new PositionalAudio(listener);
  pan.panner.panningModel = 'equalpower';
  pan.setDistanceModel('inverse');
  pan.setRefDistance(distance);
  pan.setRolloffFactor(falloff);
  const input = ctx.createGain();
  pan.setNodeSource(input);
  return {
    input,
    move(me, x, y, z) {
      const dx = x - me.x,
        dz = z - me.z,
        s = Math.sin(me.h),
        c = Math.cos(me.h);
      pan.position.set(dx * c + dz * s, y - me.y - 1.11, dz * c - dx * s);
      pan.updateMatrixWorld(true);
    },
    release() {
      pan.disconnect();
      pan.gain.disconnect();
    },
  };
}

function burst(to, type, f, end, q, level, duration, delay = 0) {
  const t = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  const env = gain(to);
  const band = filter(env, type, f, q);
  source.buffer = noise;
  source.connect(band);
  band.frequency.setValueAtTime(f, t);
  band.frequency.exponentialRampToValueAtTime(end, t + duration);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(level, t + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  source.start(t, Math.random());
  source.stop(t + duration + 0.01);
  source.onended = () => {
    source.disconnect();
    band.disconnect();
    env.disconnect();
  };
}
function note(to, from, end, level, duration, delay = 0) {
  const t = ctx.currentTime + delay;
  const tone = ctx.createOscillator(),
    amp = gain(to);
  tone.frequency.setValueAtTime(from, t);
  tone.frequency.exponentialRampToValueAtTime(end, t + duration);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(level, t + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  tone.connect(amp);
  tone.start(t);
  tone.stop(t + duration + 0.01);
  tone.onended = () => {
    tone.disconnect();
    amp.disconnect();
  };
}
export function beep(start = false) {
  if (!ctx || !enabled) return;
  set(out.gain, 0.72, ctx.currentTime, 0.008);
  note(out, start ? 1040 : 570, start ? 1040 : 570, 0.158, start ? 0.54 : 0.22);
}

function voice(id, index, recordings) {
  const spec = motors[id];
  const spatial = index > 0 ? positioned(4.5, 1.15) : null;
  const fieldPos = {};
  const bus = gain(spatial?.input ?? enginesBus);
  const tone = filter(bus, 'lowpass', 2200, 0.65);
  // Положительные обороты — разгон, отрицательные — накат. Последний
  // фрагмент содержит настоящий сброс выхлопа, его зацикливать нельзя.
  const roll = recordings.findIndex(({ rpm }) => rpm < 0);
  const cutSample = recordings.at(-1).buffer;
  const loopGains = recordings.slice(0, -1).map(({ rpm, buffer }, j) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const g = gain(tone);
    source.connect(g);
    source.start(ctx.currentTime, buffer.duration * (((j + index * 3) * 0.233) % 1));
    return { rpm: Math.abs(rpm), g, source };
  });
  function exhaust(rev, volume) {
    const transient = ctx.createBufferSource();
    transient.buffer = cutSample;
    transient.playbackRate.value = 0.8 + 0.33 * rev;
    const channel = gain(bus, volume);
    transient.connect(channel);
    transient.start();
    transient.onended = () => {
      transient.disconnect();
      channel.disconnect();
    };
  }
  function mix(first, end, rpm, level, t) {
    let a = first;
    while (a < end - 2 && loopGains[a + 1].rpm < rpm) a++;
    const blend = clamp((rpm - loopGains[a].rpm) / (loopGains[a + 1].rpm - loopGains[a].rpm));
    for (let n = first; n < end; n++) {
      const { source, rpm: base, g } = loopGains[n];
      const weight =
        level *
        (n === a ? Math.cos(blend * Math.PI * 0.5) : n === a + 1 ? Math.sin(blend * Math.PI * 0.5) : 0);
      if (weight || g.gain.value > 0.001) set(source.playbackRate, clamp(rpm / base, 0.4, 2.4), t, 0.023);
      if (weight || g.gain.value > 0.00001) set(g.gain, weight, t, 0.026);
    }
  }
  const turbo = spec.turbo > 0 ? ctx.createOscillator() : null;
  const spool = turbo ? gain(bus) : null;
  if (turbo) {
    turbo.connect(spool);
    turbo.start();
  }
  // В салоне слышна коробка. Под тягой в гоночных машинах выше тон
  // зацепления, при смене передачи частота следует за оборотами.
  const transmission = !spatial ? ctx.createOscillator() : null;
  const mesh = transmission ? gain(bus) : null;
  if (transmission) {
    transmission.connect(mesh);
    transmission.start();
  }
  let lastGear = null,
    lastGas = 0,
    shift = -1,
    gasCut = -1;
  let previousT = -1;
  function adjust(c, me, waiting, cut) {
    const t = ctx.currentTime;
    if (t - previousT < 0.011 && t >= previousT) return;
    previousT = t;
    let doppler = 1,
      fade = 1;
    if (spatial) {
      relativeMotor(me, c, fieldPos);
      fade = 1 - sm(fieldPos.distance, 44, 86);
      doppler = fieldPos.rate;
      spatial.move(me, c.x, c.y + 0.44, c.z);
    }
    const gas = waiting ? 0 : c.thr;
    const rev = revFraction(c.rpm);
    if (lastGear !== null && c.g !== lastGear && !waiting) {
      shift = t;
      if (gas > 0.12 && fade > 0.12) {
        exhaust(rev, c.g > lastGear ? 0.86 : 0.5);
      }
    }
    if (lastGas > 0.64 && gas < 0.17 && rev > 0.43 && t - gasCut > 0.37) {
      gasCut = t;
      if (spec.turbo) burst(bus, 'bandpass', 3700, 1020, 2.4, spec.turbo * 0.48, 0.36);
      if (t - shift > 0.16 && fade > 0.12) exhaust(rev, 0.46 + 0.51 * rev);
    }
    lastGear = c.g;
    lastGas = gas;
    const load = gas * (0.22 + 0.78 * sm(t - shift, 0.035, 0.16));
    const rpm = motorRPM(spec, c.rpm) * doppler;
    const coast = (1 - load) * sm(rev, 0.13, 0.43);
    mix(0, roll, rpm, Math.sqrt(1 - coast), t);
    mix(roll, loopGains.length, rpm, Math.sqrt(coast), t);
    const cutoff = 760 + (1950 + spec.brightness * 4550) * (0.23 + 0.77 * load) * (0.42 + 0.75 * rev);
    set(tone.frequency, spatial ? Math.min(cutoff, fieldPos.filter) : cutoff, t, 0.043);
    if (turbo) {
      set(turbo.frequency, 1250 + rev * 2960, t, 0.136);
      set(spool.gain, 0.009 * spec.turbo * load * sm(rev, 0.27, 0.87), t, 0.099);
    }
    if (transmission) {
      set(transmission.frequency, Math.min(3900, rpm * (0.143 + 0.068 * spec.gears)), t, 0.024);
      set(mesh.gain, 0.009 * spec.gears * sm(rev, 0.27, 0.87) * (0.31 + 0.69 * load), t, 0.038);
    }
    const loud = (spatial ? 0.39 : 1) * (0.42 + 0.21 * rev + 0.42 * load);
    set(bus.gain, cut ? 0 : loud * fade, t, 0.022);
  }
  return {
    adjust,
    stop() {
      const t = ctx.currentTime;
      set(bus.gain, 0, t, 0.006);
      for (const { source } of loopGains) source.stop(t + 0.055);
      turbo?.stop(t + 0.055);
      transmission?.stop(t + 0.055);
      loopGains[0].source.onended = () => {
        bus.disconnect();
        tone.disconnect();
        spatial?.release();
      };
    },
  };
}

let hitIndex = 0;
export function crash(force, at, kind, me) {
  if (!ctx || !enabled || kind === 'Blast') return;
  if (effects.crash(force, at, kind, me)) return;
  const channel = crashBus[hitIndex++ % crashBus.length];
  const dest = at && me ? channel.input : field;
  if (at && me) channel.move(me, at.x, at.y + 0.44, at.z);
  const level = clamp(0.15 + force * 1.76, 0.14, 1);
  burst(dest, 'lowpass', 2400 + force * 4400, 90, 0.98, level, 0.31);
  note(dest, 136, 37, 0.58 * level, 0.28);
  if (kind === 'Window' || kind === 'Glass') {
    for (let i = 0; i < 6; i++)
      burst(dest, 'bandpass', 4800 + i * 860, 1640 + i * 210, 2, 0.35, 0.29, i * 0.034);
  } else if (kind === 'Car' || kind === 'Wall') {
    burst(dest, 'bandpass', 2860, 470, 3, level * 0.8, 0.32, 0.034);
    note(dest, 330, 128, level * 0.18, 0.185, 0.021);
  }
}

// Небольшой лимит одновременных звуков защищает микс от длинной очереди
// при просевшей частоте кадров. Звук столкновений и выстрелов пространственный.
let lastBattle,
  heard = 0;
function fallbackBattleSounds(race, me) {
  const b = race.battle;
  if (b !== lastBattle) {
    lastBattle = b;
    heard = race.shot ? b.seq : 0;
  }
  let fired = 0,
    impact = 0;
  for (let i = b.events.length - 1; i >= 0; i--) {
    const e = b.events[i];
    if (e.seed <= heard || race.frame - e.at > 26) break;
    if (e.type === 'trail' || e.type === 'respawn') continue;
    if (e.type === 'box') {
      note(out, 460, 980, 0.128, 0.129);
      note(out, 780, 1440, 0.084, 0.162, 0.061);
      continue;
    }
    const distance = Math.hypot(me.x - e.x, me.z - e.z);
    const own = !e.i && e.type === 'fire';
    if (distance > 75) continue;
    if (e.type === 'fire' && !own && ++fired > 2) continue;
    if (e.type === 'spark' && (!e.hit || ++impact > 1)) continue;
    const channel = crashBus[hitIndex++ % crashBus.length];
    if (!own) channel.move(me, e.x, e.y, e.z);
    const input = own ? out : channel.input;
    if (e.type === 'wreck' || e.type === 'boom') {
      const size = e.type === 'wreck' ? 1 : 0.71;
      burst(input, 'lowpass', 5300, 72, 0.72, 1.3 * size, 0.84);
      burst(input, 'bandpass', 1180, 151, 1.3, 1.1 * size, 1.04, 0.037);
      note(input, 144, 31, 0.74 * size, 0.61, 0.009);
    } else if (e.type === 'fire' && e.id > 2) {
      burst(input, 'bandpass', 230, 3600, 0.88, 0.57, 0.53);
      burst(input, 'lowpass', 3150, 149, 0.8, 0.82, 0.29);
      note(input, e.id === 5 ? 194 : 114, 47, 0.45, 0.29);
    } else if (e.type === 'fire') {
      const gain = e.id === 1 ? 0.37 : e.id === 2 ? 0.32 : 0.53;
      burst(input, 'highpass', 640, 2760, 0.71, gain, 0.109);
      burst(input, 'bandpass', e.id === 1 ? 950 : 1610, 320, 1.56, gain, 0.164);
      note(input, e.id === 0 ? 215 : 169, 52, 0.51 * gain, 0.129);
    } else if (e.type === 'spark') {
      burst(input, 'bandpass', 6630, 1720, 2, 0.29, 0.12);
      note(input, 1730 + (e.seed % 7) * 150, 632, 0.034, 0.15);
    }
  }
  heard = b.seq;
}

// Двигатель идёт без разрыва при переходе от живой гонки к фронтальной камере.
export function finish(film) {
  if (!enabled || !ctx) return;
  if (active && engines.length) active = film;
  burst(out, 'bandpass', 480, 2150, 0.85, 0.42, 0.3);
  burst(out, 'lowpass', 620, 95, 1, 0.6, 0.54, 0.23);
  note(out, 119, 38, 0.36, 0.44, 0.23);
}

export function rev(race, waiting) {
  if (!enabled || !ctx) return;
  const me = race.cars[0],
    t = ctx.currentTime;
  if (race !== active) {
    silence();
    active = race;
    effects.prepare(!!race.battle);
    if (race.battle) {
      lastBattle = race.battle;
      heard = lastBattle.seq;
      effects.resume(lastBattle);
    }
    lastLanding = race.time;
    const current = (engines = race.grid.map(() => null));
    race.grid.forEach((id, i) => {
      decode(id).then((sounds) => {
        if (sounds && current === engines) current[i] = voice(id, i, sounds);
      });
    });
  }
  const track = race.track || race.circuit?.venue;
  const water = race.water ?? (race.city && !track ? moisture(me.s, me.d) : 0);
  room ??= roadside(ctx, field, out, air);
  room.update(track, me, !race.city, water, waiting);
  if (race.battle) {
    if (!waiting && !effects.battle(race, me)) fallbackBattleSounds(race, me);
    set(enginesBus.gain, effects.engineLevel(), t, 0.051);
  }
  const fade = race.shot ? 1 - sm(race.shot.phase, 0.36, 0.99) : 1;
  set(out.gain, 0.72 * fade, t, 0.028);
  for (let i = 0; i < engines.length; i++)
    engines[i]?.adjust(race.cars[i], me, waiting, race.times[i] !== null || !!race.battle?.units[i].down);
  if (!race.city && !waiting) {
    for (const [at, i, force, landing] of race.hits) {
      if (!landing || i !== 0 || at <= lastLanding || race.time - at > 0.21) continue;
      lastLanding = at;
      const weight = clamp(force / 8);
      note(out, 124, 39, 0.33 * weight, 0.183);
      burst(out, 'lowpass', 780, 121, 1, 0.65 * weight, 0.184);
    }
  }
  set(
    rumble.gain,
    waiting || me.air > 0.018 ? 0 : Math.min(0.43, me.bump * 1.72) * clamp(me.v / 14),
    t,
    0.024,
  );
  set(tyre.frequency, 675 + 6 * me.v + 162 * Math.sin(23 * t) * Math.abs(me.sl), t, 0.045);
  set(scrub.gain, waiting ? 0 : (race.city ? 0.62 : 0.17) * me.skid * Math.min(1, me.v / 19), t, 0.036);
  set(
    road.gain,
    waiting
      ? 0
      : me.air > 0.03
        ? 0.014
        : (race.city ? 0.058 : 0.113) * Math.min(1, me.v / 50) * (1 + 1.86 * Math.abs(me.sl)),
    t,
    0.048,
  );
}

export function stopPreview() {
  if (!preview) return;
  const current = preview;
  preview = null;
  cancelAnimationFrame(current.frame);
  current.motor?.stop();
  current.done();
  set(out.gain, 0, ctx.currentTime, 0.01);
}
export async function previewEngine(id, done, onRPM) {
  stopPreview();
  if (!startAudio()) return done();
  const slot = (preview = { motor: null, done, frame: 0 });
  const recordings = await decode(id);
  if (slot !== preview) return;
  if (!recordings) return stopPreview();
  const motor = (slot.motor = voice(id, 0, recordings));
  const start = ctx.currentTime;
  const until = performance.now() + 6000;
  set(road.gain, 0, ctx.currentTime, 0.012);
  set(rumble.gain, 0, ctx.currentTime, 0.012);
  set(scrub.gain, 0, ctx.currentTime, 0.012);
  set(out.gain, 0.7, ctx.currentTime, 0.02);
  function frame(now) {
    if (slot !== preview) return;
    const t = ctx.currentTime - start;
    if (t > 3.32 || now > until) return stopPreview();
    const revs =
      t < 1.6
        ? sm(t, 0.24, 1.56)
        : t < 2.31
          ? 0.59 + 0.36 * sm(t, 1.64, 2.31)
          : 0.95 * (1 - sm(t, 2.31, 3.43));
    const rpm = 0.16 + 0.855 * revs;
    onRPM(motorRPM(motors[id], rpm));
    motor.adjust({ thr: t > 0.24 && t < 2.3 ? 1 : 0, rpm, g: t < 1.6 ? 0 : 1 }, null, false, false);
    slot.frame = requestAnimationFrame(frame);
  }
  slot.frame = requestAnimationFrame(frame);
}
