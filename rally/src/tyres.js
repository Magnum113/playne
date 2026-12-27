// Planck считает движение и контакты в плоскости XZ. Курс h измеряется
// от -Z вправо. Подвеска и высота обрабатываются после шага в manual.js.
import { Vec2, World, Polygon, Chain } from 'planck';
import { clamp, sm } from './course.js';
import { DT } from './race.js';
import { vehicles } from './vehicles.js';

// Расстояния от центра машины до осей и половина колеи, в метрах.
// Значения согласованы с центрами отдельных колёс в GLB.
export const axles = [
  [1.27, 1.23, 0.805, 0.805],
  [1.154, 1.495, 0.83, 0.817],
  [1.498, 1.273, 0.74, 0.747],
  [1.381, 1.261, 0.834, 0.84],
  [1.16, 1.419, 0.835, 0.835],
  [1.221, 1.347, 0.711, 0.727],
  [1.246, 1.454, 0.835, 0.833],
  [1.226, 1.399, 0.769, 0.763],
  [1.29, 1.251, 0.784, 0.821],
  [1.37, 1.278, 0.706, 0.706],
  [1.455, 2.042, 0.818, 0.818],
];
const masses = [1120, 1380, 1490, 1550, 1460, 1480, 1350, 1310, 1510, 1530, 825];
const length = [4.04, 4.53, 4.58, 4.55, 4.34, 4.52, 4.67, 4.6, 4.46, 4.58, 5.38];

export function dynamics(boundaries, loop, cars, models, impact) {
  const world = new World({ gravity: Vec2(0, 0), allowSleep: false });
  const guard = world.createBody({ userData: -1 });
  for (const strip of boundaries)
    guard.createFixture(new Chain(strip, loop), { friction: 0.54, restitution: 0.14 });
  const bodies = cars.map((c, i) => {
    const id = models[i],
      mass = masses[id],
      l = length[id] * 0.49,
      w = id === 0 ? 0.85 : id === 10 ? 0.97 : 0.924;
    const body = world.createDynamicBody({ position: Vec2(c.x, c.z), angle: c.h, userData: i });
    const chamfer = id === 10 ? 0.6 : 0.24;
    body.createFixture(
      new Polygon(
        [
          [-w + chamfer, -l],
          [w - chamfer, -l],
          [w, -l + 0.46],
          [w, l - 0.39],
          [w - 0.2, l],
          [-w + 0.2, l],
          [-w, l - 0.39],
          [-w, -l + 0.46],
        ].map(([x, y]) => Vec2(x, y)),
      ),
      {
        density: mass / (l * w * 4),
        friction: 0.33,
        restitution: 0.14,
      },
    );
    body.setMassData({ mass, center: Vec2(0, 0), I: mass * (id === 10 ? 1.99 : 1.55) });
    return body;
  });
  world.on('post-solve', (contact, impulse) => {
    const a = contact.getFixtureA().getBody(),
      b = contact.getFixtureB().getBody();
    const i = a.getUserData(),
      j = b.getUserData();
    const force = impulse.normalImpulses[0] + (impulse.normalImpulses[1] || 0);
    if (force > 1 && (i < 0 || j < 0)) cars[Math.max(i, j)].rub = 0.22;
    if (force < 1250) return;
    if (i >= 0) impact(i, j, force / a.getMass());
    if (j >= 0) impact(j, i, force / b.getMass());
  });
  return { world, bodies };
}

export function steerLimit(v, city) {
  return 0.078 + Math.atan(2.59 / (5.4 + (v * v) / (city ? 33 : 18)));
}

// При повороте внутреннее колесо катится по меньшему радиусу.
export function steering(angle, side, track, base) {
  const tangent = Math.tan(angle);
  return Math.atan(tangent / (1 - (side * tangent * track) / base));
}

export function wheelTravel(c, id) {
  const [f, b, front, rear] = axles[id];
  const lon = c.forward,
    rot = c.r;
  const fy = c.u + rot * f;
  const l = steering(c.st, -1, front, f + b),
    r = steering(c.st, 1, front, f + b);
  c.rollFL += ((lon + rot * front) * Math.cos(l) + fy * Math.sin(l)) * DT;
  c.rollFR += ((lon - rot * front) * Math.cos(r) + fy * Math.sin(r)) * DT;
  const spin = 1 - c.lock;
  const power = spin * c.slide * c.thr * clamp(lon, 0, 45) * 0.13;
  c.rollRL += ((lon + rot * rear) * spin + power) * DT;
  c.rollRR += ((lon - rot * rear) * spin + power) * DT;
  c.dist += lon * DT;
}

const gears = [13, 23, 34, 46, 59, 71, 86];
const approach = (value, target, speed) => value + clamp(target - value, -speed * DT, speed * DT);

// Никаких точек маршрута или углов дороги в этом расчёте нет.
// Передняя и задняя оси передают силы в разных точках кузова.
export function traction(body, c, id, command, city, grip, airborne) {
  const spec = vehicles[id],
    mass = body.getMass();
  const [front, rear] = axles[id],
    base = front + rear;
  const sin = Math.sin(c.h),
    cos = Math.cos(c.h);
  const v = c.forward,
    speed = Math.abs(v),
    vSign = Math.sign(v);
  const target = command.st;
  const hand = command.hand;
  const opposite = target * c.steer < 0;
  c.steer = approach(c.steer, target, !target ? 7.2 : opposite ? 11.2 : 4.7);
  const limit = steerLimit(speed, city);
  c.st = approach(c.st, c.steer * limit, opposite ? 3.7 : 2.86);
  const brake = command.brk;
  const gas = command.thr;
  if (brake && speed < 0.6 && !gas && !hand) c.reverse += DT;
  else if (!brake || gas || hand || v > 1) c.reverse = 0;
  const backwards = c.reverse > 0.35 || v < -0.65;
  const foot = backwards ? gas : brake;
  const drive = backwards ? -brake : gas * (brake ? 0 : 1);
  const maxV = city ? spec.speed / 3.6 : 59.5;
  const power = city ? spec.power : 10.8;
  const spinAngle = Math.abs(c.sl);
  const slideSpeed = sm(v, 6, 14);
  // Ручник блокирует только заднюю ось. Газ может продлить уже начатый занос.
  c.lock = approach(c.lock, hand ? 1 : 0, hand ? 12 : 5.7);
  const throttleSlide = gas * sm(spinAngle, 0.14, 0.36) * 0.65;
  const kicking = hand ? sm(Math.abs(c.steer) + spinAngle * 3, 0.04, 0.48) : 0;
  const slide = slideSpeed * Math.max(kicking, throttleSlide);
  c.slide = approach(c.slide, slide, slide > c.slide ? 6.6 : 2.05);
  c.brake = foot || hand ? 1 : 0;
  c.thr = Math.abs(drive);
  c.hit = 0;
  if (airborne) {
    body.setAngularDamping(1.05);
    return;
  }
  const top = backwards ? 10 : maxV;
  const engine =
    drive * (backwards ? 6.9 : power) * (1 - 0.32 * clamp(speed / maxV)) * clamp((top - speed) * 0.65);
  const resistance = 0.46 + speed * speed * 0.00083 + (city ? 0 : Math.max(0, 1 - grip) * speed * 0.54);
  const stopping = foot * (city ? 18.8 : 12.3) + c.lock * (city ? 7.2 : 5.5);
  // При длительном трении бортом о стену уходит скорость. Манёвр
  // от стены или задний ход сразу возвращают тягу на ведущих колёсах.
  c.rub = Math.max(0, c.rub - DT);
  const rubbing = c.rub > 0 && drive >= 0 && command.st * c.d >= 0;
  c.scrape = approach(c.scrape, rubbing ? 1 : 0, rubbing ? 3.9 : 14);
  const drag = c.scrape * (city ? 27 : 23);
  const thrust =
    engine * (1 - 0.69 * c.lock) * (1 - 0.97 * c.scrape) -
    vSign * Math.min(speed / DT, stopping + resistance + drag);
  const available = grip * (city ? 30.9 * spec.grip : 16.5);
  const loadFront = clamp(rear / base - thrust * 0.0019, 0.4, 0.63);
  const vf = Math.max(speed, 4.9);
  const slipF = Math.atan2(c.u + c.r * front, vf) - c.st * clamp(v / 3.1, -1, 1);
  const slipR = Math.atan2(c.u - c.r * rear, vf);
  const rearGrip = 1.066 - 0.54 * c.slide - 0.21 * c.lock;
  const fy = -available * loadFront * Math.tanh(slipF * 9.7);
  const ry = -available * (1 - loadFront) * rearGrip * Math.tanh((slipR * 12.7) / rearGrip);
  const tx = thrust - fy * Math.sin(c.st);
  const frontForce = fy * Math.cos(c.st);
  const center = body.getWorldCenter();
  body.applyForceToCenter(Vec2(sin * tx * mass, -cos * tx * mass));
  body.applyForce(
    Vec2(cos * frontForce * mass, sin * frontForce * mass),
    Vec2(center.x + sin * front, center.y - cos * front),
  );
  body.applyForce(Vec2(cos * ry * mass, sin * ry * mass), Vec2(center.x - sin * rear, center.y + cos * rear));
  // Возвращающий момент шин зависит только от скольжения и угловой скорости.
  const recovery = sm(spinAngle, 0.09, 0.57);
  const align = (city ? 12.4 : 8.6) * (1 - 0.42 * c.slide) * recovery;
  body.applyTorque(body.getInertia() * clamp(c.sl, -0.92, 0.92) * align * sm(v, 2, 9));
  body.setAngularDamping(1.74 + 1.52 * recovery + 2.7 * (1 - sm(speed, 1, 7)));
  c.accel = thrust;
  c.lateral = frontForce + ry;
}

export function motion(body, c, id) {
  const pos = body.getPosition(),
    u = body.getLinearVelocity();
  c.x = pos.x;
  c.z = pos.y;
  c.h = body.getAngle();
  const sin = Math.sin(c.h),
    cos = Math.cos(c.h);
  c.vx = u.x;
  c.vz = u.y;
  c.r = body.getAngularVelocity();
  c.forward = sin * u.x - cos * u.y;
  c.u = cos * u.x + sin * u.y;
  c.v = Math.hypot(u.x, u.y);
  c.sl = Math.atan2(c.u, Math.max(3, Math.abs(c.forward)));
  wheelTravel(c, id);
  while (c.g < gears.length - 1 && c.v > gears[c.g]) c.g++;
  while (c.g > 0 && c.v < gears[c.g - 1] * 0.83) c.g--;
  const rpm = clamp(c.v / gears[c.g] + c.thr * (0.07 + 0.15 * c.slide), 0.16, 1.05);
  c.rpm += (rpm - c.rpm) * DT * 16;
}
