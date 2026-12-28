import * as THREE from 'three';
import { World, Body, Vec3, Box } from 'cannon-es';
import { clamp } from './course.js';

// Один независимый расчёт на каждую отделившуюся деталь. Размеры берём
// с неповреждённой модели до старта, когда она ещё в локальных координатах.
export function debrisRig(object, wing, winter) {
  const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).multiplyScalar(0.46);
  const world = new World({ gravity: new Vec3(0, -13.7, 0), allowSleep: true });
  const ground = new Body({ shape: new Box(new Vec3(100, 0.5, 100)) });
  const barrier = winter ? null : new Body({ shape: new Box(new Vec3(0.14, 0.41, 18)) });
  const body = new Body({
    mass: wing ? 4 : 8,
    shape: new Box(new Vec3(Math.max(0.12, size.x), Math.max(0.05, size.y), Math.max(0.055, size.z))),
    angularDamping: 0.21,
    linearDamping: 0.52,
  });
  world.defaultContactMaterial.friction = 0.56;
  world.defaultContactMaterial.restitution = 0.29;
  world.addBody(ground);
  if (barrier) world.addBody(barrier);
  world.addBody(body);
  const rotation = new THREE.Quaternion(),
    euler = new THREE.Euler(),
    pos = new THREE.Vector3();
  let tick = 0;
  return {
    object,
    launch(h, offset, wall) {
      // Сброс после сна и повторного старта. Физика работает с тем же
      // фиксированным шагом и теми же начальными условиями, что у нового тела.
      tick = world.stepnumber = world.time = 0;
      ground.position.set(h.originX, h.y - 0.52, h.originZ);
      ground.aabbNeedsUpdate = true;
      if (barrier) {
        barrier.collisionFilterMask = wall ? -1 : 0;
        if (wall) {
          barrier.position.set(wall.x, wall.y + 0.41, wall.z);
          barrier.quaternion.setFromEuler(0, -wall.angle, 0);
          barrier.aabbNeedsUpdate = true;
        }
      }
      body.wakeUp();
      body.timeLastSleepy = 0;
      body.force.setZero();
      body.torque.setZero();
      body.quaternion.set(0, 0, 0, 1);
      rotation.setFromEuler(euler.set(h.p, -h.h, h.q, 'YXZ'));
      pos.copy(offset).applyQuaternion(rotation);
      body.position.set(pos.x + h.originX, pos.y + h.y, pos.z + h.originZ);
      body.updateMassProperties();
      body.quaternion.copy(rotation);
      body.aabbNeedsUpdate = true;
      const kick = (h.sign || 1) * (wing ? 4.7 : 3.85);
      body.velocity.set(
        h.vx * 0.57 - kick * Math.cos(h.h),
        wing ? 6.75 : 3.78,
        h.vz * 0.57 - kick * Math.sin(h.h),
      );
      body.angularVelocity.set(wing ? 8.3 : 5.7, kick * 1.1, kick * 1.6);
    },
    step(age) {
      const target = Math.min(270, Math.round(age * 120));
      while (tick < target) {
        world.step(1 / 120);
        tick++;
      }
      object.position.copy(body.position);
      object.quaternion.copy(body.quaternion);
      object.scale.setScalar(1 - clamp((age - 1.82) / 0.4));
    },
  };
}
