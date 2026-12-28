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
    // У парного контакта берём точку с наибольшим нормальным импульсом.
    const points = contact.getWorldManifold(null)?.points;
    const hit = points?.[impulse.normalImpulses[1] > impulse.normalImpulses[0] ? 1 : 0];
    if (i >= 0) impact(i, j, force / a.getMass(), hit && a.getLocalPoint(hit));
    if (j >= 0) impact(j, i, force / b.getMass(), hit && b.getLocalPoint(hit));
  });
  return { world, bodies };
}

// Exercise both polygon and guard-rail contacts once during scene setup.
// This isolated world has no race listeners, history, audio or network state.
let primed = false;
export function warmContacts() {
  if (primed) return;
  const cars = [0, 1, 2].map((i) => ({ x: i * 0.06, z: -i * 4.48, h: 0 }));
  const { world, bodies } = dynamics([[Vec2(-5, -11.16), Vec2(5, -11.16)]], false, cars, [1, 1, 1], () => {});
  for (let i = 0; i < bodies.length; i++) bodies[i].setLinearVelocity(Vec2(0, -31 + i * 11));
  for (let step = 0; step < 3; step++) world.step(DT, 6, 3);
  primed = true;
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
  const power = spin * c.slide * c.thr * clamp(lon, 0, 45) * (c.planted === undefined ? 0.13 : 0.245);
  c.rollRL += ((lon + rot * rear) * spin + power) * DT;
  c.rollRR += ((lon - rot * rear) * spin + power) * DT;
  c.dist += lon * DT;
}

const gears = [13, 23, 34, 46, 59, 71, 86];
// Скорости на границе рабочих оборотов. На ручной коробке переключение
// размыкает сцепление, а понижение с перекрутом блокируется до торможения.
export function manualDrive(car, shift) {
  car.shiftTime = Math.max(0, (car.shiftTime || 0) - DT);
  car.overrev = Math.max(0, (car.overrev || 0) - DT);
  const next = car.g + shift;
  if (
    (shift === 1 || shift === -1) &&
    !car.shiftTime &&
    next >= 0 &&
    next < gears.length &&
    car.forward >= -0.55 &&
    car.reverse < 0.35
  ) {
    if (shift < 0 && car.forward > gears[next] * 1.035) car.overrev = 0.48;
    else {
      car.g = next;
      car.shiftTime = 0.15;
      car.overrev = 0;
    }
  }
  if (car.forward < 0) return 1;
  const speed = car.forward;
  const rev = speed / gears[car.g];
  // Мягкая отсечка на пределе ступени и потеря тяги при слишком раннем
  // повышении. Передачи подбирает только игрок.
  const clutch = 1 - sm(car.shiftTime, 0, 0.127);
  const low = car.g ? 0.16 + 0.84 * sm(rev, 0.03, 0.55) : 1;
  return clutch * low * (1 - sm(rev, 1, 1.05));
}

const approach = (value, target, speed) => value + clamp(target - value, -speed * DT, speed * DT);

// Никаких точек маршрута или углов дороги в этом расчёте нет.
// Передняя и задняя оси передают силы в разных точках кузова.
export function traction(body, c, id, command, city, grip, airborne, contact = true) {
  const live = c.planted !== undefined;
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
  // На контррулении передним колёсам нужен запас, чтобы вернуться
  // в направление скорости. При отпущенном руле добавочный угол равен нулю.
  const catchAngle =
    live && c.steer * c.sl > 0 ? sm(Math.abs(c.sl), 0.09, 0.29) * Math.min(0.46, Math.abs(c.sl) * 0.73) : 0;
  const limit = steerLimit(speed, city) + catchAngle;
  c.st = approach(c.st, c.steer * limit, opposite ? 3.7 : 2.86);
  // Space is always the service brake, even when rolling backwards.
  // S and the down arrow keep their brake-to-reverse behaviour.
  const brake = command.holdBrake ? 1 : command.brk;
  const gas = command.holdBrake ? 0 : command.thr;
  if (command.holdBrake) c.reverse = 0;
  else if (brake && speed < 0.6 && !gas && !hand) c.reverse += DT;
  else if (!brake || gas || hand || v > 1) c.reverse = 0;
  const backwards = !command.holdBrake && (c.reverse > 0.35 || v < -0.65);
  const foot = backwards ? gas : brake;
  const drive = backwards ? -brake : gas * (brake ? 0 : 1);
  const maxV = city ? spec.speed / 3.6 : 59.5;
  const power = (city ? spec.power : 10.8) * (command.torque ?? 1);
  const spinAngle = Math.abs(c.sl);
  const slideSpeed = sm(v, 6, 14);
  // Ручник блокирует только заднюю ось. Газ может продлить уже начатый занос.
  c.lock = approach(c.lock, hand ? 1 : 0, hand ? 12 : 5.7);
  const opening = live ? clamp(-c.steer * Math.sign(c.sl)) : 0;
  const throttleSlide = live
    ? gas *
      sm(spinAngle, 0.103, 0.293) *
      (0.57 + 0.26 * c.slide + 0.26 * opening) *
      (1 - 0.67 * sm(spinAngle, 0.48, 0.84))
    : gas * sm(spinAngle, 0.14, 0.36) * 0.65;
  const kicking = hand ? sm(Math.abs(c.steer) + spinAngle * 3, 0.04, 0.48) : 0;
  const slide = slideSpeed * Math.max(kicking, live ? Math.min(0.98, throttleSlide) : throttleSlide);
  c.slide = approach(c.slide, slide, slide > c.slide ? 6.6 : live ? (gas ? 1.38 : 2.86) : 2.05);
  c.brake = foot || hand ? 1 : 0;
  c.thr = Math.abs(drive);
  c.hit = 0;
  if (contact) c.rub = Math.max(0, c.rub - DT);
  if (airborne) {
    body.setAngularDamping(1.05);
    if (live) c.accel = c.lateral = 0;
    return;
  }
  const top = backwards ? 10 : maxV;
  const engine =
    drive * (backwards ? 6.9 : power) * (1 - 0.32 * clamp(speed / maxV)) * clamp((top - speed) * 0.65);
  // В глубоком снегу колесо тратит энергию на уплотнение колеи.
  const loose = contact && !city ? sm(Math.abs(c.d), 2.85, 4.15) * 0.0068 * speed * speed : 0;
  const resistance =
    loose + 0.46 + speed * speed * 0.00083 + (city ? 0 : Math.max(0, 1 - grip) * speed * 0.54);
  const stopping = foot * (city ? 18.8 : 12.3) + c.lock * (city ? 7.2 : 5.5);
  if (contact) {
    // Импульс от ограждения поддерживает трение даже при вывернутых
    // от него колёсах. Освобождаем тягу по мере выхода из контакта.
    // На малой скорости оставляем возможность отъехать без заднего хода.
    const away = command.st * c.d < 0;
    const pressure = away ? sm(speed, 5, 27) * sm(c.rub, 0.02, 0.16) : 1;
    const friction = c.rub > 0 && drive >= 0 ? pressure : 0;
    c.scrape = approach(c.scrape, friction, friction > c.scrape ? 6.5 : 14);
  } else {
    // Совместимость с незавершёнными заездами старых клиентов.
    c.rub = Math.max(0, c.rub - DT);
    const rubbing = c.rub > 0 && drive >= 0 && command.st * c.d >= 0;
    c.scrape = approach(c.scrape, rubbing ? 1 : 0, rubbing ? 3.9 : 14);
  }
  const drag = c.scrape * (city ? 27 : 23);
  let thrust =
    engine * (1 - 0.69 * c.lock) * (1 - 0.97 * c.scrape) -
    vSign * Math.min(speed / DT, stopping + resistance + drag);
  if (live) thrust *= 0.18 + 0.82 * c.planted;
  const available = grip * (city ? 30.9 * spec.grip : 16.5);
  const loadFront = live ? rear / base : clamp(rear / base - thrust * 0.0019, 0.4, 0.63);
  const vf = Math.max(speed, 4.9);
  const slipF = Math.atan2(c.u + c.r * front, vf) - c.st * clamp(v / 3.1, -1, 1);
  const slipR = Math.atan2(c.u - c.r * rear, vf);
  // От продольного усилия остаётся только часть запаса для поворота.
  // У задних шин этот запас уменьшают газ под нагрузкой и блокировка оси.
  const used = live ? clamp(Math.abs(thrust) / Math.max(available, 6), 0, 0.95) : 0;
  const frontCapacity = live
    ? (0.37 + 0.63 * c.gripFront) * Math.sqrt(1 - used * used * (foot ? 0.64 : 0.055))
    : 1;
  const rearCapacity = live
    ? (0.37 + 0.63 * c.gripRear) * Math.sqrt(1 - used * used * (foot ? 0.44 : 0.37))
    : 1;
  const rearGrip = live
    ? clamp(1.085 - 0.53 * c.slide - 0.265 * c.lock + 0.11 * sm(spinAngle, 0.49, 0.9), 0.29, 1.12)
    : 1.066 - 0.54 * c.slide - 0.21 * c.lock;
  const fy = -available * loadFront * frontCapacity * Math.tanh(slipF * 9.7);
  const ry = -available * (1 - loadFront) * rearGrip * rearCapacity * Math.tanh((slipR * 12.7) / rearGrip);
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
  const align = (city ? 12.4 : 8.6) * (1 - (live ? 0.52 : 0.42) * c.slide) * recovery;
  body.applyTorque(body.getInertia() * clamp(c.sl, -0.92, 0.92) * align * sm(v, 2, 9));
  body.setAngularDamping(1.74 + 1.52 * recovery + 2.7 * (1 - sm(speed, 1, 7)));
  c.accel = thrust;
  c.lateral = frontForce + ry;
}

const fine = (value) => Math.round(value * 1e8) / 1e8;
export function motion(body, c, id, manual = false) {
  // Шаг сетки положения — микрометр. У скорости и угла сохраняем ещё
  // два знака, чтобы прямолинейное движение не накапливало боковой увод.
  // Иначе на снежной колее даже разница sin в последнем знаке меняла время повтора.
  const current = c.planted !== undefined;
  if (current) {
    const p = body.getPosition(),
      v = body.getLinearVelocity();
    body.setTransform(Vec2(Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6), fine(body.getAngle()));
    body.setLinearVelocity(Vec2(fine(v.x), fine(v.y)));
    body.setAngularVelocity(fine(body.getAngularVelocity()));
  }
  const pos = body.getPosition(),
    u = body.getLinearVelocity();
  c.x = pos.x;
  c.z = pos.y;
  let heading = body.getAngle();
  // Planck нормализует направление до ±π. Сохраняем непрерывный угол для камеры и призрака.
  if (current) heading += Math.PI * 2 * Math.round((c.h - heading) / (Math.PI * 2));
  c.h = heading;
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
  if (!manual) {
    while (c.g < gears.length - 1 && c.v > gears[c.g]) c.g++;
    while (c.g > 0 && c.v < gears[c.g - 1] * 0.83) c.g--;
  } else if (c.reverse > 0.35 || c.forward < -0.65) c.g = 0;
  const rpm =
    c.planted === undefined
      ? clamp(c.v / gears[c.g] + c.thr * (0.07 + 0.15 * c.slide), 0.16, 1.05)
      : clamp(
          0.16 +
            (0.83 * Math.abs(c.forward)) / gears[c.g] +
            c.thr * (0.035 + 0.15 * c.slide + 0.12 * (1 - c.planted)),
          0.16,
          1.03,
        );
  c.rpm += (rpm - c.rpm) * DT * 16;
}
