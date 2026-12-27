import { DT } from './race.js';
import { clamp, lerp, roadX, sm, surf } from './course.js';
import { track } from './route-motion.js';

// После створа меняются только часы показа. Сервер, призрак и протокол
// получают ровно те же тики, что и при мгновенном переходе к результатам.
export function createFinishShot(race, input, reduced = false) {
  const film = race.fork();
  const me = race.cars[0];
  const start = race.time;
  const duration = reduced ? 1.85 : 3.65;
  // За снежными воротами остаётся 35 м до конца защитного ограждения.
  // На высокой скорости растягиваем секунды, не обнуляя скорость тела.
  const range = race.city ? 47 : 28;
  const runTime = Math.min(range / Math.max(me.v, 1), lerp(1.38, 0.82, sm(me.v, 3, 35)));
  const lastInput = { ...input };
  const neutral = {};
  const results = race.classification();
  let classified = false;
  const shot = {
    reduced,
    duration,
    start,
    runTime,
    city: race.city,
    circuit: race.circuit,
    vehicle: race.vehicle,
    elapsed: 0,
    phase: 0,
    previousPhase: 0,
    time: start,
    previousTime: start,
    side: me.d > 0 ? -1 : 1,
    // Выбираем сторону створа один раз с учётом уже начавшегося вращения.
    // При проходе через 90° камера не перескакивает через машину.
    direction: Math.cos(me.offAngle + me.r * 0.28) < 0 ? -1 : 1,
  };
  film.shot = shot;
  film.times[0] = null;
  film.sync(0);
  film.hits = race.hits.slice();
  film.events = race.city ? film.hits : race.events.slice();
  // Сохраняем траекторию до черты для интерполяции, следов шин и брызг.
  film.hist.forEach((buffer, i) => {
    for (let j = 0; j < buffer.length; j++) Object.assign(buffer[j], race.hist[i][j]);
  });
  function advance(dt) {
    shot.previousPhase = shot.phase;
    shot.previousTime = shot.time;
    shot.elapsed = Math.min(duration, shot.elapsed + dt);
    const u = (shot.phase = shot.elapsed / duration);
    // Быстрый проезд через створ, замедление на объявлении места и разгон на выходе.
    const ramp = reduced ? u : 0.59 * u + 0.27 * (1 - (1 - u) ** 10) + 0.14 * u ** 9;
    shot.time = start + ramp * runTime;
    while (film.frame * DT < shot.time) {
      // Переносим в кадр исходные руль, ручник и вращение. После краткой
      // выдержки машина катится на тех же шинах и пружинах без автопилота.
      const keep = film.frame * DT - start < Math.min(0.19, runTime * 0.36);
      film.tick(keep ? lastInput : neutral, true);
    }
    return shot.elapsed >= duration;
  }
  function classification(all = false) {
    if (classified) return null;
    let step;
    do step = results.next();
    while (all && !step.done);
    classified = step.done;
    return step.value;
  }
  return { film, shot, advance, classification };
}

// Объектив смотрит на нос машины. Смещение плоскости проекции оставляет
// свободное место для номера позиции, в портрете — над капотом.
export function finishCamera(cam, car, film, previous = false) {
  const { shot } = film;
  const u = shot.reduced ? 0.64 : previous ? shot.previousPhase : shot.phase;
  const settle = sm(u, 0, 0.23);
  const orbit = sm(u, 0.29, 0.95);
  const pull = sm(u, 0.83, 1);
  const portrait = cam.aspect < 1.08;
  const pole = track(shot.city, car.s, 0, shot.circuit);
  const ride = shot.vehicle === 10 ? 0.41 : shot.vehicle === 0 ? 0.79 : 0.63;
  const radius = 5.9 + 2.45 * (1 - settle) + 0.8 * orbit - 0.73 * pull + (shot.vehicle === 10 ? 0.63 : 0);
  const slip = Math.asin(Math.sin(car.offAngle));
  const sweep = shot.side * (0.13 + 0.46 * (1 - settle) + 0.57 * orbit);
  const bearing = clamp(slip * 0.8 + sweep * shot.direction, -1.32, 1.32);
  const lateral = car.d + radius * Math.sin(bearing);
  const side = shot.circuit ? shot.circuit.wall(car.s, Math.sign(lateral)) - 0.46 : shot.city ? 8.44 : 4.02;
  const offset = clamp(lateral, -side, side);
  // Сохраняем дистанцию до объектива при проходе вплотную к стене.
  const along = Math.sqrt(Math.max(0, radius * radius - (offset - car.d) ** 2));
  const eye = track(shot.city, car.s + shot.direction * along * (shot.city ? 1 : pole.cos), offset, shot.circuit);
  const ground = shot.city ? eye.y : surf(eye.x - roadX(-eye.z), -eye.z);
  const rise = shot.reduced ? 1.26 : 0.86 + (1 - settle) * 0.65 + orbit * 0.79 - pull * 0.63;
  // Если стенка ограничила дугу объектива, берём машину чуть выше борта.
  const lift = sm(Math.abs(lateral - offset), 0.2, 3.8) * 1.4;
  let height = Math.max(ground + rise, car.y + rise - 0.12) + lift;
  for (let i = 1; i < film.cars.length; i++) {
    if (film.times[i] !== null) continue;
    const c = film.cars[i];
    const distance = Math.hypot(c.x - eye.x, c.z - eye.z);
    height = Math.max(height, car.y + 2.6 * (1 - sm(distance, 2.4, 4.6)));
  }
  cam.position.set(eye.x, height, eye.z);
  cam.up.set(0, 1, 0);
  cam.lookAt(car.x, car.y + ride, car.z);
  if (!shot.reduced)
    cam.rotateZ(shot.side * (0.094 * (1 - settle) - 0.032 * settle + 0.048 * orbit - 0.065 * pull));
  const half = (portrait ? 2.62 : 3.5) + 0.76 * (1 - settle) + 0.62 * orbit - 0.28 * pull;
  cam.fov = (360 / Math.PI) * Math.atan(Math.max(half / cam.aspect, 1.55) / radius);
  cam.updateProjectionMatrix();
  const frame = shot.reduced ? 1 : sm(u, 0.017, 0.19);
  cam.projectionMatrix.elements[8] = portrait ? 0 : -0.306 * frame;
  cam.projectionMatrix.elements[9] = portrait ? 0.23 * frame : 0.105;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}
