import { clamp, roadX, surf, sm, LAKE } from './course.js';
import { heading } from './drive.js';
import { curve, road, wrap, LAP, EDGE, DISTANCE } from './circuit.js';
import { START, FINISH } from './plan.js';
import { DT } from './race.js';
import { axles, steerLimit } from './tyres.js';

export function track(city, s, d = 0, circuit) {
  if (circuit) return circuit.road(s, d);
  if (city) return road(s, d);
  const angle = heading(s);
  return { x: roadX(s) + d, z: -s, y: surf(d, s), angle, sin: Math.sin(angle), cos: Math.cos(angle) };
}

const cityRails = [-1, 1].map((side) =>
  Array.from({ length: LAP / 4 }, (_, j) => {
    const p = road(j * 4, side * (EDGE + 0.965));
    return { x: p.x, y: p.z };
  }),
);
const snowBanks = Array.from({ length: Math.ceil((FINISH - START + 68) / 5) }, (_, j) => START - 28 + j * 5);
const snowRails = [
  [-1, 1].flatMap((side) =>
    snowBanks.map((s, i) => {
      const at = side < 0 ? s : snowBanks[snowBanks.length - 1 - i];
      return { x: roadX(at) + side * 5.25, y: -at };
    }),
  ),
];
export const boundaries = (city) => (city ? cityRails : snowRails);

// Проекция только измеряет пройденный путь. Она не корректирует ни
// положение кузова, ни направление скорости, ни угол руля игрока.
export function locate(c, city, circuit) {
  if (!city) {
    c.s = -c.z;
    c.d = c.x - roadX(c.s);
    c.offAngle = c.h - heading(c.s);
    return;
  }
  const axis = circuit?.road ?? road;
  let at = c.s;
  for (let j = 0; j < 3; j++) {
    const p = axis(at),
      x = c.x - p.x,
      z = c.z - p.z;
    const d = x * p.cos + z * p.sin;
    at += clamp((x * p.sin - z * p.cos) / clamp(1 - d * (p.curvature ?? curve(at)), 0.55, 1.45), -1.6, 1.6);
  }
  const p = axis(at);
  c.d = (c.x - p.x) * p.cos + (c.z - p.z) * p.sin;
  c.s = at;
  c.offAngle = c.h - p.angle;
  if (c.planted !== undefined) return;
  c.gy = p.y;
  c.pitch += (c.accel * 0.0018 - c.pitch) * DT * 7;
  c.q += (clamp(c.lateral * 0.00186, -0.066, 0.066) - c.q) * DT * 9;
  c.p = p.slope * Math.cos(c.offAngle) + c.pitch;
  c.y = c.gy + 0.012 + 0.05 * sm(Math.abs(c.d), 6.2, 7.15);
}

export function contactGrip(c, city, circuit) {
  if (circuit) return 1 - 0.39 * sm(Math.abs(c.d), circuit.half, circuit.half + 1.4);
  if (city) return 1 - 0.22 * sm(Math.abs(c.d), 6.22, 7.36);
  if (c.s > LAKE.a && c.s < LAKE.b) return 0.7;
  return 1 - 0.47 * sm(Math.abs(c.d), 2.6, 4.2);
}

export function suspension(c, id) {
  const [fwd, back, ft, bt] = axles[id],
    fx = Math.sin(c.h),
    fz = -Math.cos(c.h);
  const at = (d, b) => {
    const s = -c.z - fz * b - fx * d;
    return surf(c.x + fx * b - fz * d - roadX(s), s);
  };
  const a = at(bt, -back),
    b = at(-bt, -back),
    f = at(ft, fwd),
    g = at(-ft, fwd);
  const gy = c.gy + ((a + b + f + g) / 4 - c.gy) * Math.min(1, DT * 45);
  const gv = clamp((gy - c.gy) / DT, -9, 9);
  c.gy = gy;
  const push = Math.max(0, 95 * (gy - c.y) + 15 * (gv - c.vy) + 9.81);
  if (c.y < gy + 0.13) {
    if (c.air > 0.12) c.hit = Math.max(0, gv - c.vy);
    c.vy += (Math.min(push, 90) - 9.81) * DT;
    c.air = 0;
  } else {
    c.vy -= 9.81 * DT;
    c.air += DT;
  }
  c.y += c.vy * DT;
  if (c.y < gy - 0.16) {
    c.y = gy - 0.16;
    c.vy = Math.max(c.vy, gv);
  }
  const pt =
    c.air > 0.05
      ? clamp(c.vy * 0.018, -0.1, 0.1)
      : Math.atan2((f + g - a - b) / 2, fwd + back) + c.accel * 0.0022;
  const qt = c.air > 0.05 ? c.q : Math.atan2((a + f - b - g) / 2, ft + bt) + c.lateral * 0.0032;
  c.pv += ((pt - c.p) * 220 - c.pv * 19 - c.hit * 5) * DT;
  c.p += c.pv * DT;
  c.qv += ((qt - c.q) * 200 - c.qv * 17) * DT;
  c.q += c.qv * DT;
}

export const separation = (s, city, circuit) => circuit ? circuit.separation(s) : city ? wrap(s + LAP / 2) - LAP / 2 : s;
const outlook = [0, 12, 24, 39, 55, 72, 93, 117];
const cityLanes = [2.4, -2.4, 2.4, -2.4];
const snowLanes = [1.28, -1.28, 1.28, -1.28];
export const startLane = (city, i) => (city ? cityLanes : snowLanes)[i];

const pace = [0, 0.79, 0.87, 0.954];
const combatPace = [0, 0.909, 0.945, 0.984];
// Только соперники анализируют маршрут. Их руль и педали работают через
// ту же пару осей и тот же расчёт сил, что и у машины игрока.
export function computer(race, i) {
  const c = race.cars[i],
    city = race.city;
  const bend = race.circuit?.curve ?? curve;
  const v = c.v,
    s = c.s;
  // В бою пилоты держатся группой. Корректируется только их желаемый темп,
  // не скорость машины игрока и не пройденное расстояние.
  const gap = c.s - race.cars[0].s;
  // На финишном участке прекращают форсировать погоню. Отрыв, заработанный
  // попаданием перед финишем, можно довезти до черты.
  const remaining = (race.circuit?.length ?? (city ? DISTANCE : FINISH)) - s;
  const pursuit = race.battle ? sm(-gap, -1, 36) * sm(remaining, 118, 380) : 0;
  const factor = !race.battle
    ? pace[i]
    : combatPace[i] + (1.044 - combatPace[i]) * pursuit - 0.32 * sm(gap, 33, 134);
  let cap = (city ? 58 : 45) * factor + pursuit * (city ? 9 : 7);
  for (const ds of outlook) {
    const spot = s + ds;
    const k = city ? bend(spot) : (heading(spot + 2) - heading(spot - 2)) * 0.25;
    const limit = city ? 19.5 : spot > LAKE.a && spot < LAKE.b ? 8.2 : 11;
    cap = Math.min(
      cap,
      Math.sqrt((limit * factor * factor) / Math.max(0.0005, Math.abs(k)) + ds * (city ? 22 : 14)),
    );
  }
  const ahead = (city ? 6.85 : 5.7) + v * (city ? 0.378 : 0.34);
  let lane = startLane(city, i) + (city ? 0.34 : 0.105) * Math.sin(0.034 * s + i);
  if (city) lane = lane * 0.78 + clamp(bend(s + ahead) * 68, -1, 1);
  for (let j = 0; j < 4; j++) {
    if (j === i || race.times[j] !== null || race.battle?.units[j].down) continue;
    const b = race.cars[j],
      gap = separation(b.s - c.s, city, race.circuit);
    if (gap < -0.6 || gap > 23 || Math.abs(b.d - lane) > 2.35 || (gap > 8 && b.v > v + 1)) continue;
    const side = Math.abs(b.d) > 0.95 ? -Math.sign(b.d) : Math.sign(c.d - b.d || lane);
    lane = b.d + side * (city ? 2.8 : 2.45);
  }
  lane = clamp(lane, city ? -3.52 : -1.55, city ? 3.52 : 1.55);
  const tx = city ? (race.circuit?.road ?? road)(s + ahead, lane) : { x: roadX(s + ahead) + lane, z: -s - ahead };
  const dx = tx.x - c.x,
    dz = tx.z - c.z;
  const want = Math.atan2(dx, -dz);
  const k = (2 * Math.sin(want - c.h - c.sl * 0.87)) / Math.max(3, Math.hypot(dx, dz));
  const [lf, lr] = axles[race.grid[i]];
  const angle = k * (lf + lr) + 0.1 * (k * v - c.r) + k * v * v * (city ? 0.0022 : 0.0035);
  const err = cap - v;
  return {
    thr: clamp(0.24 + err * 0.38),
    brk: clamp((-err - 0.75) * 0.26),
    hand: false,
    st: clamp(angle / steerLimit(v, city), -1, 1),
  };
}
