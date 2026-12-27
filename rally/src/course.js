import { Z } from './plan.js';
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
  lerp = (a, b, k) => a + (b - a) * k,
  sm = (x, a, b) => {
    x = clamp((x - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
export const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  },
  rnd = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const h2 = (x, y) => {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
export const noise = (x, y) => {
  const i = Math.floor(x),
    j = Math.floor(y);
  let u = x - i,
    v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v);
};
export const fbm = (x, y, o = 5, g = 0.5) => {
  let a = 0.5,
    s = 0,
    n = 0;
  for (let i = 0; i < o; i++) {
    s += a * noise(x, y);
    n += a;
    a *= g;
    const q = x * 1.6 - y * 1.2;
    y = x * 1.2 + y * 1.6 + 7.3;
    x = q + 3.1;
  }
  return s / n;
};
// ---- the road runs towards -z. s = metres along it, d = metres right of its middle
export const zone = (s, [a, b], w = 14) => sm(s, a - w, a + w) * (1 - sm(s, b - w, b + w));
const jump = (s) => Math.max(...Z.crest.map((c) => zone(s, [c - 110, c + 210], 110))); // the road is straight where cars fly
const WAVE = (Z.crest[1] - Z.crest[0]) / (6 * Math.PI);
export const roadX = (s) =>
  (s > Z.crest[1] ? (29 / WAVE) * (s - Z.crest[1]) : 29 * Math.sin((s - Z.crest[0]) / WAVE)) +
  (s > Z.crest[1] ? 2.2 : 5) * Math.sin(s / 47) * (1 - jump(s));
const road0 = (s) => {
  let y =
    1.6 * Math.sin(s / 61 + 1.2) * (1 - 0.7 * jump(s)) +
    1.1 * Math.sin(s / 29) * sm(s, 170, 260) * (1 - 0.8 * sm(s, Z.last[0] - 60, Z.last[0])) +
    s * 0.006;
  for (const c of Z.crest) y += Math.exp(-(((s - c) / 13) ** 2));
  return y;
};
export const LAKE = { a: Z.lake[0], b: Z.lake[1], y: road0((Z.lake[0] + Z.lake[1]) / 2) - 3.2 },
  atLake = (s) => sm(s, LAKE.a - 105, LAKE.a - 6) * (1 - sm(s, LAKE.b + 6, LAKE.b + 90));
export const roadY = (s) => lerp(road0(s), LAKE.y + 0.04, atLake(s)),
  HW = 3.0; // HW: half the width of the ploughed road
export function inLake(d, s) {
  const e = Math.min(s - LAKE.a, LAKE.b - s, (d + 185) * 0.8, (120 - d) * 0.8);
  return e < -26 ? e : e + 20 * (fbm((d + roadX(s)) * 0.035, s * 0.035, 3) - 0.5);
} // metres inside the shore
const rut = (d, s) => {
  let y = 0;
  for (const c of [-0.8, 0.8]) {
    const u = (d - c - 0.13 * Math.sin(s / 17 + c * 3) - 0.05 * Math.sin(s / 4.3)) / 0.17,
      q = Math.abs(u);
    if (q > 3) continue;
    y +=
      -0.052 * (1 - sm(q, 0.75, 1.25)) +
      0.034 * Math.exp(-(((q - 1.45) / 0.36) ** 2)) * (0.5 + noise(s * 3.1, c * 9 + Math.sign(u) * 3));
  }
  return y;
};
export function ground(d, s) {
  // height at d metres right of the middle
  const a = Math.abs(d),
    x = d + roadX(s),
    side = d > 0 ? 1 : 2,
    crown = -0.03 * (a / HW) ** 2,
    lk = atLake(s),
    wall = zone(s, Z.banks, 12);
  let y;
  const up = sm(a, HW - 0.15, HW + 0.85 + 0.5 * wall),
    down = sm(a, HW + 0.9 + 1.2 * wall, HW + 3.4 + 2 * wall),
    hill =
      Math.max(0, a - 11) ** 1.12 *
      0.085 *
      (0.75 + 0.5 * Math.sin(s / 130 + side * 2)) *
      sm(a, 9, 40) *
      (1 - 0.8 * lk * (1 - sm(a, 130, 260)));
  {
    const lump = fbm(s * 0.55 + side * 40, a * 1.1, 4),
      clod = fbm(s * 2.4, d * 2.4 + 9, 3),
      bank =
        (0.4 +
          0.65 * (1 - 0.7 * wall) * (lump - 0.32) +
          wall * (0.78 + 1.1 * (fbm(s * 0.21 + side * 17, a * 0.45, 3) - 0.45))) *
          up *
          (1 + 0.7 * (1 - 0.6 * wall) * (clod - 0.5) * (1 - down)) *
          (1 - 0.55 * lk) +
        0.1 * (clod - 0.5) * up * (1 - 0.7 * down),
      field =
        1.9 * (fbm(x * 0.055 + 5, s * 0.055, 4) - 0.45) * sm(a, HW + 1, 14) +
        0.34 * (fbm(x * 0.33 + s * 0.07, s * 0.21, 3) - 0.5) * down * (1 - 0.7 * sm(a, 7.5, 14)) +
        5 * (fbm(x * 0.012, s * 0.012 + 3, 3) - 0.5) * sm(a, 20, 70) * (1 - lk);
    y =
      roadY(s) +
      crown +
      bank -
      (0.1 + 0.5 * wall) * down +
      field +
      hill +
      (up < 1 ? (1 - up) * (0.03 * (fbm(s * 1.1, d * 1.7, 3) - 0.5) + rut(d, s)) : 0);
  }
  if (lk > 0) {
    const e = inLake(d, s);
    if (e > -12) y = lerp(y, LAKE.y - 1.6, sm(e, -4, 9));
  }
  return y;
}
export const surf = (d, s) => {
  const y = ground(d, s);
  return s > LAKE.a - 30 && s < LAKE.b + 30 && inLake(d, s) > -2 ? Math.max(y, LAKE.y) : y;
}; // what a wheel stands on
