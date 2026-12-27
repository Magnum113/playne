import { Prix } from './race.js';
import { HZ, types, settings, leaderboardKey, clamp, mix, angle } from './spec.js';

// Version is part of every championship key. The server verifies the same
// quantised 60 Hz steering and pedal commands as the local simulation.
export const GP_VERSION = 1;
export const TIMEOUT = 10800;
// A fresh input on every tick of a full three-hour race is a valid tape.
// Keep the body on the wire smaller than the reverse proxy's request limit.
export const MAX_BYTES = HZ * TIMEOUT * 4;
export const MAX_WIRE_BYTES = 720000;
export const STRIDE = 12,
  SAMPLE = 6;
export const boardKey = (c) => GP_VERSION + '-' + leaderboardKey(settings(c));
const bytesToString = (bytes) => {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16000));
  return btoa(binary);
};
// Decode full GP fields without building a temporary array of single-character strings.
function stringToBytes(value) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(value);
  const buffer = atob(value);
  const bytes = new Uint8Array(buffer.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = buffer.charCodeAt(i);
  return bytes;
}
export function encode(cmd) {
  const steer = Math.round(clamp(cmd.steer || 0, -1, 1) * 31) + 31;
  const power = Math.round(clamp(cmd.gas || 0) * 63);
  const pit = cmd.pit === undefined ? 0 : cmd.pit === null ? 6 : 1 + types.indexOf(cmd.pit);
  return (
    steer |
    (power << 6) |
    (+!!cmd.brake << 12) |
    (+!!cmd.hand << 13) |
    ((cmd.shift === 1 ? 1 : cmd.shift === -1 ? 2 : 0) << 14) |
    (+!!cmd.recover << 16) |
    (pit << 17)
  );
}
function decode(n) {
  const shift = (n >> 14) & 3,
    pit = (n >> 17) & 7;
  return {
    steer: ((n & 63) - 31) / 31,
    gas: ((n >> 6) & 63) / 63,
    brake: !!(n & 4096),
    hand: !!(n & 8192),
    shift: shift === 2 ? -1 : shift,
    recover: !!(n & 65536),
    pit: pit === 0 ? undefined : pit === 6 ? null : types[pit - 1],
  };
}
export function tape() {
  const records = [];
  let last = -1,
    span = 0,
    command;
  function bytes() {
    if (records.length > MAX_BYTES / 4) return null;
    const view = new DataView(new ArrayBuffer(records.length * 4));
    records.forEach((v, i) => view.setUint32(i * 4, v, true));
    return new Uint8Array(view.buffer);
  }
  return {
    add(raw) {
      const code = encode(raw);
      if (code !== last || span === 4095) {
        if (records.length < MAX_BYTES / 4 + 1) records.push(0);
        span = 0;
        last = code;
        command = decode(code);
      }
      records[records.length - 1] = last | (++span << 20);
      return command;
    },
    pack() {
      const data = bytes();
      return data && bytesToString(data);
    },
    async upload() {
      const data = bytes();
      if (!data) return null;
      // Do the deflate work off the render path while the finish camera runs.
      if (data.length > 2048 && typeof CompressionStream === 'function') {
        try {
          const source = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
          const compressed = new Uint8Array(await new Response(source).arrayBuffer());
          if (compressed.length < data.length && compressed.length <= MAX_WIRE_BYTES)
            return { encoding: 'deflate', recording: bytesToString(compressed) };
        } catch {}
      }
      return data.length <= MAX_WIRE_BYTES ? { recording: bytesToString(data) } : null;
    },
  };
}
export function inspectRecording(bytes) {
  if (!bytes?.length || bytes.length % 4 || bytes.length > MAX_BYTES) return 0;
  let frames = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let j = 0; j < view.byteLength; j += 4) {
    const value = view.getUint32(j, true);
    const count = value >>> 20;
    if (!count || (value & 63) === 63 || (value & 49152) === 49152 || ((value >> 17) & 7) === 7) return 0;
    frames += count;
    if (frames > HZ * TIMEOUT) return 0;
  }
  return frames;
}
function frame(view, index, c) {
  const i = index * STRIDE;
  view.setInt32(i, Math.round(c.s * 100), true);
  view.setInt16(i + 4, Math.round(c.d * 1000), true);
  view.setInt16(i + 6, Math.round(c.yaw * 5000), true);
  view.setInt16(i + 8, Math.round(c.v * 100), true);
  view.setUint8(i + 10, c.gear | (types.indexOf(c.tyre) << 4) | (c.pitting ? 128 : 0));
  view.setInt8(i + 11, Math.round(c.steerAngle * 250));
}
// Yield between chunks to avoid holding up unrelated Playne requests.
export async function verifyRecording(cfg, bytes, rivals = [], yieldTask) {
  const frames = inspectRecording(bytes);
  if (frames === 0) return null;
  const r = new Prix(cfg, rivals);
  const record = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = new DataView(new ArrayBuffer((Math.ceil(frames / SAMPLE) + 1) * STRIDE));
  frame(result, 0, r.me);
  for (let i = 0; i < bytes.length; i += 4) {
    const code = record.getUint32(i, true);
    const input = decode(code);
    for (let j = code >>> 20; j > 0; j--) {
      if (r.done) return null;
      r.step(input);
      if (r.tick % SAMPLE === 0 || r.done) frame(result, Math.ceil(r.tick / SAMPLE), r.me);
      if (yieldTask && r.tick % 540 === 0) await yieldTask();
    }
  }
  const c = r.me;
  if (!r.done || c.dnf || !c.finish || !Number.isFinite(c.finish) || c.laps.length !== r.config.laps)
    return null;
  return {
    ms: Math.round(c.finish * 1000),
    place: c.order,
    peak: Math.round(c.peak),
    lap: Math.round(Math.min(...c.laps) * 1000),
    stops: c.stops,
    frames: new Uint8Array(result.buffer),
  };
}
export function recordedCar(run) {
  const bytes = typeof run.frames === 'string' ? stringToBytes(run.frames) : run.frames;
  if (!bytes?.length || bytes.length % STRIDE || bytes.length < STRIDE * 2) throw Error('Повтор недоступен');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const limit = bytes.length / STRIDE - 1;
  function at(t) {
    const f = clamp((t * HZ) / SAMPLE, 0, limit);
    const a = Math.floor(f),
      p = a * STRIDE,
      q = Math.min(a + 1, limit) * STRIDE,
      k = f - a;
    const field = (i, step) => mix(data.getInt16(p + i, true), data.getInt16(q + i, true), k) / step;
    const heading = data.getInt16(p + 6, true) / 5000;
    const packed = data.getUint8(p + 10);
    return {
      s: mix(data.getInt32(p, true), data.getInt32(q, true), k) / 100,
      d: field(4, 1000),
      yaw: heading + angle(data.getInt16(q + 6, true) / 5000 - heading) * k,
      v: field(8, 100),
      gear: packed & 15,
      tyre: types[(packed >> 4) & 7],
      inPit: !!(packed & 128),
      steerAngle: data.getInt8(p + 11) / 250,
    };
  }
  // The opponent follows the racing line by distance, keeping its own slot,
  // collision response and safety-car gap. A chosen ghost uses unmodified time.
  const distances = new Int32Array(limit + 1),
    stops = [];
  let inBox = false;
  for (let i = 0; i <= limit; i++) {
    const off = i * STRIDE,
      bits = data.getUint8(off + 10),
      s = data.getInt32(off, true);
    distances[i] = i ? Math.max(s, distances[i - 1]) : s;
    const box = !!(bits & 128);
    if (box && !inBox) stops.push({ s: s / 100 });
    if (inBox && !box) stops[stops.length - 1].tyre = types[(bits >> 4) & 7];
    inBox = box;
  }
  function line(metres) {
    const cm = metres * 100;
    let a = 0,
      b = limit;
    while (b > a + 1) {
      const m = (a + b) >>> 1;
      if (distances[m] < cm) a = m;
      else b = m;
    }
    const f = clamp((cm - distances[a]) / Math.max(1, distances[b] - distances[a]));
    return at(((a + f) * SAMPLE) / HZ);
  }
  return { id: run.id, vehicle: run.vehicle, name: run.name, ms: run.ms, at, line, stops };
}
