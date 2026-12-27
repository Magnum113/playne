import * as THREE from 'three';
import { graphics } from './graphics.js';
import { V, U, sm, clamp, noise } from './world.js';
import { harbor } from './harbor.js';
import { impacts } from './impacts.js';
import { damageEffects } from './wreckage.js';
import { createVehicle, getModel } from './models.js';
import { grid } from './vehicles.js';
import { createGhost } from './ghost.js';
import { place } from './car.js';
import { road, wrap } from './circuit.js';

const sunDir = V(-0.88, 1, -0.47).normalize();
const heroAt = 223;
const axis = road(heroAt);
const hero = {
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
function portrait(camera) {
  const ratio = camera.aspect;
  const narrow = ratio < 1.08;
  const angle = hero.h - 0.82;
  const radius = 5.77;
  camera.position.set(hero.x + Math.sin(angle) * radius, hero.y + 1.23, hero.z - Math.cos(angle) * radius);
  camera.lookAt(hero.x, hero.y + 0.66, hero.z);
  const halfWidth = narrow ? Math.max(0.543, ratio * 0.62) : Math.max(0.816, ratio * 0.37);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / ratio));
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8] = narrow ? -0.069 : -0.453;
  camera.projectionMatrix.elements[9] = narrow ? 0.04 : 0.09;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function chase(cam, me, t, shake, race) {
  const fast = sm(me.v, 32, 72);
  const behind = 8.05 + fast * 0.58;
  // Камера следует движению, оставляя кузов видимым боком в заносе.
  // К геометрии трассы обращаемся только для высоты и границ ограждения.
  let dx = 0,
    dz = 0;
  for (let i = 0; i < 7; i++) {
    const sample = race.sample(0, t - i * 0.028);
    const angle = sample.h + 0.82 * sample.sl * sm(sample.forward, 2, 11);
    dx += Math.sin(angle);
    dz -= Math.cos(angle);
  }
  const norm = Math.max(1e-4, Math.hypot(dx, dz));
  dx /= norm;
  dz /= norm;
  const base = road(me.s);
  const heading = dx * base.sin - dz * base.cos;
  const back = road(me.s - heading * behind);
  let ex = me.x - dx * behind,
    ez = me.z - dz * behind;
  const offset = (ex - back.x) * back.cos + (ez - back.z) * back.sin;
  const correction = clamp(offset, -7.94, 7.94) - offset;
  ex += correction * back.cos;
  ez += correction * back.sin;
  const front = road(me.s + heading * 13);
  const jitter = shake + 0.011 * fast;
  const fx = (noise(t * 53, 84) - 0.5) * jitter;
  const fy = (noise(31, t * 48) - 0.5) * jitter;
  cam.position.set(ex + fx, back.y + 2.86 + fast * 0.24 + fy + Math.abs(correction) * 0.36, ez);
  cam.lookAt(me.x + dx * 9 + fx, me.y * 0.38 + front.y * 0.62 + 0.24 + fy, me.z + dz * 9);
  cam.rotateZ(-me.q * 0.51 - me.st * 0.09 + fx * 0.09);
  cam.fov = Math.max(45 + fast * 7, THREE.MathUtils.radToDeg(2 * Math.atan(0.373 / cam.aspect)));
  cam.updateProjectionMatrix();
}

export async function cityView(stage, progress) {
  const { scene, cam, FX, shot, resize, R } = graphics(stage);
  cam.far = 1850;
  cam.near = 0.11;
  U.sunD.value.copy(sunDir);
  U.sunC.value.set(5.2, 4.54, 3.8);
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.9, 0.74), 7.3);
  sun.castShadow = true;
  const n = matchMedia('(pointer:coarse)').matches ? 1536 : 2048;
  sun.shadow.mapSize.set(n, n);
  sun.shadow.bias = -0.00023;
  sun.shadow.normalBias = 0.036;
  sun.shadow.radius = 1.69;
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 40, bottom: -40, near: 1, far: 306 });
  sun.shadow.camera.updateProjectionMatrix();
  const fill = new THREE.PointLight(0xfff0d7, 0, 9);
  scene.add(sun, sun.target, fill, new THREE.HemisphereLight(0xf7fbff, 0xd7b697, 1.08));
  await progress(18, 'Порт Аврора');
  const world = await harbor(scene);
  await progress(63, 'Городское кольцо');
  // Панорама улицы для лака, стекла и металла. Снимаем один раз до
  // расстановки машин, чтобы не рендерить шесть видов на каждом кадре.
  const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.11, 1050, target);
  probe.position.set(hero.x, hero.y + 1.35, hero.z);
  sun.target.position.set(hero.x, hero.y + 1, hero.z);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 149);
  R.shadowMap.needsUpdate = true;
  probe.update(R, scene);
  const pmrem = new THREE.PMREMGenerator(R);
  const reflection = pmrem.fromCubemap(target.texture).texture;
  pmrem.dispose();
  target.dispose();
  const collision = impacts(scene, world);
  const damage = await damageEffects(scene, false);
  const ghost = createGhost(scene, null, cam);
  let cars = [];
  async function select(id) {
    const models = await Promise.all(grid(id).map(getModel));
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
  }
  await progress(78, 'Гараж');
  FX.VO.u.dk0.value = 9000;
  FX.VO.u.dk1.value = 9200;
  for (const dir of FX.lamps.ld.value) dir.set(0, 0, -1, 0.962);
  const temp = V(0, 0, 0);
  function picture(race, dt) {
    const t = race?.time || 0;
    const me = race?.cars[0] ?? hero;
    const shake = collision(race, temp.copy(me));
    damage(race, cars);
    function pose(when) {
      const current = race ? race.sample(0, when) : hero;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i],
          p = i && race ? race.sample(i, when) : current;
        place(car, p);
        car.root.visible =
          !i ||
          (!!race &&
            race.times[i] === null &&
            temp.set(p.x, p.y, p.z).distanceToSquared(current) < 250 ** 2);
      }
      if (!race) portrait(cam);
      else chase(cam, current, when, shake, race);
      cam.updateMatrixWorld();
    }
    pose(t - dt);
    FX.cam.pVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    FX.wheelMotion(cars);
    pose(t);
    FX.wheelMotion(cars, dt);
    ghost(race);
    world.near(cam.position);
    U.time.value = t;
    cars.forEach((car, i) => {
      const inv = U.cars.value[i];
      if (car.root.visible) inv.copy(car.root.matrix).invert();
      else inv.makeTranslation(0, 999, 0);
    });
    const pos = wrap(me.s);
    const tunnel = sm(pos, 584, 600) * (1 - sm(pos, 711, 737));
    fill.intensity = !race ? 36 : tunnel * 26;
    fill.position.set(me.x + (race ? 0 : 1.75), me.y + 2.72, me.z - 2.55);
    const target = road(me.s + (race ? 23 : 0), me.d);
    sun.target.position.set(target.x, target.y + 4, target.z);
    const snap = 104 / n;
    sun.target.position.divideScalar(snap).round().multiplyScalar(snap);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 149);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    FX.FN.u.seed.value = Math.round(t * 60) % 997;
    FX.FN.u.ex.value = (race ? 0.67 : 0.72) * (1 + 0.52 * tunnel);
    FX.MB.u.amt.value = race ? 0.0065 / Math.max(0.001, dt) : 0;
    FX.VO.u.gy.value = me.gy;
    FX.MX.u.me.value.set(me.x, me.gy, me.z);
    shot(sun);
  }
  return {
    select,
    menu() {
      resize(2410000);
      picture(null, 1 / 60);
    },
    render(race, dt, budget) {
      resize(budget);
      picture(race, Math.max(1 / 120, dt));
    },
  };
}
