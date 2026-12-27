// Planck ведёт кузов в XZ, cannon-es отвечает за три оставшиеся степени
// свободы. Применяем усилия пружин только один раз. Вращение вокруг оси Y
// и положение вдоль маршрута никогда не вычисляются по высоте полотна.
import { Body, Box, Vec3, RaycastVehicle } from 'cannon-es';
import { clamp, sm, roadX, roadY, surf } from './course.js';
import { DT } from './race.js';
import { axles } from './tyres.js';
import { road } from './circuit.js';

const gravity = 9.81;
const travel = ['travelFL', 'travelFR', 'travelRL', 'travelRR'];
const contact = ['touchFL', 'touchFR', 'touchRL', 'touchRR'];
const loads = ['normalFL', 'normalFR', 'normalRL', 'normalRR'];
const under = ['floorFL', 'floorFR', 'floorRL', 'floorRR'];
// Собственные частоты подвески (рад/с), высота центра крена и
// сопротивление стабилизатора. Болид заметно жёстче дорожных машин.
const tuning = [
  [13, 0.32, 0.11],
  [16, 0.24, 0.2],
  [14.5, 0.28, 0.15],
  [15.2, 0.25, 0.18],
  [16.4, 0.225, 0.21],
  [15.5, 0.26, 0.18],
  [17.1, 0.21, 0.23],
  [17.5, 0.21, 0.24],
  [14.2, 0.26, 0.16],
  [14.7, 0.29, 0.145],
  [20.7, 0.145, 0.32],
];

export function suspensionRig(id, mass, city, contactModel = true, circuit) {
  const [front, back, ft, bt] = axles[id];
  const base = front + back;
  const [roadRate, height, stabilizer] = tuning[id];
  const omega = city ? roadRate : 10.45 + 0.22 * (roadRate - 13);
  const rest = gravity / (omega * omega);
  const bump = city ? (id === 10 ? 0.074 : 0.123) : 0.208;
  const droop = city ? (id === 10 ? 0.085 : 0.143) : 0.232;
  const chassisBody = new Body({ mass, shape: new Box(new Vec3(0.928, 0.425, base * 0.787)) });
  chassisBody.linearFactor.set(0, 1, 0);
  chassisBody.angularFactor.set(1, 0, 1);
  const unit = new RaycastVehicle({ chassisBody, indexUpAxis: 1, indexForwardAxis: 2, indexRightAxis: 0 });
  for (let n = 0; n < 4; n++) {
    const isFront = n < 2;
    const weight = (0.5 * (isFront ? back : front)) / base;
    const point = new Vec3((n % 2 ? 1 : -1) * (isFront ? ft : bt), 0, isFront ? -front : back);
    unit.addWheel({
      chassisConnectionPointLocal: point,
      directionLocal: new Vec3(0, -1, 0),
      axleLocal: new Vec3(1, 0, 0),
      suspensionRestLength: rest + bump,
      maxSuspensionTravel: droop,
      suspensionStiffness: omega * omega * weight,
      dampingCompression: 2 * omega * weight * (city ? 0.58 : 0.51),
      dampingRelaxation: 2 * omega * weight * (city ? 0.73 : 0.68),
      maxSuspensionForce: mass * gravity * weight * 5.2,
    });
  }
  const wheels = unit.wheelInfos;
  const push = new Vec3();
  const terrain = new Float64Array(4);
  const support = new Float64Array(4);
  const compression = new Float64Array(4);

  function scan(c) {
    const sn = Math.sin(c.h),
      cs = Math.cos(c.h);
    const along = Math.cos(c.offAngle),
      across = Math.sin(c.offAngle);
    let centre = 0;
    for (let n = 0; n < 4; n++) {
      const point = wheels[n].chassisConnectionPointLocal;
      const x = point.x,
        z = point.z;
      let y;
      if (city) {
        // Тот же поперечный профиль поребрика, что в blender/harbor.py.
        const s = c.s - z * along - x * across;
        const d = Math.abs(c.d + x * along - z * across);
        const edge =
          d <= 7.83
            ? 0.006 * sm(d, 7.07, 7.13) + 0.07 * clamp((d - 7.13) / 0.7)
            : 0.076 - 0.068 * clamp((d - 7.83) / 0.46) - 0.008 * sm(d, 8.29, 8.35);
        y = circuit
          ? circuit.road(s).y + 0.026 * sm(d, circuit.half - 0.15, circuit.half + 0.26) * (1 - sm(d, circuit.half + 0.65, circuit.half + 1.15))
          : road(s).y + edge;
      } else {
        const s = -c.z - z * cs - x * sn;
        y = surf(c.x + x * cs - z * sn - roadX(s), s);
      }
      y = Math.round(y * 1e6) / 1e6;
      terrain[n] = y;
      centre += y * (n < 2 ? back : front);
    }
    return centre / (base * 2);
  }

  function pose(c) {
    for (let n = 0; n < 4; n++) {
      const p = wheels[n].chassisConnectionPointLocal;
      const deflection = terrain[n] - c.y + p.z * c.p - p.x * c.q;
      c[travel[n]] = clamp(deflection, -droop, bump);
      c[under[n]] = terrain[n];
    }
  }

  function reset(c) {
    c.gy = c.y = scan(c);
    c.p = clamp((terrain[0] + terrain[1] - terrain[2] - terrain[3]) / (2 * base), -0.22, 0.22);
    c.q = clamp(((terrain[1] - terrain[0]) / ft + (terrain[3] - terrain[2]) / bt) * 0.25, -0.145, 0.145);
    c.pitch = 0;
    c.planted = 1;
    c.gripFront = c.gripRear = c.weightFront = c.weightRear = 1;
    c.bump = 0;
    for (let n = 0; n < 4; n++) c[loads[n]] = c[contact[n]] = 1;
    pose(c);
  }

  function step(c) {
    const body = chassisBody;
    const before = c.gy,
      ground = scan(c);
    const floorV = clamp((ground - before) / DT, -11, 11);
    // В сугробе короткие бугры сминаются. Отделяем подъём дороги от
    // скачков высоты отдельных колёс, не меняя траекторию уже начатого прыжка.
    const bank = contactModel && !city && Math.abs(c.d) > 2.35;
    const gradeV = bank ? (-c.vz * (roadY(c.s + 1.5) - roadY(c.s - 1.5))) / 3 : 0;
    c.gy = ground;
    // Вертикальные лучи пересекают аналитическую поверхность. Меш города и
    // текстуры снега не требуются серверу, расчёт тот же при любой частоте кадров.
    let clearance = -Infinity;
    for (let n = 0; n < 4; n++) {
      const w = wheels[n],
        p = w.chassisConnectionPointLocal;
      const d = terrain[n] - c.y + p.z * c.p - p.x * c.q;
      const roadVelocity = clamp((terrain[n] - c[under[n]]) / DT, -8.5, 8.5);
      const closing = clamp(c.vy - p.z * c.pv + p.x * c.qv - roadVelocity, -7.2, 7.2);
      w.isInContact = d >= -droop;
      w.clippedInvContactDotSuspension = 1;
      w.suspensionRelativeVelocity = closing;
      w.suspensionLength = w.suspensionRestLength - clamp(rest + d, -droop, bump + rest);
      compression[n] = d;
      clearance = Math.max(clearance, d);
    }
    unit.updateSuspension(DT);
    // Подрессоренную часть считаем в мгновенной системе кузова. Planck
    // поставляет продольное и поперечное ускорения в плоскости пятна контакта.
    body.position.set(0, c.y, 0);
    body.velocity.set(0, c.vy, 0);
    body.quaternion.set(0, 0, 0, 1);
    body.updateInertiaWorld(true);
    body.angularVelocity.set(c.pv, 0, c.qv);
    body.force.set(0, -mass * gravity, 0);
    body.torque.set(
      mass * (clamp(c.accel, -23, 16) * height - c.pv * 0.44),
      0,
      mass * (clamp(c.lateral, -34, 34) * height - c.qv * 0.22),
    );
    let total = 0;
    for (let n = 0; n < 4; n++) {
      const w = wheels[n],
        d = compression[n];
      const bar =
        mass *
        (city ? stabilizer : 0.093) *
        omega *
        omega *
        0.25 *
        clamp(d - compression[n ^ 1], -0.155, 0.155);
      const stop = mass * sm(d, bump * 0.78, bump * 1.21) * (city ? 6 : 9);
      const f = w.isInContact ? clamp(w.suspensionForce + bar + stop, 0, w.maxSuspensionForce) : 0;
      body.applyForce(push.set(0, f, 0), w.chassisConnectionPointLocal);
      total += f;
      // Следы и выброс снега прекращаются сразу после отрыва колеса.
      c[contact[n]] = Number(f > mass * 0.08);
      const share = ((n < 2 ? back : front) / base) * 0.5;
      const ratio = f / (mass * gravity * share);
      c[loads[n]] += (ratio - c[loads[n]]) * (city ? 0.235 : 0.125);
      // Шины немного теряют суммарное сцепление при перераспределении
      // веса. Колесо в воздухе перестаёт передавать боковую силу.
      support[n] = w.isInContact ? clamp(c[loads[n]], 0, 2.1) ** 0.8 : 0;
    }
    body.integrate(DT, true, false);
    const rebound = bank ? Math.max(c.vy, gradeV + 1.5) : 14;
    c.vy = clamp(body.velocity.y, -15, Math.min(14, rebound));
    c.y = body.position.y;
    c.pv = clamp(body.angularVelocity.x, -2.1, 2.1);
    c.qv = clamp(body.angularVelocity.z, -2.6, 2.6);
    c.p = clamp(c.p + c.pv * DT, -0.33, 0.33);
    c.q = clamp(c.q + c.qv * DT, -0.23, 0.23);
    if (c.y < ground - bump) {
      c.y = ground - bump;
      c.vy = Math.max(c.vy, bank ? Math.min(floorV, gradeV * 0.65) : floorV);
    }
    c.hit = 0;
    if (clearance < -droop || (total < mass * 0.12 && c.y > ground + rest)) c.air += DT;
    else {
      if (c.air > 0.069) c.hit = Math.max(0, floorV - c.vy);
      c.air = 0;
    }
    const slope = (terrain[0] + terrain[1] - terrain[2] - terrain[3]) / (base * 2);
    c.pitch = c.p - slope;
    c.bump += (clamp(Math.abs(floorV - c.vy) * 0.11 + Math.abs(c.qv) * 0.11) - c.bump) * 0.17;
    c.weightFront = (support[0] + support[1]) * 0.5;
    c.weightRear = (support[2] + support[3]) * 0.5;
    c.planted = clamp((c.weightFront * back + c.weightRear * front) / base);
    const ix = city ? 0.26 : 0.17;
    c.gripFront += (clamp(c.weightFront, 0.25, 1.35) - c.gripFront) * ix;
    c.gripRear += (clamp(c.weightRear, 0.25, 1.35) - c.gripRear) * ix;
    pose(c);
  }
  return { reset, step };
}
