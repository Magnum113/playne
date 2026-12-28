import { venues } from './gp/venues.js';
import { Z } from './plan.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const wrap = (s, length) => s - Math.floor(s / length) * length;
const band = (s, a, b, d) => clamp(Math.min(s - a, b - s) / d);
const closest = (s, center, length) => Math.abs(wrap(s - center + 0.5 * length, length) - 0.5 * length);

// All coordinates are in the listener's car frame. Keep the two units at
// very low speed well behaved even when the cars overlap after a reset.
export function relativeMotor(me, other, out = {}) {
  const x = other.x - me.x,
    z = other.z - me.z,
    y = other.y - me.y;
  const d = Math.sqrt(x * x + y * y + z * z);
  const a = Math.sin(me.h),
    b = Math.cos(me.h);
  const dx = (other.vx || 0) - (me.vx || 0),
    dz = (other.vz || 0) - (me.vz || 0);
  const radial = clamp((x * dx + z * dz) / Math.max(d, 1.3), -54, 60);
  out.distance = d;
  out.rate = 343 / (343 + radial);
  out.pan = clamp((x * b + z * a) / Math.max(1.95, d * 0.84), -0.96, 0.96);
  out.back = clamp((z * b - x * a) / Math.max(2, d));
  out.filter = clamp((10400 - 4530 * out.back) / (1 + 0.061 * d), 810, 10900);
  out.level = clamp((95 - d) / 43) / (1 + 0.117 * Math.max(d - 2.6, 0));
  return out;
}

// The same track metadata is used for a Grand Prix, a road car on the
// circuit and a combat race. Open snow and the rocky pass are distinct.
export function acousticZone(track, car, winter = false, out = {}) {
  const s = Number.isFinite(car.s) ? car.s : 0;
  const lateral = car.d || 0;
  let room = 0,
    wall = 0,
    side = 0,
    kerb = 0,
    gravel = 0;
  if (winter) {
    const cliff = band(s, Z.rocks[0] - 19, Z.rocks[1] + 20, 24);
    const trees = Math.max(band(s, ...Z.pines, 35), band(s, ...Z.avenue, 23), band(s, ...Z.dark, 18));
    wall = 0.025 + trees * 0.13 + cliff * 0.35;
    side = 0.47 * cliff;
    gravel = clamp((Math.abs(lateral) - 2.36) / 1.62);
  } else if (!track || track.key === 'port') {
    const t = wrap(s, track?.length || 2000);
    room = band(t, 580, 735, 16);
    wall = 0.15 + 0.19 * band(t, 348, 891, 41) + 0.29 * band(t, 1450, 1890, 66);
    side = clamp(lateral / 8, -0.81, 0.81);
    gravel = clamp(Math.abs(lateral) - 6.4);
  } else {
    const route = venues[track.key];
    const t = wrap(s, track.length);
    room = track.key === 'monaco' ? band(t, 1527, 1889, 19) : 0;
    const pit = clamp((234 - closest(s, 0, track.length)) / 46);
    side = (track.pitSide || 1) * (-0.35 * pit);
    wall = 0.038 + (route?.skyline ? 0.12 : 0) + pit * 0.39;
    if (car.pitting) {
      room = Math.max(room, 0.36 * pit);
      side = (track.pitSide || 1) * 0.62;
    }
    for (const [center, sign, n] of route?.stands || []) {
      const along = clamp((n * 13 + 34 - closest(t, center, track.length)) / 35);
      if (along * 0.5 > wall) {
        wall = along * 0.5;
        side = sign * along * 0.66;
      }
    }
    for (const bridge of route?.bridges || [])
      wall = Math.max(wall, 0.45 * clamp(1 - closest(t, bridge, track.length) / 14));
    const across = Math.abs(lateral) - track.width * 0.5;
    if (!car.pitting && !car.inLane) {
      kerb = clamp(1.28 - Math.abs(across - 0.35) * 1.6);
      gravel = clamp(across - 0.82);
    }
    side += clamp(lateral / track.width, -0.49, 0.49) * room;
  }
  out.tunnel = room;
  out.wall = wall;
  out.pan = clamp(side, -0.81, 0.81);
  out.curb = kerb;
  out.edge = gravel;
  return out;
}

const response = new WeakMap();
// Stereo impulse response with staggered early reflections. Only a
// single short tail runs per race, irrespective of how many cars pass.
export function roadImpulse(ctx, compact = false) {
  if (response.has(ctx)) return response.get(ctx);
  const rate = ctx.sampleRate;
  const ir = ctx.createBuffer(2, Math.round((compact ? 0.26 : 0.46) * rate), rate);
  let seed = 1271;
  for (let ear = 0; ear < 2; ear++) {
    const v = ir.getChannelData(ear);
    let haze = 0;
    const scale = 1 / Math.sqrt(rate / 48000);
    for (let i = Math.round(rate * 0.037); i < v.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      haze = 0.52 * haze + 0.48 * (seed / 2147483648 - 1);
      const time = i / rate;
      v[i] =
        haze * 0.061 * scale * Math.exp(-time * (compact ? 18 : 12.5)) * Math.min(1, (v.length - i) / 500);
    }
    for (const [s, g] of [
      [0.021, 0.39],
      [0.037, -0.28],
      [0.053, 0.21],
      [0.081, 0.18],
      [0.126, -0.13],
      [0.191, 0.094],
    ]) {
      const offset = ear ? (g > 0 ? 0.0045 : -0.0023) : 0;
      // A shared early arrival keeps a centred engine stable even when
      // its firing frequency is close to a reflection's delay.
      v[Math.floor(rate * s)] += 0.62 * g;
      v[Math.floor(rate * (s + offset))] += 0.38 * g;
    }
  }
  // Crossfeed only the diffuse tail. Otherwise a sustained engine note
  // can emphasise a resonance on a single side of an empty tunnel.
  const l = ir.getChannelData(0),
    r = ir.getChannelData(1);
  for (let i = Math.floor(rate * 0.037); i < l.length; i++) {
    const mid = (l[i] + r[i]) * 0.59;
    const spread = (l[i] - r[i]) * (0.1 + 0.28 * clamp((i / rate - 0.09) / 0.18));
    l[i] = mid + spread;
    r[i] = mid - spread;
  }
  response.set(ctx, ir);
  return ir;
}

// dry already goes to output. Reflections, shoulder noise and wet spray
// take independent parallel paths, all upstream of the mute and limiter.
export function roadside(ctx, dry, output, noise) {
  const nodes = [];
  function node(n) {
    nodes.push(n);
    return n;
  }
  function gain(dest) {
    const g = node(ctx.createGain());
    g.gain.value = 0;
    g.connect(dest);
    return g;
  }
  function pan(dest) {
    const p = node(ctx.createStereoPanner());
    p.connect(dest);
    return p;
  }
  function tone(dest, hz, q = 0) {
    const l = node(ctx.createBiquadFilter());
    l.type = 'lowpass';
    l.frequency.value = hz;
    l.Q.value = q;
    l.connect(dest);
    return l;
  }
  const compact = globalThis.matchMedia?.('(pointer:coarse)').matches ?? false;
  const send = gain(output);
  const convolve = node(ctx.createConvolver());
  convolve.normalize = false;
  convolve.buffer = roadImpulse(ctx, compact);
  const damping = tone(convolve, 4200);
  dry.connect(damping);
  convolve.connect(send);
  const left = gain(output),
    right = gain(output);
  // Fixed delays avoid pitch modulation at the entrance and exit.
  function reflection(bus, bias, time) {
    const delay = node(ctx.createDelay(0.04));
    const panner = pan(bus);
    panner.pan.value = bias;
    delay.delayTime.value = time;
    dry.connect(delay);
    delay.connect(tone(panner, 3250));
    return delay;
  }
  const leftTap = reflection(left, -0.77, 0.013);
  const rightTap = reflection(right, 0.77, 0.0176);
  const roadsidePan = pan(output),
    wash = gain(output),
    rough = gain(roadsidePan);
  const wet = tone(wash, 3180, 0.82),
    tyres = tone(rough, 640, 1.8);
  wet.type = 'bandpass';
  tyres.type = 'bandpass';
  noise.connect(wet);
  noise.connect(tyres);
  const zone = {};
  let last = -1,
    silent = false;
  const set = (p, x, time, lag = 0.038) => p.setTargetAtTime(x, time, lag);
  function update(track, c, winter, water = 0, waiting = false) {
    const time = ctx.currentTime;
    if (last >= 0 && time >= last && time - last < 0.018) return;
    silent = false;
    last = time;
    const area = acousticZone(track, c, winter, zone);
    const speed = Math.abs(c.v || 0);
    const movement = waiting || c.air > 0.035 ? 0 : clamp(speed / 43);
    const near = area.wall * (1 - area.tunnel);
    const width = near * 0.3 + area.tunnel * 0.092;
    set(send.gain, 0.1 * near + 0.53 * area.tunnel, time, 0.075);
    set(left.gain, width * (1 - area.pan * 0.74), time);
    set(right.gain, width * (1 + area.pan * 0.74), time);
    set(damping.frequency, 2780 + area.tunnel * 2490, time, 0.063);
    set(roadsidePan.pan, Math.sign(c.d || 0) * (0.38 + 0.45 * area.curb), time);
    set(wash.gain, movement * clamp(water) * 0.2, time);
    set(wet.frequency, 1730 + movement * 3450, time);
    set(tyres.frequency, area.curb > 0.01 ? 128 + speed * 2.35 : winter ? 485 : 868, time);
    const rumble = area.curb * (0.48 + 0.38 * Math.cos((c.s || 0) * 3.2));
    set(rough.gain, movement * (area.edge * (winter ? 0.26 : 0.49) + rumble * 1.22), time, 0.012);
  }
  function silence() {
    if (silent) return;
    silent = true;
    last = -1;
    for (const b of [send, left, right, wash, rough]) set(b.gain, 0, ctx.currentTime, 0.009);
  }
  function dispose() {
    dry.disconnect(damping);
    dry.disconnect(leftTap);
    dry.disconnect(rightTap);
    noise.disconnect(tyres);
    noise.disconnect(wet);
    for (const n of nodes) n.disconnect();
  }
  return { update, silence, dispose };
}
