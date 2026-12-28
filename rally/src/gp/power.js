import { wings, lowGrip } from './zones.js';
import { PIT_ENTRY_END, PIT_LIMIT } from './pit.js';
import { onPitApron } from './tracks.js';
import { vehicles } from '../vehicles.js';
import { clamp, mix, ease, angle, mod, sample, compounds, wetTyre, DT } from './spec.js';

// A three-metre arclength table shared by the speed advisor, AI and server.
// Braking distances are integrated backwards from each apex, also across the line.
const guides = new WeakMap();
export function guide(track, single) {
  let profiles = guides.get(track);
  if (!profiles) guides.set(track, (profiles = []));
  if (profiles[+single]) return profiles[+single];
  const n = Math.ceil(track.length / 3),
    dx = track.length / n;
  const k = new Float64Array(n),
    grade = new Float64Array(n),
    heading = new Float64Array(n);
  const target = new Float64Array(n),
    straight = new Uint8Array(n),
    limit = single ? 99 : 83;
  for (let i = 0; i < n; i++) {
    const s = i * dx,
      centre = sample(track, s),
      front = sample(track, s + 6),
      back = sample(track, s - 6);
    k[i] = angle(front.h - back.h) / 12;
    grade[i] = centre.grade;
    heading[i] = centre.h;
    const turn = Math.abs(k[i]);
    const corner = Math.sqrt((single ? 14.5 : 10.4) / Math.max(turn - (single ? 0.0056 : 0.00094), 0.0001));
    target[i] = Math.max(
      single ? 13 : 10,
      Math.min(corner, Math.sqrt((single ? 46 : 17) / Math.max(0.0001, turn)), limit),
    );
  }
  for (let j = 2 * n - 1; j >= 0; j--) {
    const i = j % n,
      next = target[(i + 1) % n];
    const brake = single ? Math.min(39, 14.7 + 0.0047 * next * next) : 10.7 + 0.0007 * next * next;
    target[i] = Math.min(target[i], Math.sqrt(next * next + 2 * dx * brake));
    let clear = 1;
    for (let d = -3; d < 32; d += 2)
      if (Math.abs(k[(i + d + n) % n]) > 0.0019) {
        clear = 0;
        break;
      }
    straight[i] = clear;
  }
  return (profiles[+single] = {
    dx,
    k,
    grade,
    heading,
    target,
    straight,
    index: (s) => Math.min(n - 1, Math.floor(mod(s, track.length) / dx)),
  });
}
const ratios = [0, 32, 43.5, 53.8, 63.4, 73.2, 82.4, 90.3, 101.5];
const roads = [0, 21, 32, 43, 55, 67, 81];
const engines = {
  Mercedes: [411, 1.02],
  Ferrari: [409, 1.03],
  'Red Bull Ford': [408, 1.012],
  Audi: [404, 1],
  Honda: [406, 1.016],
};

export function drivetrain(c, gas, brake, requested, open, manual, shift, control, dt = DT) {
  const single = c.single,
    v = Math.abs(c.v),
    box = single ? ratios : roads;
  const idle = single ? 3600 : 960,
    red = single ? 12600 : 8300;
  const ratio = single ? 1 : vehicles[c.vehicle].speed / 285;
  c.cut = Math.max(0, c.cut - dt);
  const next =
    c.gear +
    (manual ? shift : v > box[c.gear] * ratio * 0.962 ? 1 : v < box[c.gear - 1] * ratio * 0.855 ? -1 : 0);
  if (!c.cut && next >= 1 && next < box.length && c.gear !== next && v < box[next] * ratio * 1.024) {
    c.cut = single ? 0.045 : 0.115;
    c.gear = next;
  }
  const r = v / (box[c.gear] * ratio);
  c.rpm = Math.min(
    red * 1.016,
    Math.max((idle + gas * (single ? 3100 : 2800)) * (c.gear === 1 ? 1 : 0.74), r * red),
  );
  const limiter = r >= 1.006 || c.cut > 0;
  const wake = c.draft;
  const canOpen = single && open && !control && !brake && gas >= 0.4;
  c.flap = clamp(c.flap + (canOpen ? 5.8 : -11) * dt);
  c.aero = clamp(c.aero + (canOpen && !lowGrip(c.water) ? 5.8 : -11) * dt);
  c.boost = 0;
  let drive, drag;
  if (single) {
    const [thermal, torque] = engines[c.engine] || engines.Ferrari;
    const boost = !!requested && gas > 0.35 && !brake && v > 7 && !control && c.energy > 0.02;
    const overtake = c.overtake && v > 66;
    const taper = 1 - ease(v, overtake ? 92 : 80, overtake ? 99 : 96);
    const maxBoost = boost || overtake ? 350 : v < 38 ? 300 : 195;
    const electric =
      limiter || control
        ? 0
        : Math.min((c.energy * 1000) / dt, gas * taper * maxBoost * (boost ? 1 : ease(c.energy, 0.05, 0.97)));
    const recovery = Math.min(
      350,
      (brake * 6.8 + (!gas ? 1.27 : 0)) * v + (gas > 0.94 && !boost && v > 78 && c.energy < 0.8 ? 35 : 0),
    );
    c.energy = clamp(c.energy + ((recovery * 0.91 - electric) * dt) / 1000, 0, 4);
    c.boost = boost ? electric / 350 : 0;
    const mass = 791 + c.fuel;
    const kilowatts = thermal * gas * (0.67 + 0.33 * ease(c.rpm, 4200, 9800)) + electric;
    drive =
      Math.min(17.5 * torque * gas, (970 * kilowatts) / (mass * Math.max(15, v))) * (1 - 0.29 * c.suspension);
    drag =
      (0.00108 - 0.000335 * c.aero - 0.000105 * c.flap) *
        (1 - 0.17 * wake) *
        (1 + 0.17 * c.front + 0.14 * c.rear) *
        v *
        v +
      0.26;
  } else {
    const car = vehicles[c.vehicle];
    const peak = car.speed / 3.6;
    drive = (gas * car.power * (0.62 + 0.38 * ease(c.rpm, 1200, 4700))) / (1 + 0.00022 * v * v);
    drag = (car.power / (1 + 0.00022 * peak * peak)) * (v / peak) ** 2 * (1 - 0.12 * wake) + 0.19;
  }
  if (limiter) drive = 0;
  if (brake && c.v >= 0) drive = 0;
  return (
    drive - (c.v > 0 ? 1 : c.v < 0 ? -1 : 0) * (drag + (gas < 0.01 && v > 3 ? (single ? 1.85 : 0.73) : 0))
  );
}

export function tyreGrip(c) {
  const type = compounds[c.tyre],
    x = c.water;
  const humidity =
    c.tyre === 'I' ? 1 - 0.34 * Math.abs(x - 0.42) : c.tyre === 'W' ? 0.71 + 0.29 * x : 1 - 0.73 * x;
  const heat = 1 - 0.19 * ease(Math.abs(c.temp - type.ideal), 14, 50);
  const health = 1 - 0.085 * c.wear - 0.27 * ease(c.wear, 0.73, 1) - 0.37 * ease(c.wear, 1, 1.1);
  return c.single ? type.grip * humidity * heat * health : vehicles[c.vehicle].grip;
}

export function tyres(c, stint, slip, dt = DT) {
  if (!stint) return;
  const type = compounds[c.tyre],
    speed = Math.abs(c.v),
    wet = wetTyre(c.tyre);
  const load = Math.min(1.7, Math.abs(c.lat) / 34 + Math.abs(c.acc) / 44);
  const dryPenalty = wet ? (c.tyre === 'W' ? 1 - c.water : Math.max(0, 1 - 3 * c.water)) : 0;
  const heat =
    speed > 2 ? (wet ? 68 : 95) + load * 20 + slip * 46 + dryPenalty * 51 - c.water * (wet ? 14 : 48) : 35;
  c.temp = clamp(mix(c.temp, heat, dt * type.theta * (speed > 2 ? 0.093 : 0.055)), 20, 178);
  c.wear = clamp(
    c.wear +
      ((speed * dt) / (stint * type.life)) *
        (0.77 +
          0.29 * load +
          slip * 1.12 +
          dryPenalty * 1.87 +
          0.82 * ease(c.temp, type.ideal + 13, type.ideal + 47)),
    0,
    1.1,
  );
}

// Continuous steering command from a bicycle model. Lateral and longitudinal
// forces share the contact patches. The circuit tangent only changes the frame
// of reference, never the steering angle or the absolute direction of travel.
export function drive(race, c, input) {
  const g = c.guide,
    i = g.index(c.s),
    speed = Math.abs(c.v),
    v2 = speed ** 2,
    single = c.single;
  const grip = tyreGrip(c),
    broken = 1 - 0.28 * c.front - 0.23 * c.rear - 0.27 * c.suspension;
  const aero = single ? (1 - 0.17 * c.aero - 0.06 * c.flap) * (1 - 0.13 * c.draft) : 1;
  const verge = onPitApron(race.track, c.s, c.d) ? 0 : Math.max(0, Math.abs(c.d) - race.track.width * 0.5);
  const surface = 1 - 0.47 * ease(verge, 0.45, 2.1);
  const maxLat =
    (single ? Math.min(54, 16.7 + 0.0078 * v2 * aero) : 12.9 + 0.00094 * v2) * grip * broken * surface;
  const steer = clamp(input.steer || 0, -1, 1);
  c.steer = mix(c.steer, steer, DT * (steer === 0 ? 13 : 8.7));
  const drift = !single && input.hand;
  const neutral = race.sc && !c.pitting;
  let target = race.recommend(c, i);
  const until = race.track.length - mod(c.s, race.track.length);
  if (c.request && c.s > 0 && c.lap < race.config.laps && until >= race.track.pitIn)
    target = Math.min(target, Math.sqrt(PIT_LIMIT ** 2 + Math.max(0, until + PIT_ENTRY_END) * 29));
  if (!race.config.pro && c.blocker && c.clearance < 85 && Math.abs(c.blocker.d - c.d) < 2.06) {
    const free = Math.max(0, c.clearance - 5.8);
    target = Math.min(
      target,
      Math.sqrt(c.blocker.v ** 2 + free * (single ? 39 : 19)),
      c.blocker.v + 0.98 * free + 1,
    );
  }
  const assisted = race.config.pro ? 0 : clamp((c.v - target + 1.1) * 0.27);
  let gas = clamp(input.gas || 0),
    brake = clamp(Math.max(+!!(input.brake || input.holdBrake), assisted));
  if (neutral) brake = Math.max(brake, clamp((c.v - race.paceLimit(c)) * 0.45));
  gas *= 1 - brake;
  c.gas = gas;
  c.brake = brake;
  const acceleration = drivetrain(
    c,
    gas,
    brake,
    input.hand,
    wings(race, c, input.drs),
    race.config.manual,
    input.shift || 0,
    neutral,
  );
  const reverse = input.brake && !input.holdBrake && c.v < 0.35 && !input.gas && !neutral;
  const maxBrake = (single ? Math.min(55, 18 + 0.0074 * v2) : 12.2 + 0.0009 * v2) * grip * surface;
  // Browser and Node trig functions can differ by one last bit. Keep
  // angular coefficients in float32 and accumulate distance in float64.
  const yawK = Math.fround(Math.tan(c.steer * (single ? 0.38 : 0.47))) / (single ? 3.4 : 2.7);
  const request = Math.min(Math.abs(yawK * v2), Math.abs(c.steer) * maxLat * 1.12);
  const locked = input.brake && race.config.pro && speed > 18 && request > maxLat * 0.76;
  const traction = clamp(Math.sqrt(Math.max(0.07, 1 - ((request / maxLat) * 0.72) ** 2)));
  const decel = maxBrake * brake * traction * (locked ? 0.79 : 1);
  const loss = (drift ? 5.8 : 0) + verge * (speed * 0.032 + 0.56);
  let a = acceleration - decel - 9.81 * g.grade[i] - loss;
  if (reverse) a = -4 + speed * 0.32;
  else if (c.v < 0) a = gas * 8 + 3 + brake * 9;
  else if (c.v === 0 && !gas) a = 0;
  if (a > 0 && c.v >= 0) a = Math.min(a, traction * maxLat * (single ? 0.87 : 0.95));
  c.acc = a;
  c.v = reverse
    ? Math.max(-8, c.v + DT * a)
    : c.v < 0
      ? Math.min(0, c.v + DT * a)
      : clamp(c.v + DT * a, 0, 105);
  const left = Math.sqrt(Math.max(0.24, 1 - (brake * 0.77) ** 2));
  const force = Math.min(maxLat * left, request) * Math.sign(c.steer) * (locked ? 0.72 : 1);
  c.lat = mix(c.lat, force, (single ? 13 : 9) * DT);
  const rotation = (c.lat / Math.max(5, speed)) * Math.sign(c.v) * (1 + (drift ? 0.43 : 0));
  const slip = clamp(
    Math.abs(c.steer) * 0.6 * gas +
      Math.max(0, request / maxLat - 0.84) * 1.6 +
      (drift ? 0.62 : 0) +
      (locked ? 0.46 : 0) +
      0.21 * ease(verge, 0, 1.4),
  );
  c.skid = slip * ease(speed, 2, 16);
  const over = drift ? 0.4 : c.rear * 0.11 + (1 - grip) * 0.16;
  c.slip = mix(c.slip, clamp(c.lat / maxLat, -1, 1) * (0.034 + over), DT * (drift ? 5 : 10));
  c.steerAngle = clamp(Math.atan((3.4 * force) / Math.max(9, v2)) + 0.033 * c.steer, -0.43, 0.43);
  c.kick *= 0.93;
  const old = c.s;
  const effectiveYaw = c.yaw - c.slip;
  c.s += (DT * c.v * Math.fround(Math.cos(effectiveYaw))) / clamp(1 - c.d * g.k[i], 0.67, 1.35);
  c.d += DT * (c.v * Math.fround(Math.sin(effectiveYaw)) + c.kick);
  const h = sample(race.track, c.s).h;
  c.yaw = angle(c.yaw + rotation * DT - angle(h - c.h));
  c.h = h;
  c.distance += c.v * DT;
  if (c.single) c.fuel = Math.max(0, c.fuel - Math.max(0, c.s - old) * 0.00029 * gas);
  tyres(c, race.stint, c.skid);
}
