// Cosmetic state belongs to a rendered vehicle. Never write into a replay,
// tyre model, damage model or race clock. Values here are relative, not °C.
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const toward = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);
// Exact solution for heating and cooling over the same time interval.
const disc = (heat, input, cooling, dt) => toward(heat, input / (input + cooling), input + cooling, dt);

export class RoadState {
  constructor(winter = false, single = false) {
    this.winter = winter;
    this.single = single;
    this.reset();
  }

  reset(owner = null, time = 0) {
    this.owner = owner;
    this.time = time;
    this.frontHeat = this.rearHeat = 0;
    this.dust = this.wet = this.pickup = this.wear = 0;
    this.transfer = this.lateral = this.pressed = 0;
    this.frontSide = this.rearSide = this.flank = 0;
    this.frontHit = this.rearHit = this.sideHit = 0;
    this.lift = 0;
    this.stops = owner?.stops || 0;
    this.fresh = false;
  }

  mark(hit) {
    const gp = hit.kind === 'crash';
    const end = gp
      ? hit.location
      : Math.abs(hit.localZ) < 1.03
        ? 'suspension'
        : hit.localZ < 0
          ? 'front'
          : 'rear';
    const side = gp ? Math.sign(hit.side) : clamp(hit.localX / 0.78, -1, 1);
    const force = gp ? clamp((hit.impact - 1.6) / 22) : clamp(hit.energy * 2.45);
    if (!(force > 0.055) || !Number.isFinite(side)) return;
    if (end === 'suspension') {
      if (force >= this.sideHit * 0.7) this.flank = side;
      this.sideHit = Math.max(this.sideHit, force);
    } else if (end === 'front') {
      if (force >= this.frontHit * 0.7) this.frontSide = side;
      this.frontHit = Math.max(this.frontHit, force);
    } else {
      if (force >= this.rearHit * 0.7) this.rearSide = side;
      this.rearHit = Math.max(this.rearHit, force);
    }
  }

  advance(c, time, water = 0, edge = 0, continuation = false) {
    if (!c) {
      if (this.owner) this.reset();
      return;
    }
    // The rolling finish follows a copy of the exact car that crossed
    // the line, so it must inherit its heat, snow and impact locations.
    if (continuation && this.owner) this.owner = c;
    if (this.owner !== c || time < this.time) this.reset(c, time);
    // Duplicate camera poses and pause frames must not add another layer.
    const dt = clamp(time - this.time, 0, 0.25);
    this.time = time;
    const inStop = c.service >= 0.57;
    const changed = c.stops !== undefined && c.stops !== this.stops;
    if ((inStop && !this.fresh) || changed) this.pickup = this.wear = 0;
    this.fresh = inStop;
    if (changed) {
      this.frontHit = this.frontSide = 0;
      this.stops = c.stops;
    }
    if (!dt) return;
    const speed = Math.abs(c.v || 0);
    const load = clamp(speed / (this.single ? 70 : 46));
    const moving = clamp(speed / 12);
    const slip = clamp(c.skid || 0);
    const locked = clamp(c.lock || 0);
    const brake = clamp(+c.brake || 0);
    const front = brake * (1 - locked);
    const rear = Math.max(locked, brake * (this.single ? 0.69 : 0.76));
    const stop = c.pitting?.phase === 'stop';
    const air = (c.air || 0) > 0.035;
    const onRoad = !air && !stop;
    const dirt = !c.pitting && onRoad ? clamp(edge) : 0;
    const wet = clamp(water);
    // Heat input is proportional to wheel speed and brake effort. The
    // rear handbrake can warm the rear discs on its own. Heat dissipates
    // progressively in air and much faster on wet or snowy sections.
    const energy = onRoad ? moving * (0.12 + 1.03 * load) : 0;
    const cooling = 0.145 + load * 0.27 + wet * 0.45 + (this.winter ? 0.29 : 0);
    this.frontHeat = disc(this.frontHeat, front * energy * 1.96, cooling, dt);
    this.rearHeat = disc(this.rearHeat, rear * energy * 1.9, cooling, dt);
    const transfer = clamp(front - (c.gas || c.thr || 0) * 0.49, -1, 1);
    const lateral = clamp(Number.isFinite(c.lat) ? c.lat / 32 : ((c.r || 0) * speed) / 14, -1, 1);
    this.transfer = toward(this.transfer, transfer, 12, dt);
    this.lateral = toward(this.lateral, lateral, 10, dt);
    this.pressed = toward(this.pressed, onRoad ? 0.46 + 0.54 * load * load : 0, 18, dt);
    this.lift = air || stop ? 1 : 0;
    this.wet = toward(this.wet, wet, wet > this.wet ? 4.5 : 0.48, dt);
    const km = onRoad ? (speed * dt) / 1000 : 0;
    const spray = this.winter ? 0.65 + 6.4 * slip + 17 * dirt : 0.19 + 3.2 * slip + 28 * dirt;
    this.dust = 1 - (1 - this.dust) * Math.exp(-km * spray);
    this.dust *= Math.exp(-wet * (0.045 + 0.23 * moving) * dt);
    if (!inStop && !stop) {
      this.pickup = 1 - (1 - this.pickup) * Math.exp(-km * (3 * slip + 32 * dirt));
      this.pickup *= Math.exp(-dt * moving * (0.19 + wet * 0.77));
      this.wear = Number.isFinite(c.wear)
        ? clamp(c.wear)
        : clamp(this.wear + km * (0.046 + 1.27 * slip + 0.14 * front));
    }
  }

  compression(x, front) {
    if (this.lift) return 0;
    const transfer = this.transfer * (front ? 1 : -0.75) - Math.sign(x) * this.lateral * 0.84;
    return clamp(this.pressed * (0.011 + 0.006 * transfer), 0.001, 0.019);
  }
}
