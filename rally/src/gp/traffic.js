import { relativeMotor } from '../acoustics.js';
import { sample } from './spec.js';

// A spin or a rear-end collision emits a damage record for both cars.
// Sound the shared contact once, giving the driver's own chassis priority.
export function impactSounds(race, play) {
  const { me, events, track } = race;
  let listener;
  const heard = [];
  for (const own of [true, false]) {
    for (const e of events) {
      if (e.kind !== 'crash' || (e.id === 0) !== own) continue;
      if (!listener) {
        listener = sample(track, me.s, me.d);
        listener.h += me.yaw;
      }
      const offset = e.location === 'rear' ? -1.77 : e.location === 'front' ? 1.77 : 0;
      const at = sample(track, e.s + offset, e.d + 0.87 * e.side);
      if ((at.x - listener.x) ** 2 + (at.z - listener.z) ** 2 > 83 ** 2) continue;
      if (heard.some((h) => (h.x - at.x) ** 2 + (h.z - at.z) ** 2 < 3.6 ** 2)) continue;
      at.other = !own;
      at.wall = race.cars[e.id].lastWall === race.time;
      at.v = e.v;
      heard.push(at);
      play(e.impact, at, listener);
      if (heard.length >= 3) return;
    }
  }
}

// Retain a contender until the next car is noticeably closer. The priority
// bias prevents rapid swaps when three cars trade places at the same corner.
export function nearby(cars, poses, playing, limit, rows = [], pool = []) {
  const me = poses?.[0];
  if (!me) {
    rows.length = 0;
    return rows;
  }
  let count = 0;
  for (let i = 1; i < cars.length; i++) {
    const c = cars[i],
      o = poses[i];
    if (!o || c.dnf || c.finish || c.pitting?.phase === 'stop') continue;
    const dx = o.x - me.x,
      dz = o.z - me.z;
    if (dx * dx + dz * dz > 95 * 95 || Math.abs(o.y - me.y) > 9) continue;
    const row = (pool[count] ??= {});
    rows[count] = row;
    relativeMotor(me, o, row);
    row.index = i;
    row.rank = row.distance - (playing.has(i) ? 5 : 0);
    count++;
  }
  rows.length = count;
  rows.sort((a, b) => a.rank - b.rank || a.index - b.index);
  if (count > limit) rows.length = limit;
  return rows;
}

export function trafficSound(ctx, out, sample) {
  const limit = globalThis.matchMedia?.('(pointer:coarse)').matches ? 2 : 3;
  const slots = new Map(),
    rows = [],
    pool = [];
  let last = -1;
  function join(index, engine) {
    const layer = sample(engine);
    const pan = ctx.createStereoPanner();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = -0.25;
    const mix = ctx.createGain();
    mix.gain.value = 0;
    const voice = ctx.createBufferSource();
    voice.buffer = layer.buffer;
    voice.loop = true;
    voice.connect(tone).connect(mix).connect(pan).connect(out);
    // Offset simultaneous cars using the same recording so that they
    // don't form a single louder, phase-locked source on the grid.
    voice.start(ctx.currentTime, layer.buffer.duration * ((index * 0.618034) % 1));
    voice.onended = () => {
      voice.disconnect();
      tone.disconnect();
      mix.disconnect();
      pan.disconnect();
    };
    return { tone, mix, voice, pan, rpm: layer.rpm };
  }
  function leave(i, t) {
    const current = slots.get(i);
    current.mix.gain.setTargetAtTime(0, t, 0.016);
    current.voice.stop(t + 0.075);
    slots.delete(i);
  }
  function update(cars, poses, inPit, waiting) {
    const t = ctx.currentTime;
    if (last >= 0 && t - last < 0.024) return;
    last = t;
    nearby(cars, poses, slots, limit, rows, pool);
    for (const i of slots.keys()) if (!rows.some((row) => row.index === i)) leave(i, t);
    for (const row of rows) {
      const car = cars[row.index];
      if (!slots.has(row.index)) slots.set(row.index, join(row.index, car.engine));
      const slot = slots.get(row.index);
      const rpm = car.rpm || 4200;
      const load = waiting ? 0.12 : car.gas || 0;
      const passing = 1 + 0.43 * Math.abs(row.pan) * row.level;
      const level = (0.23 + 0.172 * load) * row.level * passing * (inPit ? 0.58 : 1);
      const pitch = Math.max(0.4, Math.min(1.82, (rpm / slot.rpm) * row.rate));
      slot.voice.playbackRate.setTargetAtTime(pitch, t, 0.024);
      slot.pan.pan.setTargetAtTime(row.pan, t, 0.021);
      slot.mix.gain.setTargetAtTime(level, t, 0.032);
      slot.tone.frequency.setTargetAtTime(row.filter * (0.63 + 0.37 * load), t, 0.037);
    }
  }
  function stop() {
    for (const i of slots.keys()) leave(i, ctx.currentTime);
  }
  return { update, stop };
}
