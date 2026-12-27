import { ManualRace } from './manual.js';
import { grid } from './vehicles.js';
import { DT, HZ } from './race.js';
import { START, FINISH } from './plan.js';
import { clamp, sm } from './course.js';
import { EDGE, LAP } from './circuit.js';
import { track, separation } from './route-motion.js';
import { clearPanels } from './panels.js';
import {
  weapons,
  defaultKit,
  mounts,
  slotX,
  gunHeight,
  protectionTicks,
  rebootTicks,
  validKit,
} from './armory.js';

function fighter(kit, i) {
  return {
    kit: [...kit],
    ammo: kit.map((id) => weapons[id].size),
    ready: [0, 0],
    hp: 100,
    down: 0,
    shield: 0,
    shotAt: [-999, -999],
    hitAt: -999,
    scoreAt: -999,
    blastAt: -999,
    shots: 0,
    hits: 0,
    kills: 0,
    lost: 0,
    boxes: 0,
    attack: 206 + i * 75,
    salvo: 0,
    alert: 0,
    lastHeavy: -800,
  };
}

// Боезапас виден каждому пилоту отдельно. На кольце одни и те же ящики
// снова доступны на втором круге. Сдача назад не даёт бесконечного запаса.
export function supplies(city, circuit) {
  const length = circuit?.length ?? (city ? LAP : FINISH - START);
  const count = circuit ? Math.ceil(length / 116) : city ? 18 : 23;
  const list = [];
  for (let n = 0; n < count; n++) {
    const s = (city ? 0 : START) + 71 + n * (length / count);
    const side = (n % 4 < 2 ? 1 : -1) * (city ? 2.45 : 1.28);
    const pair = n % 3 === 1;
    const add = (d, repair) => {
      list.push({ ...track(city, s, d, circuit), s, d, repair, taken: 0 });
    };
    add(pair || n % 4 !== 2 ? side : 0, false);
    if (pair) add(-side, true);
  }
  return list;
}
export function supplyPass(box, car, city) {
  return city && car.s > box.s + LAP / 2 ? 1 : 0;
}
export function collected(box, i, lap) {
  return (box.taken & (1 << (i + 4 * lap))) !== 0;
}

// Возвращаем проекцию на ближайший участок полотна, не прыгая через стену
// в соседнюю ветвь кольца.
function groundAt(city, s, x, z, circuit) {
  if (!city) s = -z;
  let p = track(city, s, 0, circuit);
  if (city) {
    s += (x - p.x) * p.sin - (z - p.z) * p.cos;
    p = track(true, s, 0, circuit);
  }
  const d = city ? (x - p.x) * p.cos + (z - p.z) * p.sin : x - p.x;
  return { s, d, y: city ? p.y : track(false, s, d).y };
}

function clearLine(city, a, b, circuit) {
  const ds = separation(b.s - a.s, city, circuit);
  const steps = Math.ceil(Math.abs(ds) / 8);
  for (let k = 1; k < steps; k++) {
    const f = k / steps;
    const p = groundAt(city, a.s + ds * f, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, circuit);
    if (Math.abs(p.d) > (circuit ? circuit.wall(p.s, Math.sign(p.d)) : city ? EDGE + 0.6 : 5.18) || p.y > a.y + 1.23 + (b.y - a.y) * f) return false;
  }
  return true;
}

// У оружия нет цели. Два параллельных ствола закреплены по оси
// машины. Крен влияет на положение пушки, направление в плане задаёт
// только угол кузова (h), даже если в заносе скорость смотрит вбок.
export function barrel(car, vehicle, slot, offset = 0) {
  const [height, back] = mounts[vehicle];
  const side = slotX(slot, vehicle) + offset;
  const level = height + gunHeight(slot);
  const sx = Math.cos(car.h),
    sz = Math.sin(car.h);
  const dy = level * Math.cos(car.q) + side * Math.sin(car.q);
  const right = side * Math.cos(car.q) - level * Math.sin(car.q);
  const rear = back * Math.cos(car.p) + dy * Math.sin(car.p);
  return {
    x: car.x + right * sx - rear * sz,
    y: car.y + dy * Math.cos(car.p) - back * Math.sin(car.p),
    z: car.z + right * sz + rear * sx,
    dx: sz,
    dz: -sx,
    slope: Math.tan(car.p),
  };
}

// Бот решает только, когда открывать огонь. Он не передаёт координаты
// соперника снаряду и не может менять направление ствола.
function inLane(race, i, slot, range, width) {
  const a = race.cars[i],
    gun = barrel(a, race.grid[i], slot);
  let nearest = Infinity;
  for (let j = 0; j < 4; j++) {
    const other = race.battle.units[j],
      c = race.cars[j];
    if (i === j || race.times[j] !== null || other.down || other.shield) continue;
    const dx = c.x - gun.x,
      dz = c.z - gun.z;
    const ahead = dx * gun.dx + dz * gun.dz;
    if (ahead < 1.6 || ahead > range || ahead >= nearest || Math.abs(dx * gun.dz - dz * gun.dx) > width)
      continue;
    if (Math.abs(separation(c.s - a.s, race.city, race.circuit)) <= range * 1.25 && clearLine(race.city, a, c, race.circuit))
      nearest = ahead;
  }
  return nearest;
}

// Локальный отрезок против ориентированного кузова. На одном шаге трассер
// успевает пролететь почти два метра, проверки одной конечной точки недостаточно.
function intersection(c, p, x, y, z, height, radius) {
  const dx = p.x - c.x,
    dz = p.z - c.z;
  if (Math.abs(dx) > 5.3 || Math.abs(dz) > 5.3) return 2;
  const co = Math.cos(c.h),
    si = Math.sin(c.h);
  let min = 0,
    max = 1;
  function cut(start, delta, half) {
    if (Math.abs(delta) < 1e-8) return Math.abs(start) <= half;
    const left = (-half - start) / delta,
      right = (half - start) / delta;
    min = Math.max(min, Math.min(left, right));
    max = Math.min(max, Math.max(left, right));
    return min <= max;
  }
  return cut(dx * co + dz * si, x * co + z * si, 0.99 + radius) &&
    cut(dz * co - dx * si, z * co - x * si, 2.05 + radius) &&
    cut(p.y - c.y - height / 2, y, height / 2 + radius)
    ? min
    : 2;
}

export class BattleRace extends ManualRace {
  constructor(city, vehicle = city ? 1 : 0, { manual = false, kit = defaultKit, circuit } = {}) {
    if (!validKit(kit)) throw Error('Неверный комплект оружия');
    if (circuit && !city) throw Error('Автодром доступен только на асфальте');
    super(city, vehicle, 'contact', { manual, lineup: grid(vehicle), circuit });
    this.battle = {
      units: [kit, [0, 3], [2, 5], [1, 4]].map(fighter),
      boxes: supplies(city, circuit),
      shots: [],
      events: [],
      notice: '',
      noticeUntil: 0,
      seq: 0,
    };
  }
  event(type, i, data) {
    const b = this.battle;
    b.events.push({ type, i, at: this.frame, seed: ++b.seq, ...data });
  }
  notify(text, duration = HZ) {
    this.battle.notice = text;
    this.battle.noticeUntil = this.frame + duration;
  }
  // Никакой перезарядки или бесплатной брони по R.
  recover(i = 0) {
    if (!this.battle.units[i].down) super.recover(i);
  }
  sibling() {
    return new BattleRace(this.city, this.vehicle, { manual: this.manual, kit: this.battle.units[0].kit, circuit: this.circuit });
  }
  fork() {
    const sim = super.fork();
    sim.battle = structuredClone(this.battle);
    sim.battle.units.forEach((u, i) => {
      if (u.down) sim.physics.bodies[i].setActive(false);
    });
    return sim;
  }
  pickup(i) {
    const b = this.battle,
      u = b.units[i],
      car = this.cars[i];
    for (const box of b.boxes) {
      const lap = this.circuit ? 0 : supplyPass(box, car, this.city);
      if (
        Math.abs(car.s - box.s - lap * LAP) > 2.5 ||
        Math.abs(car.d - box.d) > 1.64 ||
        collected(box, i, lap) ||
        car.y > box.y + 1.65
      )
        continue;
      let text;
      if (box.repair) {
        if (u.hp === 100) continue;
        const amount = Math.min(42, 100 - u.hp);
        u.hp += amount;
        car.damage = 0;
        clearPanels(car);
        text = '+' + amount + ' к броне';
      } else {
        const gain = u.kit.map((id, k) => Math.min(weapons[id].refill, weapons[id].size - u.ammo[k]));
        if (!gain[0] && !gain[1]) continue;
        u.ammo[0] += gain[0];
        u.ammo[1] += gain[1];
        text = gain
          .map((n, k) => (n ? weapons[u.kit[k]].name + ' +' + n : ''))
          .filter(Boolean)
          .join('  ·  ');
      }
      u.boxes++;
      box.taken |= 1 << (i + 4 * lap);
      if (!i) {
        this.event('box', i, { x: box.x, y: box.y + 0.5, z: box.z, repair: box.repair });
        this.notify(text, 143);
      }
    }
  }
  // Полёт разбитой машины не может пересечь створ или протолкнуть другую машину.
  destroy(i, source) {
    const { units } = this.battle;
    const victim = units[i],
      c = this.cars[i];
    const killer = units[source];
    victim.down = rebootTicks;
    victim.lost++;
    victim.salvo = 0;
    killer.kills++;
    const event = { x: c.x, y: c.y + 0.71, z: c.z, ground: c.gy, vx: c.vx, vz: c.vz, h: c.h };
    this.event('wreck', i, event);
    if (source === 0) this.notify('Соперник разбит   +1', 170);
    this.physics.bodies[i].setActive(false);
    c.vx = c.vz = c.vy = c.v = c.r = c.forward = c.sl = c.thr = c.skid = 0;
    c.steer = c.st = c.brake = c.lock = 0;
    c.rpm = 0.16;
    c.damage = 1;
    c.p = c.q = 0;
    c.y = c.gy;
    c.air = 0;
  }
  respawn(i) {
    const u = this.battle.units[i];
    super.recover(i);
    // В редком случае, когда заняты все полосы, ждём свободную.
    if (!this.physics.bodies[i].isActive()) {
      u.down = 1;
      return;
    }
    // Возврат с хода, чтобы не создавать неподвижную преграду в скоростной связке.
    const car = this.cars[i];
    car.v = car.forward = this.city ? 23 : 19;
    car.vx = car.v * Math.sin(car.h);
    car.vz = -car.v * Math.cos(car.h);
    this.sync(i);
    u.hp = 100;
    u.shield = protectionTicks + (i ? 0 : HZ);
    u.attack = this.frame + protectionTicks + 10;
    u.hitAt = -999;
    this.event('respawn', i, { ...this.point(i) });
    if (!i) this.notify('Машина восстановлена', 100);
  }
  point(i) {
    const c = this.cars[i];
    return { x: c.x, y: c.y + 0.78, z: c.z };
  }
  damage(i, p, amount) {
    const b = this.battle,
      u = b.units[i],
      shooter = b.units[p.owner];
    if (i === p.owner || u.down || u.shield || this.times[i] !== null) return;
    const c = this.cars[i],
      w = weapons[p.id];
    if (!i && this.frame - u.hitAt < (w.blast ? 38 : 10)) return;
    const value = Math.max(1, Math.round(amount * (p.owner ? (i ? 0.7 : 0.42) : 0.91)));
    u.hp = Math.max(0, u.hp - value);
    u.hitAt = shooter.scoreAt = this.frame;
    shooter.hits++;
    const co = Math.cos(c.h),
      si = Math.sin(c.h);
    const dx = p.x - c.x,
      dz = p.z - c.z;
    const point = { x: clamp(co * dx + si * dz, -1, 1), y: clamp(co * dz - si * dx, -2.04, 2.04) };
    const sign = Math.sign(point.x || (i % 2 ? 1 : -1));
    if (w.blast || !u.hp || this.frame - u.blastAt >= 36) {
      this.hit(i, 'Blast', u.hp ? clamp(value * 0.006, 0.065, 0.32) : 0.86, sign, null, point);
      u.blastAt = this.frame;
    }
    if (u.hp === 0) return this.destroy(i, p.owner);
    if (w.blast) {
      const body = this.physics.bodies[i];
      const strength = sm(value, 3, 74);
      const bleed = 1 - 0.23 * strength;
      body.setLinearVelocity({
        x: c.vx * bleed - co * sign * strength * 2.4,
        y: c.vz * bleed - si * sign * strength * 2.4,
      });
      body.setAngularVelocity(c.r - sign * 0.17 * strength);
      c.pv += strength * 0.55;
      c.qv += sign * strength * 0.8;
    }
  }
  launch(i, slot, offset = 0) {
    const b = this.battle,
      u = b.units[i],
      car = this.cars[i],
      id = u.kit[slot];
    const weapon = weapons[id];
    const { x, y, z, dx, dz, slope } = barrel(car, this.grid[i], slot, offset);
    const speed = weapon.speed;
    const p = {
      x,
      y,
      z,
      s: car.s,
      vx: dx * speed,
      vz: dz * speed,
      vy: slope * speed + (weapon.lob ? 7.5 : 0),
      time: this.frame,
      owner: i,
      id,
      gravity: weapon.lob ? 45 : 0,
      life: Math.ceil((weapon.range / speed) * HZ),
    };
    u.shots++;
    u.ammo[slot]--;
    u.ready[slot] = this.frame + weapon.interval;
    u.shotAt[slot] = this.frame;
    if (u.shield && !i) u.shield = Math.min(u.shield, 96);
    b.shots.push(p);
    this.event('fire', i, { id, x, y, z, vx: p.vx, vy: p.vy, vz: p.vz });
    if (!i && u.ammo[slot] === 0) this.notify('Пусто · ищите жёлтый ящик', 140);
  }
  fire(i, slot) {
    const u = this.battle.units[i];
    if (this.frame < u.ready[slot] || !u.ammo[slot]) return;
    if (u.kit[slot] === 2) {
      this.launch(i, slot, -0.184);
      if (u.ammo[slot]) this.launch(i, slot, 0.184);
    } else this.launch(i, slot);
  }
  bot(i) {
    const u = this.battle.units[i];
    if (u.shield || this.frame < u.attack) return;
    if (!u.salvo && u.ammo[1] && this.frame - u.lastHeavy > 626) {
      const w = weapons[u.kit[1]];
      const distance = inLane(this, i, 1, w.lob ? 34 : w.range * 0.8, w.lob ? 4.1 : 2);
      if (distance !== Infinity && distance > 6) {
        this.fire(i, 1);
        u.lastHeavy = this.frame;
        u.attack = this.frame + 141;
        return;
      }
    }
    if (!u.ammo[0] || inLane(this, i, 0, weapons[u.kit[0]].range, 1.65) === Infinity) return;
    if (this.frame < u.ready[0]) return;
    const cycle = Math.floor(this.frame / 140) + 2 * i;
    if (!u.salvo) u.salvo = (u.kit[0] === 1 ? 6 : 3) + (cycle % 3);
    this.fire(i, 0);
    if (!--u.salvo) u.attack = this.frame + 193 + (cycle % 5) * 36;
  }
  impact(p, direct, ground) {
    const weapon = weapons[p.id];
    const hit = direct >= 0;
    const c = this.cars[direct];
    this.event(weapon.blast ? 'boom' : 'spark', p.owner, {
      x: p.x, y: p.y, z: p.z, ground, hit, target: direct, id: p.id,
      vx: c?.vx ?? 0, vz: c?.vz ?? 0,
    });
    if (hit) this.damage(direct, p, weapon.damage);
    if (!weapon.blast) return;
    for (let i = 0; i < 4; i++) {
      if (i === p.owner || i === direct) continue;
      const c = this.cars[i];
      const d = Math.hypot(c.x - p.x, c.y + 0.76 - p.y, c.z - p.z);
      if (d < weapon.blast) this.damage(i, p, weapon.damage * (1 - sm(d, 0.8, weapon.blast)));
    }
  }
  fly(p) {
    const weapon = weapons[p.id],
      b = this.battle;
    const age = this.frame - p.time;
    const dx = p.vx * DT,
      dy = p.vy * DT,
      dz = p.vz * DT;
    p.vy -= p.gravity * DT;
    let hit = -1,
      ratio = 1;
    for (let j = 0; j < 4; j++) {
      if (j === p.owner || this.times[j] !== null || b.units[j].down || b.units[j].shield) continue;
      const c = this.cars[j];
      // В бою уязвимы и башни над крышей.
      const k = intersection(c, p, dx, dy, dz, mounts[this.grid[j]][0] + 0.99, weapon.blast ? 0.18 : 0.07);
      if (!j && weapon.blast) {
        const d = (c.x - p.x) * p.vx + (c.z - p.z) * p.vz;
        const lateral = (c.x - p.x) * p.vz - (c.z - p.z) * p.vx;
        if (d > 0 && d < 37 * weapon.speed && Math.abs(lateral) < 2.9 * weapon.speed)
          b.units[0].alert = this.frame + 34;
      }
      if (k <= ratio) {
        hit = j;
        ratio = k;
      }
    }
    p.x += dx * ratio;
    p.y += dy * ratio;
    p.z += dz * ratio;
    const base = groundAt(this.city, p.s, p.x, p.z, this.circuit);
    p.s = base.s;
    if (
      hit >= 0 ||
      p.y <= base.y + 0.06 ||
      Math.abs(base.d) > (this.circuit ? this.circuit.wall(base.s, Math.sign(base.d)) : this.city ? EDGE + 0.6 : 5.2) ||
      (weapon.blast && age >= p.life)
    ) {
      this.impact(p, hit, base.y);
      return false;
    }
    if (weapon.blast && age % 4 === 0) this.event('trail', p.owner, { x: p.x, y: p.y, z: p.z });
    return age <= p.life;
  }
  advance(input, afterFinish = false) {
    super.advance(input, afterFinish);
    const b = this.battle;
    // В закатном кадре пилоты уже неуязвимы. Остатки дыма догорают по времени.
    if (afterFinish) b.shots.length = 0;
    while (b.events.length && this.frame - b.events[0].at > HZ * 2.65) b.events.shift();
    for (let i = 0; i < 4; i++) {
      if (this.times[i] !== null) continue;
      const u = b.units[i];
      if (u.down) {
        if (!--u.down) this.respawn(i);
        continue;
      }
      if (afterFinish) continue;
      if (u.shield) u.shield--;
      this.pickup(i);
      if (i) this.bot(i);
      else {
        if (input.fire) this.fire(0, 0);
        if (input.heavy) this.fire(0, 1);
      }
    }
    for (let j = b.shots.length - 1; j >= 0; j--) if (!this.fly(b.shots[j])) b.shots.splice(j, 1);
  }
}
