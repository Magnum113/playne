import { Race, DT, HISTORY, HZ } from './race.js';
import { START, FINISH } from './plan.js';
import { grid } from './vehicles.js';
import { followRecording } from './rival.js';
import { clamp } from './course.js';
import { obstacles, road, wrap, LAP, DISTANCE } from './circuit.js';
import { dynamics, motion, traction, manualDrive } from './tyres.js';
import { suspensionRig } from './suspension.js';
import { fracture, clearPanels } from './panels.js';
import {
  boundaries,
  computer,
  contactGrip,
  locate,
  separation,
  startLane,
  suspension,
  track,
} from './route-motion.js';

const props = Array.from({ length: LAP / 10 }, (_, i) =>
  obstacles.map((o, id) => ({ ...o, id })).filter((o) => Math.abs(o.s - 10 * i - 5) <= 11),
);

function spawn(city, s, d, speed = 0, circuit) {
  const p = track(city, s, d, circuit);
  return {
    s,
    d,
    x: p.x,
    z: p.z,
    y: p.y,
    gy: p.y,
    h: p.angle,
    offAngle: 0,
    p: p.slope || 0,
    q: 0,
    pv: 0,
    qv: 0,
    pitch: 0,
    vx: speed * p.sin,
    vy: 0,
    vz: -speed * p.cos,
    r: 0,
    v: speed,
    forward: speed,
    u: 0,
    accel: 0,
    lateral: 0,
    air: 0,
    sl: 0,
    st: 0,
    rollFL: 0,
    rollFR: 0,
    rollRL: 0,
    rollRR: 0,
    dist: 0,
    steer: 0,
    thr: 0,
    g: 0,
    rpm: 0.16,
    reverse: 0,
    brake: 0,
    hit: 0,
    cooldown: 0,
    damage: 0,
    lock: 0,
    slide: 0,
    skid: 0,
    stalled: 0,
    rub: 0,
    scrape: 0,
  };
}

function driver(input) {
  return {
    st: input.steer ?? Number(!!input.right) - Number(!!input.left),
    thr: Number(input.gas || 0),
    brk: Number(!!input.brake),
    holdBrake: !!input.holdBrake,
    hand: !!input.hand,
  };
}

export class ManualRace extends Race {
  constructor(
    city,
    vehicle = city ? 1 : 0,
    profile = 'contact',
    { manual = false, rivals = [], lineup, circuit } = {},
  ) {
    super(
      vehicle,
      Array.from({ length: 4 }, (_, i) => spawn(city, city ? i * 6.4 : START + i * 5.8, startLane(city, i), 0, circuit)),
    );
    this.city = city;
    this.circuit = circuit;
    this.profile = profile;
    this.manual = manual;
    this.rivals = rivals;
    this.grid = lineup ?? (city ? grid(vehicle) : [vehicle, 0, 0, 0]);
    for (let i = 0; i < rivals.length; i++) this.grid[i + 1] = rivals[i].vehicle;
    this.broken = new Set();
    this.lapTime = null;
    this.driftTime = 0;
    this.driftDistance = 0;
    this.lastDrift = 0;
    this.lastDriftAt = -5;
    this.longestDrift = 0;
    this.events = city ? this.hits : [];
    this.physics = dynamics(circuit?.rails ?? boundaries(city), true, this.cars, this.grid, (i, j, energy, point) => {
      const c = this.cars[i];
      if (c.cooldown > 0 || energy < 1.38) return;
      const side = j < 0 ? Math.sign(c.d) : Math.sign(this.cars[j].d - c.d);
      this.hit(
        i,
        j < 0 ? 'Wall' : 'Car',
        clamp(energy * (j < 0 ? 0.024 : 0.017), 0.06, 0.53),
        side,
        undefined,
        point,
      );
    });
    circuit?.filterContacts(this.physics.world, this.cars);
    if (profile !== 'manual') {
      this.rigs = this.cars.map((c, i) => {
        const rig = suspensionRig(
          this.grid[i],
          this.physics.bodies[i].getMass(),
          city,
          profile === 'contact',
          circuit,
        );
        rig.reset(c);
        clearPanels(c);
        this.hist[i].forEach((h) => Object.assign(h, c));
        return rig;
      });
    }
  }
  hit(i, kind, energy, sign, item, point) {
    const c = this.cars[i],
      before = c.damage;
    if (energy > 0.04) {
      c.damage = clamp(c.damage + energy * (kind === 'Wall' ? 0.7 : 0.86));
      c.cooldown = kind === 'Wall' ? 0.42 : 0.26;
    }
    const time = (this.frame + 1) * DT;
    const contact = this.rigs ? fracture(c, energy, kind, sign, point) : {};
    if (this.rigs && energy > 0.09) {
      c.pv += clamp(contact.localZ * energy * 0.65, -0.69, 0.69);
      c.qv -= contact.localX * energy * 1.35;
    }
    this.events.push({
      time,
      i,
      kind,
      energy,
      sign,
      s: item?.s ?? (this.circuit?.wrap ?? wrap)(c.s),
      d: item?.d ?? c.d,
      v: c.v,
      detached: before < 0.52 && c.damage >= 0.52,
      ...contact,
    });
    if (!this.city) this.hits.push([time, i, energy * 20]);
  }
  obstacles(i) {
    const c = this.cars[i],
      s = wrap(c.s);
    const a = Math.abs(Math.sin(c.offAngle)),
      b = Math.abs(Math.cos(c.offAngle));
    for (const item of props[Math.floor(s / 10)]) {
      if (
        this.broken.has(item.id) ||
        Math.abs(s - item.s) > item.depth + 2.03 * b + 0.91 * a ||
        Math.abs(c.d - item.d) > item.width + 0.91 * b + 2.03 * a
      )
        continue;
      this.broken.add(item.id);
      const energy = item.drag * clamp(c.v / 45, 0.26, 1.34);
      const sign = Math.sign(item.d - c.d || item.d);
      const target = road(item.s, item.d);
      const dx = target.x - c.x,
        dz = target.z - c.z;
      const point = {
        x: dx * Math.cos(c.h) + dz * Math.sin(c.h),
        y: dz * Math.cos(c.h) - dx * Math.sin(c.h),
      };
      this.hit(i, item.type, energy, sign, item, point);
      const body = this.physics.bodies[i];
      body.setLinearVelocity({
        x: c.vx * (1 - energy) - Math.cos(c.h) * energy * sign * 7,
        y: c.vz * (1 - energy) - Math.sin(c.h) * energy * sign * 7,
      });
      body.setAngularVelocity(c.r - sign * energy * 0.43);
    }
  }
  sync(i) {
    const c = this.cars[i],
      body = this.physics.bodies[i];
    body.setTransform({ x: c.x, y: c.z }, c.h);
    body.setLinearVelocity({ x: c.vx, y: c.vz });
    body.setAngularVelocity(c.r);
    body.setActive(this.times[i] === null);
  }
  recover(i = 0) {
    if (this.times[i] !== null) return;
    const c = this.cars[i],
      city = this.city;
    const lane = (city ? [0, -2.8, 2.8, -5.1, 5.1] : [0, -1.47, 1.47, -2.23, 2.23]).find((d) =>
      this.cars.every(
        (b, j) =>
          i === j ||
          this.times[j] !== null ||
          Math.abs(separation(b.s - c.s, city, this.circuit)) > 5.3 ||
          Math.abs(b.d - d) > 2.17,
      ),
    );
    if (lane === undefined) return;
    const fresh = spawn(city, c.s, lane, clamp(c.forward, 0, 10), this.circuit);
    Object.assign(c, fresh, {
      shiftTime: 0,
      overrev: 0,
      dist: c.dist,
      rollFL: c.rollFL,
      rollFR: c.rollFR,
      rollRL: c.rollRL,
      rollRR: c.rollRR,
    });
    if (this.rigs) {
      clearPanels(c);
      this.rigs[i].reset(c);
    }
    this.sync(i);
    this.hist[i].forEach((h) => Object.assign(h, c));
    this.hits = this.hits.filter((hit) => (city ? hit.i : hit[1]) !== i);
    this.events = city ? this.hits : this.events.filter((hit) => hit.i !== i);
    if (!i) {
      this.driftTime = this.driftDistance = 0;
    }
  }
  drift() {
    const me = this.cars[0];
    const angle = Math.abs(me.sl);
    const active =
      me.forward > 7.5 &&
      me.v > 10 &&
      me.air < 0.06 &&
      me.cooldown <= 0 &&
      angle > (this.driftTime ? 0.104 : 0.155) &&
      angle < 1.24;
    if (active) {
      this.driftTime += DT;
      this.driftDistance += DT * me.v;
      if (this.driftTime > 0.24) this.longestDrift = Math.max(this.longestDrift, this.driftDistance);
    } else {
      if (this.driftTime > 0.24) {
        this.lastDrift = this.driftDistance;
        this.lastDriftAt = this.frame * DT;
      }
      this.driftTime = this.driftDistance = 0;
    }
  }
  advance(input, afterFinish = false) {
    const { world, bodies } = this.physics;
    for (let i = 0; i < 4; i++) {
      if (this.times[i] !== null || !bodies[i].isActive()) continue;
      const c = this.cars[i];
      c.cooldown = Math.max(0, c.cooldown - DT);
      if (i && this.rivals[i - 1]) {
        followRecording(this, i, this.rivals[i - 1]);
        continue;
      }
      const command = i ? computer(this, i) : driver(input);
      if (this.manual && !i) command.torque = manualDrive(c, input.shift);
      traction(
        bodies[i],
        c,
        this.grid[i],
        command,
        this.city,
        contactGrip(c, this.city, this.circuit),
        c.air > 0.02,
        this.profile === 'contact',
      );
    }
    world.step(DT, 6, 3);
    for (let i = 0; i < 4; i++) {
      if (this.times[i] !== null || !bodies[i].isActive()) continue;
      const c = this.cars[i],
        before = c.s;
      motion(bodies[i], c, this.grid[i], !i && this.manual);
      locate(c, this.city, this.circuit);
      if (this.rigs) this.rigs[i].step(c);
      if (this.city && !this.circuit) this.obstacles(i);
      if (!this.city) {
        if (!this.rigs) suspension(c, this.grid[i]);
        if (c.hit > 2) this.hits.push([(this.frame + 1) * DT, i, c.hit, true]);
      }
      c.skid =
        c.v > 6 && (!this.rigs || c.air < 0.03) ? clamp(Math.max(c.lock, (Math.abs(c.sl) - 0.072) * 4.3)) : 0;
      const crossing = (s) => (this.frame + (s - before) / (c.s - before)) * DT;
      if (this.city && !this.circuit && !i && this.lapTime === null && before < LAP && c.s >= LAP)
        this.lapTime = crossing(LAP);
      const end = this.circuit?.length ?? (this.city ? DISTANCE : FINISH);
      // В зачёте достаточно пересечения створа. Угол кузова, скорость
      // вращения и направление колёс не ограничивают финиш.
      if (!afterFinish && c.s >= end && before < end) {
        this.times[i] = crossing(end);
        bodies[i].setActive(false);
      } else if (i && !this.rivals[i - 1]) {
        c.stalled = Math.cos(c.offAngle) < 0.06 || (this.frame > 2 * HZ && c.v < 4.2) ? c.stalled + DT : 0;
        if (c.stalled > 1.3) this.recover(i);
      }
    }
    this.frame++;
    this.topSpeed = Math.max(this.topSpeed, this.cars[0].v);
    this.drift();
    while (this.hits.length && (this.city ? this.hits[0].time : this.hits[0][0]) < this.frame * DT - 2.25)
      this.hits.shift();
    if (!this.city)
      while (this.events.length && this.events[0].time < this.frame * DT - 2.25) this.events.shift();
  }
  tick(input = {}, afterFinish = false) {
    if (this.done) return;
    this.advance(input, afterFinish);
    this.cars.forEach((c, i) => Object.assign(this.hist[i][this.frame % HISTORY], c));
  }
  // Соперники доезжают для протокола независимо от съёмки после черты.
  sibling() {
    return new ManualRace(this.city, this.vehicle, this.profile, {
      manual: this.manual,
      rivals: this.rivals,
      circuit: this.circuit,
    });
  }
  fork() {
    const sim = this.sibling();
    sim.cars.forEach((c, i) => Object.assign(c, this.cars[i]));
    Object.assign(sim, { times: [...this.times], frame: this.frame, broken: new Set(this.broken) });
    for (let i = 0; i < 4; i++) sim.sync(i);
    return sim;
  }
  *classification() {
    if (!this.done) return null;
    const sim = this.fork();
    while (sim.times.includes(null) && sim.frame < this.frame + 140 * HZ) {
      sim.advance({});
      // В браузере не блокируем первые кадры на подсчёт оставшихся мест.
      if ((sim.frame - this.frame) % 48 === 0) yield;
    }
    return sim.order().map((i) => ({ i, time: sim.times[i] }));
  }
  results() {
    const steps = this.classification();
    let next;
    do next = steps.next();
    while (!next.done);
    return next.value;
  }
}
