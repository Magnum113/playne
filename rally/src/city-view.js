import * as THREE from 'three';
import { battle } from './mode.js';
import { battleView, frameGarage } from './battle-view.js';
import { graphics } from './graphics.js';
import { finishCamera } from './finish-shot.js';
import { V, U, sm, clamp, noise } from './world.js';
import { harbor } from './harbor.js';
import { planarReflection } from './reflection.js';
import { impacts } from './impacts.js';
import { damageEffects } from './wreckage.js';
import { createVehicle, getModel } from './models.js';
import { createGhost } from './ghost.js';
import { place, spray } from './car.js';
import { moisture } from './asphalt.js';
import { road, wrap } from './circuit.js';

const az = road(0).angle + Math.PI / 12;
const harborSun = V(Math.sin(az), Math.tan(Math.PI / 18), -Math.cos(az)).normalize();
function garagePose(circuit) {
const heroAt = circuit ? -12 : 223;
const axis = (circuit?.road ?? road)(heroAt);
return {
  ...axis,
  s: heroAt,
  d: 0,
  h: axis.angle,
  p: axis.slope,
  q: 0,
  gy: axis.y,
  st: 0.065,
  dist: 0,
  v: 0,
  damage: 0,
};
}
function portrait(camera, vehicle, hero) {
  const ratio = camera.aspect;
  const narrow = ratio < 1.08;
  const angle = hero.h - 0.82;
  const radius = battle ? (vehicle === 10 ? 7.08 : 6.37) : 5.77;
  camera.position.set(
    hero.x + Math.sin(angle) * radius,
    hero.y + (battle ? 1.91 : 1.23),
    hero.z - Math.cos(angle) * radius,
  );
  camera.lookAt(hero.x, hero.y + (battle ? 1.1 : 0.66), hero.z);
  if (battle) return frameGarage(camera, vehicle || 0, hero, 1.1);
  const halfWidth = narrow ? Math.max(0.543, ratio * 0.62) : Math.max(0.816, ratio * 0.37);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / ratio));
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8] = narrow ? -0.069 : -0.453;
  camera.projectionMatrix.elements[9] = narrow ? 0.04 : 0.09;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

const direction = { h: 0, sl: 0, forward: 0 };
function chase(cam, me, t, shake, race) {
  const fast = sm(me.v, 110 * 0.44704, 65);
  const behind = (battle ? 8.8 : 8.05) + fast * 0.58;
  // Камера следует движению, оставляя кузов видимым боком в заносе.
  // К геометрии трассы обращаемся только для высоты и границ ограждения.
  let dx = 0,
    dz = 0;
  for (let i = 0; i < 7; i++) {
    const sample = race.sample(0, t - i * 0.028, direction);
    const angle = sample.h + 0.82 * sample.sl * sm(sample.forward, 2, 11);
    dx += Math.sin(angle);
    dz -= Math.cos(angle);
  }
  const norm = Math.max(1e-4, Math.hypot(dx, dz));
  dx /= norm;
  dz /= norm;
  const axis = race.circuit?.road ?? road;
  const base = axis(me.s);
  const heading = dx * base.sin - dz * base.cos;
  const back = axis(me.s - heading * behind);
  let ex = me.x - dx * behind,
    ez = me.z - dz * behind;
  const offset = (ex - back.x) * back.cos + (ez - back.z) * back.sin;
  const edge = race.circuit ? race.circuit.wall(me.s - heading * behind, Math.sign(offset)) - 0.6 : 7.94;
  const correction = clamp(offset, -edge, edge) - offset;
  ex += correction * back.cos;
  ez += correction * back.sin;
  const front = axis(me.s + heading * 13);
  const jitter = shake + 0.011 * fast;
  const fx = (noise(t * 53, 84) - 0.5) * jitter;
  const fy = (noise(31, t * 48) - 0.5) * jitter;
  cam.position.set(
    ex + fx,
    back.y + (battle ? 4.28 : 2.86) + fast * 0.24 + fy + Math.abs(correction) * 0.36,
    ez,
  );
  cam.lookAt(me.x + dx * 9 + fx, me.y * 0.38 + front.y * 0.62 + (battle ? 0.58 : 0.24) + fy, me.z + dz * 9);
  cam.rotateZ(-me.q * 0.51 - me.st * 0.09 + fx * 0.09);
  cam.fov = Math.max(
    (battle ? 53 : 50) + fast * 5,
    THREE.MathUtils.radToDeg(2 * Math.atan(0.373 / cam.aspect)),
  );
  cam.updateProjectionMatrix();
  if (battle && cam.aspect > 1) {
    cam.projectionMatrix.elements[9] = -0.092;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
}

export async function cityView(stage, progress, circuit) {
  const hero = garagePose(circuit);
  const { scene, cam, FX, shot, resize, R, effects, prepareEffects } = graphics(stage, circuit ? 'circuit' : true);
  cam.far = circuit ? 2400 : 1850;
  cam.near = 0.11;
  U.sunD.value.copy(harborSun);
  U.sunC.value.set(10, 5.6, 2.7);
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.57, 0.29), 11.6);
  sun.castShadow = true;
  const mobile = matchMedia('(pointer:coarse)').matches;
  const n = Math.min(R.capabilities.maxTextureSize, mobile ? 2048 : 4096);
  sun.shadow.mapSize.set(n, n);
  sun.shadow.bias = -0.00015;
  sun.shadow.normalBias = 0.042;
  sun.shadow.radius = 2;
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 28, bottom: -28, near: 1, far: 450 });
  sun.shadow.camera.updateProjectionMatrix();
  const fill = new THREE.PointLight(0xfff0d7, 0, 9);
  // Заполняющий свет включаем только в гараже и у потолочных ламп тоннеля.
  scene.add(sun, sun.target, fill);
  const lamps = [0, 1].map(() => {
    const light = new THREE.SpotLight(new THREE.Color(1, 0.86, 0.66), 0, 58, 0.28, 0.59, 1.58);
    scene.add(light, light.target);
    return light;
  });
  await progress(18, circuit?.venue.name ?? 'Порт Аврора');
  const venue = circuit
    ? await (await import('./battle-venue.js')).buildVenue(scene,R,circuit.venue,mobile,sun,fill) : null;
  const world = venue ? null : await harbor(scene, R, FX);
  const sunDir = venue?.dir ?? harborSun;
  const sx = V(0,1,0).cross(sunDir).normalize(), sy = sunDir.clone().cross(sx).normalize();
  if (venue) {
    venue.update(hero.s);
    for (const mat of FX.MX.u.cars.value) mat.makeTranslation(0,999,0);
  } else world.near(cam.position.set(hero.x, hero.y, hero.z));
  await progress(63, venue ? 'Свет и отражения' : 'Городское кольцо');
  // Панорама улицы для лака, стекла и металла. Снимаем один раз до
  // расстановки машин, чтобы не рендерить шесть видов на каждом кадре.
  const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.11, 1050, target);
  probe.position.set(hero.x, hero.y + 1.35, hero.z);
  sun.target.position.set(hero.x, hero.y + 1, hero.z);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 211);
  R.shadowMap.needsUpdate = true;
  probe.update(R, scene);
  const pmrem = new THREE.PMREMGenerator(R);
  const reflection = pmrem.fromCubemap(target.texture).texture;
  pmrem.dispose();
  target.dispose();
  const mirror = world ? planarReflection(R, scene, cam, world.strip) : null;
  const wetZones = [];
  if (world) for (const [a, b] of [
    [-80, 130],
    [164, 257],
    [1176, 1405],
  ]) {
    for (let s = a; s < b; s += 16) {
      const centre = road(s + 8);
      wetZones.push(new THREE.Sphere(V(centre.x, centre.y, centre.z), 12.5));
    }
  }
  const frustum = new THREE.Frustum(),
    vp = new THREE.Matrix4();
  function visiblePuddles(s) {
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    let nearest = Infinity;
    for (const pool of wetZones) {
      const d = pool.center.distanceToSquared(cam.position);
      if (d < nearest && d < 83 ** 2 && frustum.intersectsSphere(pool)) nearest = d;
    }
    world.visibleWater.value = 1 - sm(nearest, 55 ** 2, 83 ** 2);
    if (!world.visibleWater.value) return;
    const r = road(s);
    mirror.planePoint.set(r.x, r.y, r.z);
    mirror.normal.set(-r.sin * r.slope, 1, r.cos * r.slope).normalize();
    mirror.prepare();
    return mirror.render;
  }
  const collision = impacts(effects, world);
  const damage = await damageEffects(effects, false);
  const ghost = createGhost(scene, null, cam);
  const combat = battle ? battleView(effects, cam, reflection) : null;
  const trail = world ? spray(effects, moisture) : null,
    noLandings = [];
  let cars = [];
  async function select(id, lineup = [id]) {
    const models = await Promise.all(lineup.map(getModel));
    const next = models.map((model, i) =>
      cars[i]?.vehicle === model.id ? cars[i] : createVehicle(model, null, false, reflection),
    );
    for (const [i, old] of cars.entries())
      if (old !== next[i]) {
        scene.remove(old.root);
        old.release();
      }
    for (const c of next) if (!c.root.parent) scene.add(c.root);
    cars = next;
    cars.forEach((car, i) => FX.MX.u.bounds.value[i].copy(car.bounds));
    for (let i = cars.length; i < 4; i++) {
      U.cars.value[i].makeTranslation(0, 999, 0);
      FX.lamps.lp.value[2 * i].w = FX.lamps.lp.value[2 * i + 1].w = 0;
    }
  }
  await progress(78, 'Гараж');
  const temp = V(0, 0, 0),
    origin = V(0, 0, 0),
    beam = V(0, 0, 0);
  function headlights(tunnel) {
    const { lp, ld } = FX.lamps;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i],
        matrix = car.root.matrix;
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1,
          k = i * 2 + j;
        origin
          .set(side * car.bounds.x * 0.63, car.vehicle === 10 ? 0.35 : 0.58, -car.bounds.y + 0.18)
          .applyMatrix4(matrix);
        beam.set(side * 0.072, -0.054, -1).transformDirection(matrix);
        const intensity = car.root.visible
          ? (1 - sm(origin.distanceToSquared(cam.position), 55 ** 2, 84 ** 2)) * (i ? 1.26 : 2.4)
          : 0;
        lp.value[k].set(origin.x, origin.y, origin.z, intensity);
        ld.value[k].set(beam.x, beam.y, beam.z, 0.97);
        if (!i) {
          const spot = lamps[j];
          spot.intensity = 108 + 175 * tunnel;
          spot.position.copy(origin);
          spot.target.position.copy(origin).addScaledVector(beam, 20);
        }
      }
    }
  }
  function picture(race, dt) {
    const film = race?.shot;
    const t = film?.time ?? race?.time ?? 0;
    const me = race?.cars[0] ?? hero;
    const shake = collision(race, temp.copy(me));
    damage(race, cars);
    function pose(when, previous = false) {
      const current = race ? race.sample(0, when) : hero;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i],
          p = i && race ? race.sample(i, when) : current;
        place(car, p);
        car.root.visible =
          !i ||
          (!!race && race.times[i] === null && temp.set(p.x, p.y, p.z).distanceToSquared(current) < 250 ** 2);
        combat?.pose(car, i, race, when);
      }
      if (!race) portrait(cam, cars[0].vehicle, hero);
      else if (film) finishCamera(cam, current, race, previous);
      else chase(cam, current, when, shake, race);
      cam.updateMatrixWorld();
    }
    pose(film?.previousTime ?? t - dt, true);
    FX.cam.pVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    FX.wheelMotion(cars);
    pose(t);
    FX.wheelMotion(cars, dt);
    ghost(race);
    if (trail) trail.o.visible =
      !!race &&
      trail.set(race.sample, cars.length, t, cam.position, mobile ? 0.39 : 0.77, noLandings, race.grid) > 0;
    U.time.value = t;
    cars.forEach((car, i) => {
      const inv = FX.MX.u.cars.value[i];
      if (car.root.visible) inv.copy(car.root.matrix).invert();
      else inv.makeTranslation(0, 999, 0);
    });
    const pos = wrap(me.s);
    const tunnel = venue ? 0 : sm(pos, 584, 600) * (1 - sm(pos, 711, 737));
    headlights(tunnel);
    fill.intensity = venue?.night ? (!race ? 54 : film ? 32 : 4) : !race ? 22 : film ? 12 : tunnel * 13;
    if (film) {
      fill.position.copy(cam.position).lerp(me, 0.4);
      fill.position.y += 1.68;
    } else fill.position.set(me.x + (race ? 0 : 1.75), me.y + 2.72, me.z - 2.55);
    combat?.frame(race, cars, fill, t);
    const target = (circuit?.road ?? road)(me.s + (race ? 23 : 0), me.d);
    sun.target.position.set(target.x, target.y + 4, target.z);
    // Сдвиг камеры тени на целое число текселей в координатах солнца.
    const u = 150 / n,
      v = 56 / n,
      p = sun.target.position;
    const a = p.dot(sx),
      b = p.dot(sy);
    p.addScaledVector(sx, Math.round(a / u) * u - a).addScaledVector(sy, Math.round(b / v) * v - b);
    sun.position.copy(p).addScaledVector(sunDir, 211);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    FX.FN.u.seed.value = Math.round(t * 60) % 997;
    FX.FN.u.ex.value = (venue?.night ? 0.92 : race ? 0.76 : 0.82) * (1 + 0.42 * tunnel);
    FX.MB.u.amt.value = race ? 0.0065 / Math.max(0.001, dt) : 0;
    FX.VO.u.gy.value = me.gy;
    FX.MX.u.me.value.set(me.x, me.gy, me.z);
    const reflect = world ? visiblePuddles(me.s) : null;
    sun.shadow.updateMatrices(sun);
    if (venue) venue.update(me.s);
    else world.near(cam.position, frustum, reflect ? mirror.frustum : null, sun.shadow.getFrustum());
    shot(sun, reflect, race && !film ? dt : 0);
  }
  return {
    warm: () => prepareEffects(cars.flatMap((car) => car.shell?.prepare() ?? [])),
    select,
    menu() {
      resize(2410000, mirror?.target);
      picture(null, 1 / 60);
    },
    render(race, dt, budget) {
      resize(budget, mirror?.target);
      picture(race, Math.max(1 / 120, dt));
    },
  };
}
