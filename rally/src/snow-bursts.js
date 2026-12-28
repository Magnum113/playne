import { hash } from './course.js';

// A hit has a fixed seed, but its visible particle count changes with
// distance. Initialise only the newly requested tail. Reuse the same
// storage for subsequent collisions, including after a restart.
const stride = 9;
export function snowBursts() {
  const flake = {};
  const active = new Map(),
    free = [];
  function begin(time, reset) {
    for (const [event, burst] of active) {
      if (!reset && time - event[0] <= 1.1) continue;
      active.delete(event);
      if (free.length < 12) free.push(burst);
    }
  }
  function emit(event, q, axle, cv, t, k, far, put) {
    const [tl, ci, hard] = event;
    const age = t - tl;
    if (age < 0 || age > 1.1) return;
    const count = Math.floor((900 * k * Math.min(1, hard / 5)) / far);
    if (!count) return;
    let burst = active.get(event);
    if (!burst) {
      burst = free.pop() ?? {};
      burst.ready = 0;
      active.set(event, burst);
    }
    if (!burst.data || burst.data.length < count * stride) {
      burst.data = new Float64Array(Math.ceil(900 * k) * stride);
      burst.ready = 0;
    }
    const a = burst.data;
    for (let i = burst.ready; i < count; i++) {
      const base = (i * 13 + tl * 7919 + ci) * 1.71;
      const j = i * stride,
        angle = hash(base + 2 * 13.3) * 6.28,
        speed = 2 + 5 * hash(base + 3 * 13.3);
      const seed = hash(base + 5 * 13.3);
      a[j] = 0.55 + 0.5 * hash(base + 13.3);
      a[j + 1] = hash(base + 7 * 13.3) * 6.28;
      a[j + 2] = (i % 9 >= 7 ? 14 : 2) * (hash(base + 8 * 13.3) - 0.5);
      a[j + 3] = seed;
      a[j + 4] = 0.6 + 0.3 * hash(base + 4 * 13.3);
      a[j + 5] = Math.cos(angle) * speed;
      a[j + 6] = 1 + 4.5 * hash(base + 6 * 13.3) ** 1.5;
      a[j + 7] = Math.sin(angle) * speed;
      a[j + 8] = i % 9 < 7 ? 0.014 + 0.04 * seed ** 3 : 0.02 + 0.09 * seed ** 3;
    }
    burst.ready = Math.max(burst.ready, count);
    const [front, back, ft, rt] = axle;
    const fx = Math.sin(q.h),
      fz = -Math.cos(q.h);
    for (let i = 0; i < count; i++) {
      const j = i * stride;
      if (age > a[j]) continue;
      const kind = i % 9 < 2 ? 0 : i % 9 < 7 ? 1 : 2;
      const sx = (i % 2 ? 1 : -1) * (i % 4 < 2 ? rt : ft);
      const sz = i % 4 < 2 ? back : -front;
      flake.birth = tl;
      flake.life = a[j];
      flake.angle = a[j + 1];
      flake.spin = a[j + 2];
      flake.seed = a[j + 3];
      flake.kind = kind;
      flake.x = q.x - fx * sz - fz * sx;
      flake.y = q.gy + 0.03;
      flake.z = q.z - fz * sz + fx * sx;
      flake.vx = fx * q.v * a[j + 4] + a[j + 5];
      flake.vy = a[j + 6];
      flake.vz = fz * q.v * a[j + 4] + a[j + 7];
      flake.size = a[j + 8];
      put(cv, flake, true);
    }
  }
  return { begin, emit };
}
