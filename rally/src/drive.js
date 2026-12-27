// How a car drives: grip at both ends, slides when it runs out, flies when the road drops away. 120 steps a second.
import { clamp, lerp, sm, roadX, surf, inLake, LAKE, HW } from './course.js';
const WX = 0.805,
  ZB = 1.23,
  ZF = -1.27,
  G = 9.81;
export const heading = (s) => Math.atan2(roadX(s + 0.6) - roadX(s - 0.6), 1.2),
  GEARS = [13, 22, 32, 43, 56, 72];
export const newCar = (s, d, v) => {
  const h = heading(s);
  return {
    x: d + roadX(s),
    z: -s,
    y: surf(d, s),
    h,
    vx: Math.sin(h) * v,
    vz: -Math.cos(h) * v,
    vy: 0,
    r: 0,
    st: 0,
    p: 0,
    pv: 0,
    q: 0,
    qv: 0,
    air: 0,
    dist: s,
    thr: 0,
    g: 0,
    rpm: 0.22,
    sl: 0,
    v,
    gy: surf(d, s),
    hit: 0,
  };
};
export function step(c, i, dt) {
  // i = { thr 0..1, brk 0..1, st -1..1, hand }
  const fx = Math.sin(c.h),
    fz = -Math.cos(c.h),
    rx = Math.cos(c.h),
    rz = Math.sin(c.h);
  let vf = c.vx * fx + c.vz * fz,
    vl = c.vx * rx + c.vz * rz;
  const s = -c.z,
    d = c.x - roadX(s),
    at = (a, b) => {
      const x = c.x - fx * b + rx * a,
        z = c.z - fz * b + rz * a;
      return surf(x - roadX(-z), -z);
    },
    a = at(WX, ZB),
    b = at(-WX, ZB),
    f = at(WX, ZF),
    g = at(-WX, ZF),
    gr = (a + b + f + g) / 4,
    gy = c.gy + (gr - c.gy) * Math.min(1, dt * 45),
    gv = clamp((gy - c.gy) / dt, -9, 9);
  c.gy = gy;
  const lim = lerp(0.5, 0.11, sm(vf, 5, 45));
  c.st += clamp(i.st * lim - c.st, -2.4 * dt, 2.4 * dt);
  const K = 95,
    C = 15,
    push = Math.max(0, K * (gy - c.y) + C * (gv - c.vy) + G),
    touch = c.y < gy + 0.13,
    down = touch && push > 0.5;
  let ax = 0,
    al = 0;
  c.hit = 0;
  if (down) {
    const deep = sm(Math.abs(d), HW - 0.2, HW + 0.8),
      ice = s > LAKE.a && s < LAKE.b && inLake(d, s) > 3,
      mu = (ice ? 1.45 : lerp(2.1, 1.5, deep)) * G,
      u = Math.max(4, Math.abs(vf)),
      sf = Math.atan2(vl - ZF * c.r, u) - c.st,
      sr = Math.atan2(vl - ZB * c.r, u),
      slip = i.hand ? 0.45 : 1 - 0.22 * i.thr,
      Ff = -mu * 0.5 * Math.tanh(sf * 8),
      Fr = -mu * 0.5 * slip * Math.tanh((sr * 11) / slip);
    al = Ff + Fr;
    c.r += ((-ZF * Ff - ZB * Fr) / 1.55 - c.r * 1.1) * dt;
    ax =
      i.thr * 12.5 * (1 - (Math.max(0, vf) / 70) ** 2) * (vf < 14 ? 0.8 : 1) -
      i.brk * 9 * Math.sign(vf) -
      vf * 0.012 -
      deep * vf * 0.16;
    if (Math.abs(d) > 9) al -= Math.sign(d) * (Math.abs(d) - 9) * 4;
  } else c.r *= 1 - 0.3 * dt;
  c.vx += (fx * ax + rx * al) * dt;
  c.vz += (fz * ax + rz * al) * dt;
  c.h += c.r * dt;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  if (touch) {
    if (c.air > 0.12) c.hit = Math.max(0, gv - c.vy);
    c.vy += (Math.min(push, 90) - G) * dt;
    c.air = 0;
  } else {
    c.vy -= G * dt;
    c.air += dt;
  }
  c.y += c.vy * dt;
  if (c.y < gy - 0.16) {
    c.y = gy - 0.16;
    c.vy = Math.max(c.vy, gv);
  }
  const pt =
      c.air > 0.05 ? clamp(c.vy * 0.018, -0.1, 0.1) : Math.atan2((f + g - a - b) / 2, ZB - ZF) + ax * 0.0022,
    qt = c.air > 0.05 ? c.q : Math.atan2((a + f - b - g) / 2, 2 * WX) + al * 0.0035;
  c.pv += ((pt - c.p) * 220 - c.pv * 19 - c.hit * 6) * dt;
  c.p += c.pv * dt;
  c.qv += ((qt - c.q) * 200 - c.qv * 17) * dt;
  c.q += c.qv * dt;
  c.v = Math.hypot(c.vx, c.vz);
  c.dist += vf * dt;
  c.sl = Math.atan2(vl, Math.max(4, vf));
  while (c.g < 5 && c.v > GEARS[c.g] * 0.97) c.g++;
  while (c.g > 0 && c.v < GEARS[c.g - 1] * 0.8) c.g--;
  const rp = clamp(c.v / GEARS[c.g], 0.22, 1) + (c.air > 0.05 ? 0.12 : 0) * i.thr;
  c.rpm += (rp - c.rpm) * Math.min(1, dt * 16);
  return c;
}
export function pilot(c, lane, vt) {
  // a simple driver: looks ahead, steers there, holds a speed
  const s = -c.z,
    L = 9 + 0.36 * c.v,
    tx = lane + roadX(s + L),
    dx = tx - c.x,
    dz = -(s + L) - c.z,
    want = Math.atan2(dx, -dz),
    k = (2 * Math.sin(want - c.h - c.sl)) / Math.hypot(dx, dz),
    lim = lerp(0.5, 0.11, sm(c.v, 5, 45)),
    off = Math.max(0, Math.abs(tx - roadX(s + L) - (c.x - roadX(s))) - 1.6),
    slow = Math.min(9, off * 5);
  vt -= slow;
  if (c.air > 0.04) return { st: clamp(-c.sl * 1.5, -1, 1), thr: 0.7, brk: 0, hand: 0 };
  return {
    st: clamp(
      (k * 2.5 * 1.3 + (k * c.v - c.r) * 0.12 + (Math.abs(c.sl) > 0.14 ? c.sl * 0.6 : 0)) / lim,
      -1,
      1,
    ),
    thr: clamp((vt - c.v) * 0.55 + 0.42, 0, 1),
    brk: clamp((c.v - vt - 2.5) * 0.25, 0, 1),
    hand: 0,
  };
}
