import { wings } from './zones.js';
import {
  openPitLap,
  pitDistance,
  pitEntry,
  pitMotion,
  pitPath,
  PIT_CALL_END,
  PIT_ENTRY_END,
  PIT_LIMIT,
  BOX,
} from './pit.js';
import { onPitApron, PIT_WALL_START, PIT_ENTRY_MARGIN } from './tracks.js';
import { teams } from './teams.js';
import { vehicles } from '../vehicles.js';
import { obstacles } from '../circuit.js';
import {
  clamp,
  mix,
  ease,
  mod,
  angle,
  settings,
  circuits,
  types,
  compoundFor,
  wetTyre,
  wetness,
  sample,
  wall,
  port,
  DT,
  HZ,
} from './spec.js';
import { guide, drive, drivetrain, tyreGrip, tyres } from './power.js';

const endOfLap = (s, t) => (Math.floor(s / t.length) + 1) * t.length;
const relative = (s, lap) => s - Math.round(s / lap) * lap;
const laneSpace = 1.96;
export { PIT_LIMIT };
const speedOrder = (a, b) =>
  a.dnf !== b.dnf
    ? a.dnf
      ? 1
      : -1
    : a.finish && b.finish
      ? a.finish - b.finish
      : a.finish
        ? -1
        : b.finish
          ? 1
          : b.s - a.s;
const rnd = (i) => ((Math.imul(i + 483, 1103515245) >>> 0) % 65537) / 65537;
const defaultGrid = [2, 0, 1, 3, 8, 4, 6, 5, 9, 7, 10];
const gtGrid = [2, 3, 6, 9, 7, 4];
const carName = (v, slot) => (v >= 11 ? teams[v - 11].drivers[slot] : vehicles[v].name.split(' ')[0]);

function grid(race, rivals) {
  const cfg = race.config,
    n = race.formula ? teams.length : 4;
  const start = race.formula ? 5 : 3;
  // One car per constructor. Never duplicate the player’s vehicle.
  const allowed = new Set([cfg.vehicle]);
  const entries = [];
  for (const rival of rivals) {
    if (entries.length >= n - 1) break;
    if (allowed.has(rival.vehicle) || rival.vehicle >= 11 !== cfg.vehicle >= 11) continue;
    allowed.add(rival.vehicle);
    entries.push(rival);
  }
  const cars = (cfg.vehicle >= 11 ? defaultGrid.map((index) => index + 11) : gtGrid).filter(
    (id) => !allowed.has(id),
  );
  return Array.from({ length: n }, (_, i) => {
    const place = i === 0 ? start : i <= start ? i - 1 : i;
    const ai = entries[i - 1];
    const vehicle = i === 0 ? cfg.vehicle : ai ? ai.vehicle : cars.shift();
    const single = vehicle >= 11;
    const entry = single ? teams[vehicle - 11] : null;
    const seat = 0;
    const s = -6 - 8 * place;
    const dry = place % 3 === 0 ? 'S' : place % 3 === 1 ? 'M' : 'H';
    const tyre = !i ? cfg.tyre : (ai?.at(0).tyre ?? compoundFor(race.water, race.mandatory ? dry : 'S'));
    const pace = cfg.pro ? 0.984 : 0.842;
    return {
      id: i,
      grid: place,
      vehicle,
      single,
      seat,
      team: entry,
      number: entry?.numbers[seat] ?? place + 1,
      name: !i ? 'Вы' : ai ? ai.name : carName(vehicle, seat),
      engine: entry?.engine,
      guide: guide(race.track, single),
      recorded: ai,
      pace: pace - 0.0037 * place + 0.048 * rnd(place + race.track.length),
      startDelay: (0.12 + 0.25 * rnd(i)) * HZ,
      s,
      d: (place % 2 ? 1 : -1) * 2.65,
      yaw: 0,
      h: sample(race.track, s).h,
      slip: 0,
      acc: 0,
      v: 0,
      kick: 0,
      distance: 0,
      steer: 0,
      steerAngle: 0,
      lat: 0,
      gas: 0,
      brake: 0,
      gear: 1,
      rpm: single ? 4300 : 1300,
      cut: 0,
      energy: 4,
      boost: 0,
      draft: 0,
      overtake: false,
      fuel: race.mandatory ? Math.min(71, 12 + 0.00029 * race.total) : 6,
      temp: wetTyre(tyre) ? 56 : 72,
      wear: 0,
      tyre,
      used: new Set([tyre]),
      water: race.water,
      skid: 0,
      stops: 0,
      box: 0,
      service: 0,
      pitTime: 0,
      pitLane: 0,
      pitting: null,
      request: null,
      pen: 0,
      front: 0,
      rear: 0,
      suspension: 0,
      wheel: 0,
      lastHit: -5,
      lastWall: -5,
      cooldown: 0,
      powerLoss: 0,
      aero: 0,
      flap: 0,
      drs: false,
      recordedWings: false,
      peak: 0,
      off: 0,
      warnings: 0,
      lap: 1,
      lastLap: 0,
      laps: [],
      sectors: [],
      finish: null,
      dnf: false,
      outAt: 0,
      lane: (place % 2 ? 1 : -1) * 2.65,
      order: place + 1,
      speedTarget: 0,
      passSide: 0,
      gap: Infinity,
    };
  });
}
export class Prix {
  constructor(setup = {}, rivals = []) {
    this.config = settings(setup);
    this.formula = this.config.mode === 'formula';
    this.track = circuits.find((t) => t.key === this.config.track);
    this.total = this.track.length * this.config.laps;
    this.mandatory = this.formula && this.config.laps > 1;
    this.stint = this.formula ? Math.min(Math.max(3 * this.track.length, this.total), 203000) : 0;
    this.water = wetness(this.config.weather, 0);
    this.time = 0;
    this.tick = 0;
    this.done = false;
    this.events = [];
    this.news = null;
    this.sc = null;
    this.noSC = 0;
    this.yellow = 0;
    this.cars = grid(this, rivals);
    this.me = this.cars[0];
    this.order = this.cars.slice().sort(speedOrder);
    this.leader = this.order[0];
    this.removed = new Set();
    this.nextDetection = this.track.length - 220;
  }
  hasStrategy(c = this.me) {
    return !this.mandatory || c.used.has('I') || c.used.has('W') || c.used.size >= 2;
  }
  advice(c = this.me) {
    const remaining = this.total - Math.max(0, c.lap * this.track.length);
    const quick = remaining < this.stint * 0.48;
    let type = c.tyre === 'M' ? (quick ? 'S' : 'H') : 'M';
    if (!this.hasStrategy(c) && c.used.has(type)) type = type === 'M' ? 'H' : 'M';
    // Forecast the next stint, even if the request was made off the grid.
    const lap = c.lap + (c.s > 0 && mod(c.s, this.track.length) > this.track.length + PIT_CALL_END ? 1 : 0);
    const horizon = Math.max(0.56, this.config.laps * 0.036);
    const projected = Math.max(0, this.leader.s - c.s) / this.track.length;
    return compoundFor(
      wetness(this.config.weather, clamp((lap + horizon + projected) / this.config.laps)),
      type,
    );
  }
  radio(text, forSeconds = 3, flag = 'normal') {
    this.news = { text, until: this.time + forSeconds, flag };
  }
  recommend(c = this.me, i = c.guide.index(c.s)) {
    const grip = clamp(tyreGrip(c), 0.26, 1.04);
    const free = c.guide.target[i];
    const correction = Math.sqrt(grip) * (1 - 0.32 * c.front - 0.23 * c.rear - 0.22 * c.suspension);
    const speed = (c.id ? c.pace : 0.916) * (1 - 0.115 * c.water);
    const straight = Math.max(correction, 0.87 - 0.11 * c.water);
    const room = ease(free, 68, c.single ? 99 : 83);
    return free * mix(speed, 1, ease(free, 57, c.single ? 99 : 83)) * mix(correction, straight, room * room);
  }
  recover(c = this.me) {
    if (c.pitting || c.dnf || c.finish || c.cooldown > 0) return;
    // Do not advance to the next turn or allow a reset to repair a car.
    c.yaw = c.v = c.kick = c.acc = c.lat = c.slip = c.steer = 0;
    c.drs = false;
    c.flap = c.aero = 0;
    c.gear = 1;
    c.d = clamp(c.d, -this.track.width * 0.4, this.track.width * 0.4);
    c.cooldown = 2.2;
    if (c.id === 0) {
      c.pen += 3;
      this.radio('Возврат на трассу · +3 с', 2.2, 'warn');
    }
  }
  deploy() {
    if (!this.formula || this.sc || this.time < this.noSC || this.leader.s > this.total - 370) return;
    // A collision may change the order within this very physics step.
    const field = this.cars
      .filter((c) => !c.dnf && !c.finish && !c.pitting && (c.v > 2 || this.time < 2))
      .sort((a, b) => b.s - a.s);
    if (!field.length || this.me.dnf) return;
    this.sc = {
      s: field[0].s + 64,
      v: Math.max(33, field[0].v * 0.96),
      queue: field,
      start: this.time,
      phase: 'collect',
      d: 0,
      leaving: 0,
      end: 0,
    };
    this.radio('Машина безопасности · без обгонов', 4, 'warn');
    this.events.push({ kind: 'sc' });
  }
  paceLimit(c) {
    if (!this.sc) return Infinity;
    const { queue, s, v } = this.sc,
      i = queue.indexOf(c),
      front = queue[i - 1];
    if (i < 0) return 35;
    const dist = (front?.s ?? s) - c.s,
      speed = front?.v ?? v;
    return clamp(speed + (dist - (front ? 11 : 20)) * 0.7, 0, 45);
  }
  safety() {
    const sc = this.sc;
    if (!sc) return;
    sc.queue = sc.queue.filter(
      (c) => !c.dnf && !c.finish && !c.pitting && (c.id || c.v > 1 || this.time - sc.start < 4),
    );
    if (!sc.queue.includes(this.me) && this.me.v > 10 && !this.me.pitting && !this.me.dnf) {
      sc.queue.push(this.me);
      sc.queue.sort((a, b) => b.s - a.s);
    }
    const front = sc.queue[0];
    if (!front) {
      this.sc = null;
      return;
    }
    const age = this.time - sc.start;
    const g = front.guide;
    const target = Math.min(36, g.target[g.index(sc.s)] * 0.83);
    sc.v += clamp(target - sc.v, -10 * DT, 4 * DT);
    sc.s += sc.v * DT;
    if (sc.phase === 'collect' && (age > (this.config.laps > 5 ? 58 : 21) || sc.s > this.total - 280)) {
      sc.phase = 'restart';
      sc.leaving = this.time;
      sc.end = sc.s + Math.max(105, sc.v * 5);
      this.radio('Машина безопасности уходит', 3, 'warn');
    }
    if (sc.phase === 'restart') {
      sc.d =
        this.track.pitSide * (this.track.width * 0.5 + 0.7) * ease(this.time, sc.leaving, sc.leaving + 3.8);
      if (front.s >= sc.end || this.time - sc.leaving > 10) {
        this.noSC = this.time + 20;
        this.sc = null;
        this.yellow = 0;
        this.radio('Зелёный флаг · рестарт', 3, 'green');
      }
    }
  }
  request(type) {
    if (!Number.isFinite(pitDistance(this))) return;
    this.me.request = types.includes(type) ? type : null;
    this.radio(this.me.request ? 'Боксы · шины ' + this.me.request : 'Пит-стоп отменён', 2);
  }
  autopit(c) {
    if (!this.formula || c.id === 0 || c.s < 50 || c.request || c.pitting) return;
    const lap = endOfLap(c.s, this.track);
    if (lap > this.total - 0.01 || lap - c.s > this.track.pitIn + 260) return;
    if (c.recorded) {
      const stop = c.recorded.stops.find(
        (box) => box.s >= lap - this.track.pitIn - PIT_ENTRY_MARGIN && box.s < lap + PIT_WALL_START + 12,
      );
      if (stop?.tyre) {
        c.request = stop.tyre;
        return;
      }
      if (c.front <= 0.42 && c.wear < 0.91 && (this.hasStrategy(c) || lap < this.total - this.track.length))
        return;
    }
    const mixRain = this.config.weather === 'mixed';
    const due = !this.hasStrategy(c) && lap >= this.total - this.track.length;
    const planned =
      this.config.laps <= 5 &&
      !c.stops &&
      c.lap >= Math.ceil(this.config.laps * (c.tyre === 'S' ? 0.32 : c.tyre === 'H' ? 0.63 : 0.45));
    const change = this.advice(c);
    if (
      due ||
      c.front > 0.42 ||
      c.wear > 0.66 ||
      (!mixRain && planned && this.mandatory) ||
      (mixRain && wetTyre(c.tyre) !== wetTyre(change))
    )
      c.request = change;
  }
  enter(c, line) {
    const pitBox = BOX + 20 * (((c.vehicle - this.me.vehicle + 16) % 11) - 5);
    c.pitting = {
      line,
      start: c.s,
      from: c.d,
      approach: Math.max(PIT_LIMIT, c.v),
      heading: c.yaw,
      previous: c.tyre,
      damage: c.front,
      wear: c.wear,
      repair: c.front > 0.22,
      pen: c.pen,
      release: 0,
      box: line + pitBox,
      phase: 'in',
      type: c.request,
      time: 0,
      duration: 0,
    };
    c.request = null;
    c.steer = c.steerAngle = 0;
    c.lat = c.kick = c.off = 0;
    c.warned = false;
    c.drs = false;
    c.flap = c.aero = 0;
    c.boost = 0;
    c.skid = 0;
    c.slip = 0;
    if (c.id === 0) this.radio('Пит-лейн · лимит 80 км/ч', 2);
  }
  service(c) {
    const t = this.track,
      pit = c.pitting;
    const prior = c.s;
    c.pitLane += DT;
    if (pit.phase === 'stop') {
      pit.time += DT;
      const motion = pitMotion(pit);
      c.service = motion.wheels;
      c.rpm = 4800 + 540 * Math.sin(pit.time * 14);
      if (c.service >= 0.57 && c.tyre !== pit.type) c.tyre = pit.type;
      if (motion.remaining <= 0) {
        c.used.add(pit.type);
        c.stops++;
        c.temp = wetTyre(c.tyre) ? 54 : 72;
        c.wear = 0;
        c.front = 0;
        c.suspension *= 0.74;
        c.pen = 0;
        c.service = 0;
        c.pitTime = pit.time;
        pit.phase = 'out';
        if (!c.id) this.radio('Выпуск · ' + pit.time.toFixed(2).replace('.', ',') + ' с', 2, 'green');
      }
    } else {
      const inBox = pit.phase === 'in';
      if (!inBox) pit.release += DT;
      const gap = pit.box - c.s;
      const limit = Math.sqrt(PIT_LIMIT ** 2 + Math.max(0, pit.line + PIT_ENTRY_END - c.s) * 31);
      let target = inBox ? Math.min(pit.approach, limit, Math.sqrt(Math.max(0, gap) * 28)) : PIT_LIMIT;
      for (const other of this.cars) {
        if (c === other || !other.pitting || other.pitting.phase === 'stop') continue;
        const ahead = other.s - c.s;
        if (ahead > 0 && ahead < 16 && Math.abs(c.d - other.d) < 2.05)
          target = Math.min(target, Math.max(0, (ahead - 5) * 2.2 + other.v));
      }
      c.acc = clamp((target - c.v) / DT, -31, 10.5);
      c.v = Math.min(limit, Math.max(0, c.v + c.acc * DT));
      c.s += DT * c.v;
      c.gas = c.acc > 0 ? 0.6 : 0.16;
      c.brake = c.acc < 0 ? 1 : 0;
      if (inBox && pit.box - c.s < 0.004) {
        c.s = pit.box;
        c.v = 0;
        c.acc = 0;
        c.brake = 1;
        c.gas = 0.12;
        pit.phase = 'stop';
        pit.wheelTime = 2.24 + 0.52 * rnd(c.number + c.stops * 3);
        pit.duration = pit.wheelTime + (pit.repair ? 5.3 : 0);
        c.gear = 1;
      }
      const old = c.d;
      c.d = pitPath(t, c.s, pit);
      const heading = Math.atan2(c.d - old, Math.max(0.15, c.s - prior));
      c.yaw = pit.phase === 'stop' ? 0 : mix(pit.heading, heading, ease(c.s - pit.start, 0, 11));
      c.steerAngle = clamp(c.yaw, -0.37, 0.37);
      c.distance += c.s - prior;
      c.h = sample(t, c.s).h;
      drivetrain(c, c.gas, c.brake, false, false, false, 0, true);
      if (c.s >= pit.line + t.pitOut) {
        c.d = c.yaw = 0;
        c.pitting = null;
        c.cooldown = 1;
        if (this.sc) {
          this.sc.queue.push(c);
          this.sc.queue.sort((a, b) => b.s - a.s);
        }
        if (!c.id) this.radio('Выезд · берегите холодные шины', 2);
      }
    }
  }

  // The AI follows a target line, but has a throttle map and a speed profile
  // for its current compound. It brakes for slower cars before changing lanes.
  plan(c) {
    this.autopit(c);
    const g = c.guide,
      i = g.index(c.s),
      k = g.k[g.index(c.s + Math.max(14, c.v * 0.56))];
    let target = this.recommend(c, i);
    const straight = g.straight[i];
    if (target > 85) target *= Math.fround(c.pace ** 0.32);
    const edge = this.track.width * 0.5 - 1.42;
    let avoid = 0;
    let d = mix(
      (c.grid % 2 ? 1 : -1) * 2.65,
      clamp(-k * 230, -edge * 0.74, edge * 0.74) + 0.84 * Math.fround(Math.sin(c.id * 4.8 + c.s * 0.0023)),
      ease(this.time, 2.1, 7),
    );
    // Blend in from the assigned grid slot. On-track rivals keep the
    // player's recorded braking points and line unless traffic intervenes.
    if (c.recorded) {
      const pace = c.recorded.line(c.s + Math.max(3, c.v * 0.07));
      c.recordedWings = pace.flap >= 0.5;
      const path = c.recorded.line(c.s + Math.max(6, c.v * 0.48));
      const blend = ease(c.s, 4, 125);
      if (!pace.inPit)
        target = mix(target, Math.max(7, pace.v) * (1 - 0.18 * c.front - 0.12 * c.rear), blend);
      if (!path.inPit) d = mix(d, clamp(path.d, -edge, edge), blend);
    }
    const toPit = endOfLap(c.s, this.track) - c.s - this.track.pitIn;
    if (c.request && toPit < 260) {
      d = mix(d, edge * this.track.pitSide, ease(toPit, 255, 36));
      target = Math.min(target, Math.sqrt(Math.max(0, toPit + this.track.pitIn - 155) * 31 + PIT_LIMIT ** 2));
    }
    if (this.sc) {
      target = Math.min(target, this.paceLimit(c));
      d *= 0.31;
    } else {
      const next = c.blocker ?? c.ahead;
      const opening = next ? relative(next.s - c.s, this.track.length) : Infinity;
      if (
        next &&
        opening < Math.max(24, (c.v - next.v) * 2.4) &&
        Math.abs(c.d - next.d) < 2.78 &&
        (straight || next.v < 12 || opening < 13)
      ) {
        const left = next.d - 2.85,
          right = next.d + 2.85;
        if (c.passSide === 0) c.passSide = c.d < next.d ? -1 : 1;
        if (right > edge) c.passSide = -1;
        if (left < -edge) c.passSide = 1;
        d = c.passSide < 0 ? left : right;
        if (!straight || opening < 16)
          target = Math.min(target, Math.max(0, next.v + (opening - 6.1) * 1.75));
        avoid = 1;
      } else c.passSide = 0;
      if (this.time < 7 && next?.v > 8) d = mix(d, (c.grid % 2 ? 1 : -1) * 2.65, 0.88);
      for (const other of this.cars) {
        if (c === other || other.pitting || other.dnf || other.finish) continue;
        if (Math.abs(relative(other.s - c.s, this.track.length)) < 9 && Math.abs(d - other.d) < 2.43)
          d = other.d + (c.d < other.d ? -2.55 : 2.55);
      }
    }
    c.lane = clamp(d, -edge, edge);
    c.speedTarget = Math.max(0, target);
    c.lateralRate = avoid ? 5.4 : 3.74;
  }
  ai(c) {
    if (this.tick < c.startDelay) return;
    if ((this.tick + c.id) % 5 === 0 || !c.speedTarget) this.plan(c);
    const g = c.guide,
      i = g.index(c.s);
    let desired = c.speedTarget;
    const near = c.blocker;
    if (near && c.clearance < 85) {
      const space = Math.max(0, c.clearance - 6.7);
      desired = Math.min(
        desired,
        Math.sqrt(near.v ** 2 + space * (c.single ? 32 : 16)),
        near.v + space * 1.32,
      );
    }
    const delta = desired - c.v;
    c.gas = clamp(0.15 + delta * 0.22);
    c.brake = clamp(-delta * 0.36);
    const boost = c.energy > 1.3 && (c.gap < 42 || this.time < 12) && c.v > 30;
    const a = drivetrain(c, c.gas, c.brake, boost, wings(this, c, false, true), false, 0, !!this.sc);
    c.acc = clamp(Math.min(delta / DT, a - 9.81 * g.grade[i]), c.single ? -43 : -15, 18);
    c.v = Math.max(0, c.v + c.acc * DT);
    let change = clamp((c.lane - c.d) * 1.8, -c.lateralRate, c.lateralRate) * ease(c.v, 0, 6);
    if (near && c.clearance < 7.6 && near.v < 3 && c.v < 4) {
      const away = c.d > near.d ? 1 : -1;
      const boundary = this.track.width * 0.5 - 1.1;
      change = (Math.abs(near.d + away * 2.35) < boundary ? away : -away) * 1.6;
    }
    if ((change > 0 && c.right < 2.1) || (change < 0 && c.left < 2.1)) change = 0;
    c.d += DT * (change + c.kick);
    c.kick *= 0.91;
    c.s += DT * c.v;
    c.distance += DT * c.v;
    c.lat = g.k[i] * c.v * c.v;
    c.steerAngle = clamp(3.4 * g.k[i] + change / Math.max(18, c.v), -0.36, 0.36);
    c.steer = c.steerAngle * 3;
    c.yaw = mix(c.yaw, Math.fround(Math.atan2(change, Math.max(9, c.v))), DT * 10);
    c.skid = 0.07 * ease(Math.abs(c.lat), 29, 46);
    c.fuel = Math.max(0, c.fuel - c.v * c.gas * DT * 0.00029);
    tyres(c, this.stint, c.skid);
  }
  contact(c, impact, location = 'front', side = 1, wallHit = false) {
    if (impact < 1.6 || c.dnf || c.pitting || c.cooldown > 0 || this.time - c.lastHit < 0.44) return;
    c.lastHit = this.time;
    c.drs = false;
    if (wallHit) c.lastWall = this.time;
    const severe = clamp((impact - 2) / (c.single ? 30 : 37));
    c[location] = clamp(c[location] + severe * (location === 'suspension' ? 0.56 : 1.04));
    if (c.single && (impact > 25 || c.suspension > 0.58)) c.suspension = clamp(c.suspension + 0.26 * severe);
    if (this.formula && (impact > 42 || c.suspension >= 0.99 || (c.rear > 0.97 && c.front > 0.93))) {
      c.wheel = (location === 'rear' ? 3 : 1) + (side > 0 ? 1 : 0);
      c.dnf = true;
      c.outAt = this.time;
      c.v *= 0.39;
      if (c.id === 0) {
        this.done = true;
        this.reason = 'Сход · повреждена подвеска';
      }
    }
    if (!c.id && severe > 0.27)
      this.radio(
        c.dnf
          ? 'Сход'
          : location === 'front'
            ? 'Повреждено переднее крыло'
            : location === 'rear'
              ? 'Повреждена задняя часть'
              : 'Повреждена подвеска',
        3,
        'warn',
      );
    this.events.push({
      kind: 'crash',
      id: c.id,
      s: c.s,
      d: c.d,
      v: c.v,
      side,
      impact,
      location,
      wheel: c.wheel,
      part: severe > 0.49 || c.wheel,
    });
    if (impact > 8) this.yellow = this.time + 3;
    if (impact >= (c.id ? 26 : 16) || c.dnf) this.deploy();
  }
  limits(c) {
    const t = this.track,
      side = c.d < 0 ? -1 : 1;
    const radius = 0.92 + 1.23 * Math.abs(Math.fround(Math.sin(c.yaw)));
    const edge = wall(t, c.s, side, openPitLap(this)) - radius;
    if (Math.abs(c.d) > edge) {
      c.d = side * edge;
      const normal = (c.v * Math.fround(Math.sin(c.yaw - c.slip)) + c.kick) * side;
      if (normal > 0.2) {
        this.contact(c, normal + Math.abs(c.v) * 0.045, c.v >= 0 ? 'front' : 'rear', side, true);
        c.v *= clamp(1 - 0.017 * normal, 0.22, 0.986);
        // Reflect the outward velocity and leave a small inward component.
        // Do not constrain the steering after separating from the wall.
        c.yaw = -side * Math.sign(c.v) * clamp(Math.abs(c.yaw) * 0.27, 0.065, 0.37);
        c.lat *= 0.27;
        c.slip = 0;
        c.kick = -side * Math.min(3.7, normal * 0.14);
      }
    }
    const outside = Math.abs(c.d) > t.width * 0.5 + 1 && !onPitApron(t, c.s, c.d);
    if (outside) {
      c.off += DT;
      if (c.off >= 0.5 && !c.warned && c.v > 14 && this.formula && this.time - c.lastWall > 1) {
        c.warned = true;
        c.warnings++;
        if (c.warnings % 3 === 0) {
          c.pen += 5;
          this.radio('Границы трассы · +5 с', 3, 'warn');
        } else this.radio('За пределами трассы · ' + (c.warnings % 3) + '/3', 2, 'warn');
      }
    } else {
      c.off = 0;
      c.warned = false;
    }
  }
  cityProps(c) {
    for (let i = 0; i < obstacles.length; i++) {
      if (this.removed.has(i)) continue;
      const p = obstacles[i];
      if (
        Math.abs(relative(c.s - p.s, this.track.length)) > p.depth + 1.95 ||
        Math.abs(c.d - p.d) > p.width + 0.94
      )
        continue;
      this.removed.add(i);
      this.events.push({ kind: 'prop', id: i, s: p.s, d: p.d, v: c.v, car: c.id });
      this.contact(c, p.drag * c.v * 1.6, 'front', p.d < c.d ? -1 : 1);
      c.v *= 1 - p.drag;
    }
  }
  neighbors() {
    const n = this.cars.length,
      len = this.track.length;
    for (let i = 0; i < n; ++i) {
      const c = this.cars[i];
      c.gap = Infinity;
      c.ahead = null;
      c.draft = 0;
      c.clearance = c.left = c.right = Infinity;
      c.blocker = null;
      if (c.dnf || c.finish || c.pitting) continue;
      for (let j = 0; j < n; ++j) {
        const b = this.cars[j];
        if (i === j || b.finish || b.dnf || b.pitting) continue;
        const diff = relative(b.s - c.s, len);
        if (diff > 0 && diff < c.clearance && Math.abs(b.d - c.d) < 2.18) {
          c.blocker = b;
          c.clearance = diff;
        }
        if (Math.abs(diff) < 7.4) {
          if (b.d < c.d) c.left = Math.min(c.left, c.d - b.d);
          else c.right = Math.min(c.right, b.d - c.d);
        }
        if (diff >= 0 && diff < c.gap) {
          c.gap = diff;
          c.ahead = b;
          c.draft = diff < 62 ? clamp((62 - diff) / 50) * clamp(1 - Math.abs(b.d - c.d) / 3.3) : 0;
        }
      }
    }
  }
  collisions() {
    const len = this.track.length;
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      if (a.dnf || a.finish || a.pitting || a.cooldown > 0) continue;
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        if (b.dnf || b.finish || b.pitting || b.cooldown > 0) continue;
        const ds = relative(b.s - a.s, len),
          dd = b.d - a.d;
        const gap = Math.abs(ds),
          span = (a.single ? 2.54 : 2.22) + (b.single ? 2.54 : 2.22);
        if (gap > span || Math.abs(dd) > laneSpace) continue;
        if (this.sc && a.id && b.id) continue;
        const dir = Math.sign(dd) || 1;
        const first = ds > 0 ? b : a,
          last = ds > 0 ? a : b;
        if (gap > span - 1.6 && Math.abs(dd) < 1.65) {
          const overlap = span - gap;
          const diff = last.v - first.v;
          last.s -= Math.min(1.05, overlap * 0.8);
          first.s += overlap * 0.2;
          if (diff > 0) {
            last.v = Math.max(0, last.v - diff * 0.66);
            first.v += diff * 0.45;
            this.contact(last, diff * 0.83, 'front', dir);
            this.contact(first, diff * 0.72, 'rear', -dir);
          }
        } else {
          const overlap = laneSpace - Math.abs(dd);
          const closing = Math.max(
            0,
            (a.v * Math.fround(Math.sin(a.yaw)) + a.kick - b.v * Math.fround(Math.sin(b.yaw)) - b.kick) * dir,
          );
          const energy = closing + 0.18 * Math.abs(a.v - b.v);
          a.d -= dir * overlap * 0.5;
          a.kick -= dir * Math.min(4, closing * 0.58);
          b.d += dir * overlap * 0.5;
          b.kick += dir * Math.min(4, closing * 0.58);
          this.contact(a, energy, 'suspension', dir);
          this.contact(b, energy, 'suspension', -dir);
        }
      }
    }
  }
  timing(c, before) {
    const t = this.track;
    if (c.dnf || c.finish || c.s <= before) return;
    const line = c.lap * t.length;
    const marker = line - 220;
    if (before < marker && c.s >= marker) {
      c.nextOvertake = !!c.ahead && c.gap < Math.max(4, c.v) && !this.sc && !c.pitting;
    }
    const sector = ((c.sectors.length + 1) * t.length) / 3;
    if (c.s >= sector) c.sectors.push(this.time - DT * clamp((c.s - sector) / (c.s - before)));
    if (c.s < line) return;
    const cross = this.time - DT * clamp((c.s - line) / (c.s - before));
    c.laps.push(cross - c.lastLap);
    c.lastLap = cross;
    if (c.lap === this.config.laps) {
      c.finish = cross + c.pen;
      if (!this.hasStrategy(c)) {
        c.dnf = true;
        if (c.id === 0) this.reason = 'Дисквалификация · один состав шин';
      }
      if (!c.id) this.done = true;
      return;
    }
    c.lap++;
    c.overtake = !!c.nextOvertake;
    if (c.overtake) c.energy = Math.min(4, c.energy + 0.5);
    if (!c.id) {
      if (!this.hasStrategy(c) && c.lap === this.config.laps)
        this.radio('Один состав · финиш вне зачёта', 4, 'warn');
      else if (!this.hasStrategy(c) && !c.request && c.lap === this.config.laps - 1)
        this.radio('Зайдите в боксы на этом круге', 4, 'warn');
      else if (c.overtake) this.radio('Доступен режим обгона', 2.4, 'green');
      else this.radio('Круг ' + c.lap + ' из ' + this.config.laps, 2.4);
    }
  }
  step(input = {}) {
    if (this.done) return;
    this.events.length = 0;
    this.tick++;
    this.time = this.tick / HZ;
    if (input.recover) this.recover();
    if (input.pit !== undefined) this.request(input.pit);
    this.safety();
    if (this.tick % 3 === 1) this.neighbors();
    this.water = wetness(this.config.weather, Math.max(0, this.leader.s) / this.total);
    for (const c of this.cars) {
      c.water = this.water;
      c.cooldown = Math.max(0, c.cooldown - DT);
      if (c.dnf) {
        c.s += DT * c.v;
        c.v = Math.max(0, c.v - DT * 11);
        c.yaw += c.v * 0.004;
        continue;
      }
      if (c.finish) {
        c.s += DT * c.v;
        c.v = Math.max(0, c.v - 1.3 * DT);
        continue;
      }
      const before = c.s;
      if (c.pitting) this.service(c);
      else {
        const line = endOfLap(c.s, this.track);
        if (c.id) this.ai(c);
        else drive(this, c, input);
        if (
          this.formula &&
          line === c.lap * this.track.length &&
          line < this.total &&
          pitEntry(this.track, c, before, line)
        ) {
          if (!c.request) c.request = this.advice(c);
          this.enter(c, line);
        } else {
          if (!c.id) this.limits(c);
          if (this.track === port) this.cityProps(c);
        }
      }
      if (this.sc && !c.pitting && !c.dnf) {
        const sc = this.sc,
          k = sc.queue.indexOf(c),
          car = sc.queue[k - 1];
        const max = k > 0 ? car.s - 5.8 : sc.s - 9;
        if (k >= 0 && c.s > max) {
          c.s = Math.max(before, max);
          c.v = Math.max(0, Math.min(c.v, car?.v ?? sc.v));
        }
      }
      c.peak = Math.max(c.peak, Math.max(0, c.v) * 3.6);
      this.timing(c, before);
    }
    this.collisions();
    // A finish, flag, impact or zone edge can be reached mid-tick. Clear the
    // latch now, while the actual flaps still take a few frames to close.
    for (const car of this.cars) if (car.drs) wings(this, car, false);
    const me = this.me;
    if (!me.pitting) me.h = sample(this.track, me.s).h;
    this.order.sort(speedOrder);
    this.leader = this.order[0];
    for (let i = 0; i < this.order.length; i++) this.order[i].order = i + 1;
    if (me.dnf) me.order = this.cars.length;
    // Penalties change the classification even when a pursuer is still on track.
    if (this.done && me.finish && !me.dnf && me.pen > 0) {
      me.order += this.order.filter(
        (c) => !c.finish && !c.dnf && c.s + Math.max(c.v, 12) * (me.pen - c.pen) > this.total,
      ).length;
    }
    const until = endOfLap(me.s, this.track) - me.s;
    if (
      this.mandatory &&
      me.lap === this.config.laps - 1 &&
      !this.hasStrategy(me) &&
      (!me.request || me.request === me.tyre) &&
      !me.pitting &&
      !me.reminded &&
      until < this.track.pitIn + 710 &&
      until > this.track.pitIn
    ) {
      me.reminded = true;
      this.radio('Смените состав · в боксы до финиша круга', 5, 'warn');
    }
  }
}
