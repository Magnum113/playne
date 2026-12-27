import { DT } from './race.js';
import { START } from './plan.js';
import { clamp, lerp, sm } from './course.js';
import { track, startLane } from './route-motion.js';
import { steerLimit } from './tyres.js';

const wrapAngle = (v) => v - 2 * Math.PI * Math.round(v / (2 * Math.PI));

// Все исходные записи сделаны с одной позиции игрока. Разводим машины
// по реальным местам решётки, постепенно убирая смещение до первого виража.
function target(replay, t, i, city) {
  const end = replay.ms / 1000;
  const p = replay.at(t);
  const start = city ? 0 : START;
  const blend = sm(p.s - start, 0, city ? 140 : 118);
  if (blend < 1) {
    const s = p.s + (1 - blend) * i * (city ? 6.4 : 5.8);
    const d = lerp(startLane(city, i), p.d, sm(p.s - start, 0, 94));
    const a = track(city, p.s),
      b = track(city, s, d);
    p.x = b.x;
    p.z = b.z;
    p.h += b.angle - a.angle;
    p.s = s;
  } else if (t > end) {
    // Последняя точка находится на створе. Если был контакт, цель должна
    // продолжить движение за линию, чтобы машина не остановилась в сантиметре.
    const delta = Math.max(4, p.v) * (t - end);
    const line = track(city, p.s + delta, p.d);
    p.x = line.x;
    p.z = line.z;
    p.s += delta;
  }
  return p;
}

// Запись задаёт путь. В контакте у соперника обычное динамическое тело
// Planck со своей массой. После удара он возвращается плавно, не телепортируется
// на записанные координаты и не толкает пилота бесконечной массой.
export function followRecording(race, i, replay) {
  const c = race.cars[i],
    body = race.physics.bodies[i];
  const t = c.playhead ?? 0;
  const from = target(replay, t, i, race.city);
  const gap = from.s - c.s;
  const hold = clamp(1 - (gap - 1.5) * 0.21, 0, 1);
  const to = target(replay, t + DT, i, race.city);
  c.playhead = t + DT * hold;
  const dx = from.x - c.x,
    dz = from.z - c.z;
  const correction = Math.min(4.5, 6 / Math.max(0.1, Math.hypot(dx, dz)));
  let vx = (to.x - from.x) / DT + dx * correction;
  let vz = (to.z - from.z) / DT + dz * correction;
  // Броски руля из архивной команды возврата на дорогу не превращаем
  // в удар через всю трассу. Восстановление не меняет позицию игрока.
  const limit = Math.min(1, (to.v + 9) / Math.max(1, Math.hypot(vx, vz)));
  vx *= limit;
  vz *= limit;
  const spin = clamp(wrapAngle(to.h - from.h) / DT + wrapAngle(from.h - c.h) * 6, -6.8, 6.8);
  const yielding = c.cooldown > 0 || c.rub > 0;
  const change = Math.hypot(vx - c.vx, vz - c.vz);
  const k = Math.min(1, ((yielding ? 13 : 52) * DT) / Math.max(change, 1e-6));
  const ax = ((vx - c.vx) * k) / DT,
    az = ((vz - c.vz) * k) / DT;
  c.accel = ax * Math.sin(c.h) - az * Math.cos(c.h);
  c.lateral = ax * Math.cos(c.h) + az * Math.sin(c.h);
  body.setLinearVelocity({ x: c.vx + ax * DT, y: c.vz + az * DT });
  body.setAngularVelocity(c.r + clamp(spin - c.r, -0.21, 0.21));
  c.st = to.st;
  c.steer = clamp(c.st / steerLimit(c.v, race.city), -1, 1);
  c.thr = to.buttons & 1 ? 1 : 0;
  c.brake = to.buttons & 18 ? 1 : 0;
  c.lock = clamp(c.lock + (to.buttons & 16 ? 12 : -5.7) * DT);
  c.slide = to.skid;
  c.hit = 0;
  c.rub = Math.max(0, c.rub - DT);
}
