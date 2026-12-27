import { DT, Race, HISTORY, HZ } from './race.js';
import { clamp, lerp } from './course.js';
import { road, curve, wrap, obstacles, LAP, DISTANCE, EDGE } from './circuit.js';
import { vehicles, grid } from './vehicles.js';

const gears = [15, 25, 36, 48, 61, 72, 87];
const line = [2.4, -2.4, 2.4, -2.4];
const pace = [1, 0.857, 0.907, 0.955];
const lookahead = [0, 10, 21, 33, 47, 64, 82, 102];
// Быстрый поиск препятствий, которые могут коснуться кузова на данном шаге.
const nearby = Array.from({ length: LAP / 10 }, (_, i) =>
  obstacles.map((o, id) => ({ ...o, id })).filter((o) => Math.abs(o.s - (i * 10 + 5)) <= 10),
);

function position(c) {
  const r = road(c.s, c.d);
  c.x = r.x;
  c.z = r.z;
  c.gy = r.y;
  c.y = r.y + 0.012 + 0.048 * clamp((Math.abs(c.d) - 6.2) / 0.93);
  c.h = r.angle + Math.atan2(c.u, Math.max(c.v, 12)) * 0.82 + c.sl * 0.54;
  c.p = r.slope + c.pitch;
}
function startCar(s, d, v = 0) {
  const car = {
    s,
    d,
    v,
    u: 0,
    sl: 0,
    st: 0,
    q: 0,
    pitch: 0,
    dist: 0,
    rpm: 0.14,
    g: 0,
    thr: 0,
    air: 0,
    damage: 0,
    brake: 0,
    cooldown: 0,
    steer: 0,
    drift: 0,
  };
  position(car);
  return car;
}

// У соперников разный темп. Они смещаются к вершине поворота и заранее
// освобождают полосу при сближении с более медленной машиной.
function lane(race, c, i, k) {
  const base = line[i] + Math.sin(c.s * 0.019 + i * 2.35) * 0.63;
  let aim = base + clamp(k * 76, -1.23, 1.23);
  for (let j = 0; j < 4; j++) {
    if (j === i || race.times[j] !== null) continue;
    const b = race.cars[j],
      gap = b.s - c.s;
    if (gap < -3 || gap > 18 || Math.abs(b.d - aim) > 2.02 || (gap > 6 && b.v > c.v + 0.6)) continue;
    const side = Math.abs(b.d) > 1.4 ? -Math.sign(b.d) : Math.sign(c.d - b.d || base);
    aim = b.d + side * 2.65;
  }
  return clamp(aim, -3.56, 3.56);
}

// Кривизна задаёт предел сцепления. Помощник отпускает газ перед шпилькой,
// но если войти слишком быстро, машину сносит к наружному ограждению.
function limit(c, spec, factor, skill) {
  let cap = (spec.speed / 3.6) * factor;
  const lateral = 30.5 * spec.grip * factor * factor * skill;
  for (const ds of lookahead) {
    const k = Math.abs(curve(c.s + ds));
    if (k > 0.003) cap = Math.min(cap, Math.sqrt(lateral / k + ds * 22.5));
  }
  return cap;
}
function contact(race, i, kind, energy, sign = 0, object = null) {
  const c = race.cars[i];
  const before = c.damage;
  if (energy > 0.04) {
    c.damage = clamp(c.damage + energy * (kind === 'Wall' ? 0.7 : 0.86));
    c.cooldown = kind === 'Wall' ? 0.86 : 0.4;
  }
  race.hits.push({
    time: (race.frame + 1) * DT,
    i,
    kind,
    energy,
    sign,
    s: object?.s ?? wrap(c.s),
    d: object?.d ?? c.d,
    v: c.v,
    detached: before < 0.52 && c.damage >= 0.52,
  });
}

function drive(race, i, input) {
  const c = race.cars[i],
    spec = vehicles[race.grid[i]];
  const start = c.s,
    k = curve(start),
    turn = curve(start + 13);
  const pedal = i || (input.gas && !input.brake && !input.hand);
  const hand = !i && input.hand;
  const steer = i ? 0 : Number(!!input.right) - Number(!!input.left);
  const inside = clamp(turn * 65 * steer, -1, 1);
  const cap = limit(c, spec, pace[i], i ? 0.982 : 1 + inside * 0.137);
  const brake = !i && (input.brake || hand);
  const drag = 0.65 + 0.00051 * c.v * c.v + Math.abs(c.steer) * 0.33;
  const throttle = pedal ? clamp((cap - c.v) * 0.58 + 0.33) : 0;
  const slowing = brake ? (hand ? 9.5 : 17.5) : clamp((c.v - cap) * 1.17, 0, 10.4);
  const accel = spec.power * pace[i] * (1 - 0.3 * clamp(c.v / 83)) * throttle - drag - slowing;
  const v = (c.v = clamp(c.v + accel * DT, 0, spec.speed / 3.6));
  c.cooldown = Math.max(0, c.cooldown - DT);
  c.thr = throttle;
  c.brake = slowing > 1 ? 1 : 0;
  const speed = clamp(v / 13);
  const grip = spec.grip * (hand ? 0.48 : 1);
  c.steer = lerp(c.steer, steer, DT * 10);
  const sideSpeed = (7 + v * 0.056) * speed;
  if (!i) race.line = clamp(race.line + steer * DT * sideSpeed, -8.32, 8.32);
  const target = i ? lane(race, c, i, turn) : race.line;
  const slip = Math.max(0, v * v * Math.abs(k) - 25.5 * grip);
  c.drift = lerp(c.drift, -Math.sign(k) * slip * (i ? 0.085 : 0.24), 4.65 * DT);
  const lateral = clamp((target - c.d) * (i ? 2.45 : 6.25), -sideSpeed, sideSpeed) + c.drift;
  c.u = lerp(c.u, lateral, (hand ? 3.18 : 9.12) * DT);
  c.d += c.u * DT;
  c.sl = lerp(
    c.sl,
    (clamp(turn * 37, -1, 1) + c.steer * 0.62) * (hand ? 0.63 : 0.024 + slip * 0.009) * speed,
    6 * DT,
  );
  c.st = lerp(c.st, clamp(turn * 3.47 + c.steer * 0.122 + (target - c.d) * 0.02, -0.26, 0.26), 13 * DT);
  c.q = lerp(c.q, clamp((v * v * k + c.steer * 8) * 0.00128, -0.055, 0.055), 8 * DT);
  c.pitch = lerp(c.pitch, accel * 0.00148 * speed, 7 * DT);
  if (Math.abs(c.d) > EDGE) {
    const sign = Math.sign(c.d);
    const impact = Math.abs(c.u) + v * 0.085;
    if (c.cooldown <= 0 && impact > 1.3) {
      const energy = clamp(impact * 0.022, 0.061, 0.46);
      contact(race, i, 'Wall', energy, sign);
      c.v *= 1 - energy * 0.57;
    }
    c.d = sign * (EDGE - 0.024);
    c.u = -sign * (1.9 + Math.min(5, impact * 0.39)) * speed;
    if (!i) race.line = sign * 5.96;
  }
  // Длина дуги зависит от выбранной стороны виража.
  const forward = c.v * DT * (1 - 0.18 * Math.abs(c.sl));
  c.s += forward / clamp(1 - c.d * k, 0.74, 1.26);
  c.dist += forward;
  const s = wrap(c.s);
  for (const item of nearby[Math.floor(s / 10)]) {
    if (
      race.broken.has(item.id) ||
      Math.abs(s - item.s) > item.depth + 2.03 ||
      Math.abs(c.d - item.d) > item.width + 0.91
    )
      continue;
    race.broken.add(item.id);
    const strength = clamp(c.v / 45, 0.26, 1.34);
    const sign = Math.sign(item.d - c.d || item.d);
    contact(race, i, item.type, item.drag * strength, sign, item);
    c.v *= 1 - item.drag * strength;
    c.u -= sign * item.drag * 11 * strength;
  }
  while (c.g < gears.length - 1 && c.v > gears[c.g]) c.g++;
  while (c.g > 0 && c.v < gears[c.g - 1] * 0.83) c.g--;
  c.rpm = lerp(c.rpm, clamp(c.v / gears[c.g] + throttle * 0.085, 0.15, 1.083), DT * 16);
  if (c.s >= DISTANCE && start < DISTANCE)
    race.times[i] = (race.frame + (DISTANCE - start) / (c.s - start)) * DT;
}

function separate(race, i, j) {
  const a = race.cars[i],
    b = race.cars[j];
  if (race.times[i] !== null || race.times[j] !== null) return;
  // Если пилота догнали на круг, его автомобиль тоже занимает место.
  const gap = wrap(b.s - a.s + LAP / 2) - LAP / 2;
  const side = b.d - a.d;
  const dx = 1.97 - Math.abs(side),
    ds = 4.26 - Math.abs(gap);
  if (dx <= 0 || ds <= 0) return;
  const sign = Math.sign(side || 1);
  let impact;
  if (dx < ds) {
    const kick = Math.max(0, (a.u - b.u) * sign) * 0.68;
    impact = kick;
    a.d = clamp(a.d - sign * dx * 0.5, -EDGE, EDGE);
    b.d = clamp(b.d + sign * dx * 0.5, -EDGE, EDGE);
    a.u -= sign * kick;
    b.u += sign * kick;
  } else {
    const [front, rear] = gap > 0 ? [b, a] : [a, b];
    impact = Math.max(0, rear.v - front.v);
    rear.s = Math.max(0, rear.s - ds);
    rear.v -= impact * 0.87;
    front.v += impact * 0.13;
  }
  if (impact > 3.1)
    for (const id of [i, j]) {
      if (race.cars[id].cooldown <= 0)
        contact(race, id, 'Car', clamp(impact * 0.014, 0.05, 0.38), id === i ? sign : -sign);
    }
}

// Физика версии 2 нужна для архивных повторов. Новые заезды ведёт ManualRace.
export class CityRace extends Race {
  constructor(vehicle = 1) {
    super(
      vehicle,
      line.map((d, i) => startCar(i * 6.4, d)),
    );
    this.grid = grid(vehicle);
    this.city = true;
    this.line = line[0];
    this.broken = new Set();
    this.lapTime = null;
  }
  recover() {
    if (this.done) return;
    const c = this.cars[0];
    const d = [0, -2.8, 2.8].find((x) =>
      this.cars
        .slice(1)
        .every((b) => Math.abs(wrap(b.s - c.s + LAP / 2) - LAP / 2) > 5 || Math.abs(b.d - x) > 2.18),
    );
    if (d === undefined) return;
    Object.assign(c, startCar(c.s, d, Math.min(c.v, 12)), { dist: c.dist });
    this.line = d;
    this.hist[0].forEach((h) => Object.assign(h, c));
    this.hits = this.hits.filter((hit) => hit.i !== 0);
  }
  advance(input) {
    const prior = this.cars[0].s;
    for (let i = 0; i < 4; i++) if (this.times[i] === null) drive(this, i, input);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) separate(this, i, j);
    for (const c of this.cars) position(c);
    const me = this.cars[0];
    if (!this.lapTime && me.s >= LAP) this.lapTime = (this.frame + (LAP - prior) / (me.s - prior)) * DT;
    this.frame++;
    this.topSpeed = Math.max(this.topSpeed, me.v);
    while (this.hits.length && this.hits[0].time < this.frame * DT - 2.25) this.hits.shift();
  }
  tick(input = {}) {
    if (this.done) return;
    this.advance(input);
    this.cars.forEach((c, i) => Object.assign(this.hist[i][this.frame % HISTORY], c));
  }
  results() {
    if (!this.done) return null;
    const sim = new CityRace(this.vehicle);
    Object.assign(sim, {
      cars: this.cars.map((c) => ({ ...c })),
      times: [...this.times],
      frame: this.frame,
      broken: new Set(this.broken),
    });
    while (sim.times.includes(null) && sim.frame < this.frame + 90 * HZ) sim.advance({});
    return sim.order().map((i) => ({ i, time: sim.times[i] }));
  }
}
