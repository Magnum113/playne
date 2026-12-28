import * as THREE from 'three';
import { World, Body, Vec3, Box } from 'cannon-es';
import { preparePanels } from './crumple.js';
import { prepareShadows } from './shadows.js';
import { library } from './models.js';
import { glassShower } from './glass.js';
import { particleEffects } from './particles.js';
import { brakeSet } from './brakes.js';
import { moisture } from './asphalt.js';
import { crash } from './audio.js';
import { road } from './circuit.js';
import { clamp } from './course.js';

// У отделившихся частей есть собственные масса, скорость и момент инерции.
// Их трёхмерная физика визуальная и не меняет серверное время или траекторию.
function tearOff(scene, h, car, wing, winter, circuit) {
  const part = wing
    ? { frame: car.wing.clone(true), offset: car.wing.position }
    : car.shell.detached(h.bumper);
  const object = part.frame;
  // A reused bumper was already tumbling and shrinking on the previous lap.
  // Compute its local hit box before applying the new world transform.
  if (!wing) {
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    object.scale.setScalar(1);
  }
  const origin = new THREE.Vector3(h.originX, h.y, h.originZ);
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(h.p, -h.h, h.q, 'YXZ'));
  const position = part.offset.clone().applyQuaternion(rotation).add(origin);
  const world = new World({ gravity: new Vec3(0, -13.7, 0), allowSleep: true });
  const ground = new Body({
    shape: new Box(new Vec3(100, 0.5, 100)),
    position: new Vec3(origin.x, h.y - 0.52, origin.z),
  });
  world.defaultContactMaterial.friction = 0.56;
  world.defaultContactMaterial.restitution = 0.29;
  world.addBody(ground);
  if (!winter && h.kind === 'Wall') {
    const side = Math.sign(h.d);
    const p = circuit ? circuit.road(h.s, side * circuit.wall(h.s, side)) : road(h.s, side * 9.13);
    const barrier = new Body({
      shape: new Box(new Vec3(0.14, 0.41, 18)),
      position: new Vec3(p.x, p.y + 0.41, p.z),
    });
    barrier.quaternion.setFromEuler(0, -p.angle, 0);
    world.addBody(barrier);
  }
  const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).multiplyScalar(0.46);
  const body = new Body({
    mass: wing ? 4 : 8,
    position: new Vec3(position.x, position.y, position.z),
    shape: new Box(new Vec3(Math.max(0.12, size.x), Math.max(0.05, size.y), Math.max(0.055, size.z))),
    angularDamping: 0.21,
    linearDamping: 0.52,
  });
  body.quaternion.copy(rotation);
  const kick = (h.sign || 1) * (wing ? 4.7 : 3.85);
  body.velocity.set(
    h.vx * 0.57 - kick * Math.cos(h.h),
    wing ? 6.75 : 3.78,
    h.vz * 0.57 - kick * Math.sin(h.h),
  );
  body.angularVelocity.set(wing ? 8.3 : 5.7, kick * 1.1, kick * 1.6);
  world.addBody(body);
  scene.add(object);
  let frame = 0;
  return {
    hit: h,
    step(age) {
      const target = Math.min(270, Math.round(age * 120));
      while (frame < target) {
        world.step(1 / 120);
        frame++;
      }
      object.position.copy(body.position);
      object.quaternion.copy(body.quaternion);
      object.scale.setScalar(1 - clamp((age - 1.82) / 0.4));
    },
    dispose() {
      scene.remove(object);
      part.release?.();
    },
  };
}

export async function damageEffects(scene, winter) {
  const [discs] = await Promise.all([
    brakeSet(scene, library),
    preparePanels(library),
    prepareShadows(library),
  ]);
  const chips = glassShower(scene),
    particles = particleEffects(scene, winter);
  const debris = [];
  let last, seen;
  function frame(race, cars) {
    chips.clear();
    // Смена камеры после финиша не должна запускать удар и осколки заново.
    if (race !== last && !race?.shot) {
      for (const part of debris) part.dispose();
      debris.length = 0;
      seen = new WeakSet();
      particles.clear();
    }
    last = race;
    for (let i = 0; i < cars.length; i++) {
      const c = race?.cars[i];
      const edge = winter ? 2.93 : (race?.circuit?.half ?? 7);
      const rain = c && !winter && !race.circuit ? moisture(c.s, c.d) : 0;
      cars[i].coat?.state.advance(c, race?.time ?? 0, rain, c ? Math.abs(c.d) - edge : 0, !!race?.shot);
    }
    if (!race) return;
    const me = race.cars[0];
    for (const h of race.events) {
      const age = Math.max(0, race.time - h.time);
      if ((me.x - h.x) ** 2 + (me.z - h.z) ** 2 > 112 ** 2) continue;
      if (!seen.has(h)) {
        seen.add(h);
        if (age < 0.27) {
          particles.impact(h);
          crash(h.energy, h, h.glass ? 'Glass' : h.kind, me);
          const car = cars[h.i];
          car.coat?.state.mark(h);
          if (h.detached && car.wing) debris.push(tearOff(scene, h, car, true, winter, race.circuit));
          if (h.bumper && car.shell) debris.push(tearOff(scene, h, car, false, winter, race.circuit));
        }
      }
      if (h.glass || h.kind === 'Window') chips.show(h, age);
    }
    for (let i = debris.length - 1; i >= 0; i--) {
      const part = debris[i],
        age = race.time - part.hit.time;
      if (age >= 2.22 || !race.events.includes(part.hit)) {
        part.dispose();
        debris.splice(i, 1);
      } else part.step(age);
    }
    particles.frame(race);
  }
  frame.discs = discs;
  return frame;
}
