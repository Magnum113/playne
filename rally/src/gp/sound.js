import { AudioContext } from 'three';
import { trafficSound } from './traffic.js';
import { roadside } from '../acoustics.js';
import { createEffects } from '../combat-audio.js';

// Полевые записи и лицензия в src/assets/gp-engines-LICENSE.txt.
// Контекст общий с аудиосистемой обычной гонки. В меню звуковых узлов нет.
let recordings, loading, tools, noise;
const banks = new Map();
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const expanded = Float32Array.from(
  { length: 256 },
  (_, i) => (Math.sign(i - 128) * (128 ** (Math.abs(i - 128) / 127) - 1)) / 127,
);

function unpack(ctx, code, rate) {
  const bytes = atob(code);
  const buffer = ctx.createBuffer(1, bytes.length, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bytes.length; i++) data[i] = expanded[bytes.charCodeAt(i)];
  return buffer;
}

function bank(ctx, engine) {
  const decode = (code) => unpack(ctx, code, recordings.rate);
  if (!tools) {
    tools = recordings.tools.map(decode);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (!banks.has(engine)) {
    const motor = { drive: [], coast: [] };
    for (const [rpm, code] of recordings.motors[engine]) {
      const buffer = decode(code);
      if (rpm === 0) motor.shift = buffer;
      else (rpm > 0 ? motor.drive : motor.coast).push({ rpm: Math.abs(rpm), buffer });
    }
    banks.set(engine, motor);
  }
  return banks.get(engine);
}

function voice(ctx, engine) {
  const motor = bank(ctx, engine);
  const sources = new Set();
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -10;
  master.ratio.value = 6;
  master.knee.value = 8;
  master.attack.value = 0.003;
  master.release.value = 0.1;
  const trim = gain(ctx.destination, 0.79);
  master.connect(trim);

  function gain(dest, value = 0) {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(dest);
    return node;
  }
  function filter(dest, type, hz, q) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(dest);
    return node;
  }
  function play(buffer, dest, loop = true, rate = 1, delay = 0) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.loop = loop;
    src.connect(dest);
    src.start(ctx.currentTime + delay);
    sources.add(src);
    src.onended = () => {
      src.disconnect();
      sources.delete(src);
      if (!sources.size) {
        master.disconnect();
        trim.disconnect();
      }
    };
    return src;
  }
  const out = gain(master);
  out.gain.setTargetAtTime(0.91, ctx.currentTime, 0.012);
  const field = gain(out, 1);
  const tone = filter(field, 'lowpass', 2200, 0.65);
  const loops = (list) =>
    list.map(({ rpm, buffer }) => {
      const amp = gain(tone);
      return { rpm, src: play(buffer, amp), level: amp.gain, active: false };
    });
  const drive = loops(motor.drive);
  const coast = loops(motor.coast);
  // Нижний регистр выхлопа сохраняет нерегулярные пульсации прогревочного круга.
  const exhaust = gain(field);
  const pulses = play(motor.drive[0].buffer, filter(exhaust, 'lowpass', 1180, 0.6));
  const traffic = trafficSound(ctx, field, (name) => {
    const source = bank(ctx, recordings.motors[name] ? name : engine);
    return source.drive.find((layer) => layer.rpm >= 8400) ?? source.drive.at(-1);
  });
  const impacts = createEffects(ctx, field, (code, rate) => unpack(ctx, code, rate));
  impacts.prepare();
  const wind = gain(out),
    tyres = gain(out),
    electric = gain(out);
  const air = play(noise, filter(wind, 'lowpass', 1830, 0.9));
  const rubber = filter(tyres, 'bandpass', 900, 9);
  const whine = filter(electric, 'bandpass', 1800, 55);
  air.connect(rubber);
  air.connect(whine);
  const room = roadside(ctx, field, out, air);

  // Равномощное смешивание двух соседних записей на тяге и на сбросе.
  function mix(layers, rpm, level, t) {
    let a = 0;
    while (a < layers.length - 2 && rpm > layers[a + 1].rpm) a++;
    const blend = clamp((rpm - layers[a].rpm) / (layers[a + 1].rpm - layers[a].rpm));
    const low = blend < 1 ? level * Math.cos((blend * Math.PI) / 2) : 0;
    const high = level * Math.sin((blend * Math.PI) / 2);
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const weight = i === a ? low : i === a + 1 ? high : 0;
      if (weight || layer.active) {
        const rate = clamp(rpm / layer.rpm, 0.43, 1.8);
        if (!layer.active) layer.src.playbackRate.setValueAtTime(rate, t);
        else layer.src.playbackRate.setTargetAtTime(rate, t, 0.017);
        layer.level.setTargetAtTime(weight, t, 0.018);
      }
      layer.active = weight > 0;
    }
  }

  let previousGear,
    wasInPit = false,
    wheelProgress = 0,
    shiftTime = -1,
    last = -1;
  function update({
    rpm,
    gear,
    gas = 0,
    speed = 0,
    skid = 0,
    race,
    positions,
    waiting = false,
    pit = false,
    service = 0,
    boost = 0,
  }) {
    const t = ctx.currentTime;
    const shifted = previousGear != null && previousGear !== gear && !pit;
    if (!shifted && pit === wasInPit && t - last < 0.011) return;
    last = t;
    // Tie each pair of tool sounds to a socket contact. Penalties and a
    // restart from pause cannot trigger both sounds before work begins.
    if (pit && service >= 0.07 && service < 0.28 && wheelProgress < 0.07) {
      play(tools[0], gain(out, 0.55), false, 1);
      play(tools[0], gain(out, 0.3), false, 1.12, 0.065);
    }
    if (pit && service >= 0.663 && service < 0.852 && wheelProgress < 0.663) {
      play(tools[1], gain(out, 0.52), false, 1.05);
      play(tools[1], gain(out, 0.29), false, 0.96, 0.075);
    }
    wheelProgress = pit ? service : 0;
    if (shifted) {
      shiftTime = t;
      play(motor.shift, gain(out, gear > previousGear ? 0.59 : 0.34), false, 0.96 + 0.08 * gas);
    }
    previousGear = gear;
    wasInPit = pit;
    rpm = clamp(rpm || 3600, 2800, 12900);
    const rev = clamp((rpm - 3600) / 9000);
    const pace = clamp(Math.abs(speed) / 92);
    const load = pit ? 0 : gas * (0.18 + 0.82 * clamp((t - shiftTime - 0.027) / 0.06));
    const roll = clamp((rpm - 4100) / 2650) * (1 - load);
    const volume = pit ? 0.21 : 0.3 + 0.17 * rev + 0.4 * load;
    mix(drive, rpm, volume * Math.sqrt(1 - roll), t);
    mix(coast, rpm, volume * Math.sqrt(roll), t);
    tone.frequency.setTargetAtTime(1580 + 1960 * rev + 4700 * load, t, 0.026);
    pulses.playbackRate.setTargetAtTime(rpm / 7200, t, 0.018);
    exhaust.gain.setTargetAtTime((0.23 + 0.43 * load) * rev, t, 0.022);
    wind.gain.setTargetAtTime(0.36 * pace ** 1.25, t, 0.06);
    rubber.frequency.setTargetAtTime(765 + 405 * pace + 90 * Math.sin(17 * t), t, 0.036);
    tyres.gain.setTargetAtTime(0.95 * skid * clamp(pace * 6), t, 0.03);
    whine.frequency.setTargetAtTime(1410 + 2970 * rev + 270 * boost, t, 0.027);
    electric.gain.setTargetAtTime((0.16 * load + 0.43 * boost) * rev, t, 0.065);
    if (race) {
      traffic.update(race.cars, positions, pit, waiting);
      room.update(race.track, race.me, false, race.water, waiting);
    }
  }

  function hit(force = 0.3, at, me) {
    const impact = clamp(force > 1 ? force / 26 : force, 0.08, 1);
    const real = impacts.crash(0.56 * impact, at, at?.wall ? 'Wall' : 'Car', me);
    // Keep the low thump for our own chassis only. Impacts further away
    // are already filtered, delayed and panned by the positional mixer.
    if (at?.other) return;
    const t = ctx.currentTime;
    function burst(type, from, to, level, duration) {
      const amp = gain(out);
      const band = filter(amp, type, from, 1.2);
      band.frequency.exponentialRampToValueAtTime(to, t + duration);
      amp.gain.linearRampToValueAtTime(level * Math.sqrt(impact), t + 0.003);
      amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      const source = play(noise, band, false, 0.92 + 0.16 * Math.random());
      source.stop(t + duration);
    }
    burst('bandpass', 260, 74, real ? 0.94 : 1.95, 0.26);
    if (!real) {
      burst('lowpass', 4700, 65, 1.05, 0.36);
      burst('bandpass', 5100, 880, 0.58, 0.2 + 0.18 * impact);
    }
  }
  function stop() {
    const t = ctx.currentTime;
    out.gain.setTargetAtTime(0, t, 0.006);
    room.dispose();
    traffic.stop();
    impacts.stop();
    for (const source of sources) source.stop(t + 0.045);
  }
  return { engine, update, hit, stop };
}

export function createSound() {
  let ctx,
    current,
    enabled = true;
  function wake() {
    if (!enabled) return;
    try {
      ctx ??= AudioContext.getContext();
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      return;
    }
    loading ??= import('../../sound/gp/field.json')
      .then(({ default: data }) => {
        recordings = data;
        // No base64 decoding while a new engine comes past at speed.
        for (const engine of Object.keys(data.motors)) bank(ctx, engine);
      })
      .catch((error) => {
        loading = null;
        console.warn('Не загрузились звуки болидов', error);
      });
    return loading;
  }
  function stop() {
    current?.stop();
    current = null;
  }
  function setEnabled(on) {
    enabled = !!on;
    if (enabled) wake();
    else stop();
  }
  function update(state) {
    if (!enabled || !ctx || !recordings) return;
    const engine = Array.isArray(recordings.motors[state.engine]) ? state.engine : 'Ferrari';
    if (current?.engine !== engine) {
      stop();
      current = voice(ctx, engine);
    }
    current.update(state);
  }
  return { wake, setEnabled, update, hit: (force, at, me) => current?.hit(force, at, me), stop };
}
