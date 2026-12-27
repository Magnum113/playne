import { newCar, step, pilot } from './drive.js';
import { roadX, clamp, sm } from './course.js';
import { START, FINISH, drivers } from './plan.js';

export const HZ = 120,
  DT = 1 / HZ;
export const HISTORY = 192;

export function timeText(t) {
  const ms = Math.round(t * 1000);
  return (
    [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map((n) => String(n).padStart(2, '0')).join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
}

// Управление версии 1 сохранено только для проверки архивных записей.
// В текущей игре ManualRace использует общие часы, порядок и историю поз.
function straight(s) {
  return 1 - sm(s, 240, 365) + sm(s, 2150, 2220);
}

function control(race, input) {
  const car = race.cars[0];
  const steer = Number(!!input.right) - Number(!!input.left);
  race.line = clamp(race.line + steer * Math.min(4.1, car.v * 0.35) * DT, -1.45, 1.45);
  // Удерживаем выбранное смещение после отпускания руля. Поворот
  // и занос по-прежнему рассчитываются через сцепление всех колёс.
  const assist = pilot(car, race.line, 48.6 + 12 * straight(-car.z));
  const brake = input.brake || input.hand;
  return {
    st: assist.st,
    thr: input.gas && !brake ? assist.thr : 0,
    brk: input.brake ? 1 : input.hand ? 0.65 : assist.brk,
    hand: input.hand ? 1 : 0,
  };
}

function rival(car, id) {
  const { lane, speed } = drivers[id],
    s = -car.z;
  return pilot(car, lane + 0.12 * Math.sin(s / 31 + id * 2), speed + 6 * straight(s));
}

function advance(car, command) {
  const before = -car.z;
  car.thr = command.thr;
  step(car, command, DT);
  if (command.brk && car.v < 0.12) car.v = car.vx = car.vz = 0;
  if (-car.z >= FINISH && before < FINISH) return (FINISH - before) / (-car.z - before);
  return null;
}

function keepRivalOnRoad(car, id) {
  const s = -car.z;
  if (Math.abs(car.x - roadX(s)) > 4.5 || Math.abs(car.sl) > 0.9)
    Object.assign(car, newCar(s, drivers[id].lane, Math.min(car.v, 28)));
}
function separate(a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (Math.abs(dz) >= 4 || Math.abs(dx) >= 1.92 || Math.abs(a.y - b.y) > 1.5) return;
  const lateral = 1.92 - Math.abs(dx),
    longitudinal = 4 - Math.abs(dz);
  if (lateral < longitudinal) {
    const shift = Math.sign(dx || 1) * lateral * 0.5;
    a.x -= shift;
    b.x += shift;
    a.vx -= shift * 3;
    b.vx += shift * 3;
  } else {
    // При ударе сзади гасим разницу скоростей, не перенося пилота через финиш.
    const [front, rear] = dz > 0 ? [a, b] : [b, a];
    rear.z = front.z + 4;
    if (rear.vz < front.vz) {
      rear.vz = front.vz;
    }
  }
}

export class Race {
  constructor(vehicle = 0, cars) {
    this.vehicle = vehicle;
    this.cars = cars ?? drivers.map(({ lane }, i) => newCar(START + i * 5.8, lane, 0));
    this.line = drivers[0].lane;
    this.hist = this.cars.map((c) => Array.from({ length: HISTORY }, () => ({ ...c })));
    this.times = drivers.map(() => null);
    this.hits = [];
    this.frame = 0;
    this.topSpeed = 0;
    this.sample = this.sample.bind(this);
  }
  get time() {
    return this.times[0] ?? this.frame * DT;
  }
  get done() {
    return this.times[0] !== null;
  }
  get place() {
    return this.order().indexOf(0) + 1;
  }
  order() {
    return this.cars
      .map((_, i) => i)
      .sort((a, b) => {
        const x = this.times[a],
          y = this.times[b];
        if (x !== null && y !== null) return x - y;
        if (x !== null) return -1;
        if (y !== null) return 1;
        const distance = this.city ? this.cars[b].s - this.cars[a].s : this.cars[a].z - this.cars[b].z;
        return distance || a - b;
      });
  }
  sample(i, t, fields) {
    const x = clamp(t * HZ, Math.max(0, this.frame - HISTORY + 1), this.frame);
    const n = Math.floor(x),
      f = x - n,
      buffer = this.hist[i],
      a = buffer[n % HISTORY];
    if (f === 0) return a;
    const b = buffer[(n + 1) % HISTORY],
      result = fields ?? {};
    // При расчёте снежного шлейфа каждый кадр нужны тысячи выборок.
    // Для них заполняем только запрошенные поля в одном временном объекте.
    for (const k in fields ?? a) result[k] = a[k] + (b[k] - a[k]) * f;
    return result;
  }
  recover() {
    if (this.done) return;
    const me = this.cars[0],
      s = -me.z;
    const lane = [0, -1.45, 1.45].find((d) =>
      this.cars.slice(1).every((c) => Math.abs(c.z - me.z) > 4.4 || Math.abs(c.x - roadX(s) - d) > 2),
    );
    if (lane === undefined) return;
    this.line = lane;
    Object.assign(me, newCar(s, lane, Math.min(me.v, 16)), { dist: me.dist });
    this.hist[0].forEach((h) => Object.assign(h, me));
    this.hits = this.hits.filter((h) => h[1] !== 0);
  }
  tick(input = {}) {
    if (this.done) return;
    const me = this.cars[0];
    this.cars.forEach((car, i) => {
      if (this.times[i] !== null) {
        // Освобождаем створ ворот после финиша.
        if (-car.z < FINISH + 100) advance(car, pilot(car, drivers[i].lane, 35));
        return;
      }
      if (i) keepRivalOnRoad(car, i);
      const crossing = advance(car, i ? rival(car, i) : control(this, input));
      if (crossing !== null) this.times[i] = (this.frame + crossing) * DT;
      if (car.hit > 2) this.hits.push([(this.frame + 1) * DT, i, car.hit]);
    });
    this.frame++;
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        if (this.times[i] === null && this.times[j] === null) separate(this.cars[i], this.cars[j]);
      }
    const offset = Math.abs(me.x - roadX(-me.z));
    if (offset > 7 || Math.abs(me.sl) > 1.3) this.recover();
    this.topSpeed = Math.max(this.topSpeed, me.v);
    this.cars.forEach((c, i) => Object.assign(this.hist[i][this.frame % HISTORY], c));
    while (this.hits.length && this.hits[0][0] < this.time - 1.2) this.hits.shift();
  }
  // Доигрываем оставшийся отрезок для соперников по тем же правилам,
  // не изменяя положение машин в кадре финиша.
  results() {
    if (!this.done) return null;
    const cars = this.cars.map((c) => ({ ...c })),
      times = [...this.times];
    for (let n = this.frame; times.includes(null) && n < this.frame + 90 * HZ; n++) {
      for (let i = 1; i < cars.length; i++)
        if (times[i] === null) {
          keepRivalOnRoad(cars[i], i);
          const f = advance(cars[i], rival(cars[i], i));
          if (f !== null) times[i] = (n + f) * DT;
        }
      for (let a = 1; a < 4; a++)
        for (let b = a + 1; b < 4; b++)
          if (times[a] === null && times[b] === null) separate(cars[a], cars[b]);
    }
    return times
      .map((time, i) => ({ i, time }))
      .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
  }
}
