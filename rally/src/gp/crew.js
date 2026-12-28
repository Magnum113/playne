import * as THREE from 'three';
import { ease, mix, lane, sample } from './spec.js';
import { BOX, WHEEL_OFF, WHEEL_ON, NOSE_OFF, NOSE_ON, pitMotion } from './pit.js';
import { hubs, spareNose, spareSet } from './cars.js';

const UP = new THREE.Vector3(0, 1, 0);
const sides = [-1, 1];
const arc = (u) => 4 * u * (1 - u);
const reach = 0.318;

// Soft shadows keep the contact points legible under the roof, at night
// and on phones that use a smaller directional shadow map.
function contactShadows(box) {
  const shape = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const alpha = new Float32Array(shape.attributes.position.count * 4);
  alpha[3] = 0.62;
  shape.setAttribute('color', new THREE.BufferAttribute(alpha, 4));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const drops = new THREE.InstancedMesh(shape, mat, 32);
  drops.frustumCulled = false;
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  box.add(drops);
  return drops;
}

// A single batch per Blender part, up to 32 independently posed arms.
// Coordinates are metres relative to the centre of the service box, nose at -Z.
export function pitCrew(box, track, model, shape, suit) {
  const pools = {};
  for (const [name, count] of Object.entries({
    Knees: 16,
    Torso: 16,
    Helmet: 16,
    UpperArm: 32,
    Forearm: 32,
    Glove: 32,
    WheelGun: 4,
    Jack: 2,
    Handle: 2,
  })) {
    const m = new THREE.InstancedMesh(shape(name), suit, count);
    m.name = 'Pit ' + name;
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    box.add(m);
    pools[name] = m;
  }
  const drops = contactShadows(box);
  const batches = [...Object.values(pools), drops];
  const damaged = spareNose(model, box, true),
    spare = spareNose(model, box, false);
  const old = spareSet(model, box),
    fresh = spareSet(model, box);
  const base = sample(track, BOX, lane(track, BOX));
  box.position.set(base.x, base.y + 0.014, base.z);
  box.rotation.set(Math.atan(base.grade), -base.h, 0, 'YXZ');
  const post = new THREE.Mesh(shape('Post'), suit);
  post.position.z = -5.2;
  post.scale.x = track.pitSide;
  const gantry = new THREE.Group();
  gantry.position.set(track.pitSide * 3.57, 0, -5.2);
  box.add(post, gantry);
  const signal = new THREE.Mesh(shape('Release'), suit);
  const bulbs = new THREE.Mesh(shape('Lamps'), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  for (const part of [signal, bulbs]) {
    part.position.x = -gantry.position.x;
    part.scale.x = track.pitSide;
    gantry.add(part);
  }
  const item = new THREE.Object3D();
  const pivot = new THREE.Matrix4(),
    local = new THREE.Matrix4(),
    translate = new THREE.Matrix4();
  const delta = new THREE.Vector3(),
    pole = new THREE.Vector3(),
    elbow = new THREE.Vector3(),
    shoulder = new THREE.Vector3(),
    hand = new THREE.Vector3();
  const push = (mesh, matrix) => mesh.setMatrixAt(mesh.count++, matrix);
  function put(mesh, x, y, z, yaw, roll = 0, pitch = 0) {
    item.position.set(x, y, z);
    item.rotation.set(pitch, yaw, roll, 'YXZ');
    item.scale.set(1, 1, 1);
    item.updateMatrix();
    push(mesh, item.matrix);
  }
  function ground(x, z, sx, sz) {
    item.matrix.makeScale(sx, 1, sz).setPosition(x, 0.012, z);
    push(drops, item.matrix);
  }
  function bone(mesh, start, end) {
    delta.subVectors(end, start);
    const length = Math.max(0.001, delta.length());
    item.position.copy(start);
    item.quaternion.setFromUnitVectors(UP, delta.multiplyScalar(1 / length));
    item.scale.set(1, length / reach, 1);
    item.updateMatrix();
    push(mesh, item.matrix);
  }
  // Shoulders turn with the chest. Keep both knees planted. The elbow pole
  // is outside the torso; solve both links to the hand contact, not a timer.
  function body(x, z, yaw, lean, look, stance = yaw) {
    ground(x, z, 0.64, 0.48);
    put(pools.Knees, x, 0, z, stance);
    pivot.makeRotationY(yaw).setPosition(x, 0, z);
    local
      .copy(pivot)
      .multiply(translate.makeTranslation(0.068, 0.49, 0))
      .multiply(translate.makeRotationZ(lean))
      .multiply(translate.makeTranslation(-0.068, -0.49, 0));
    push(pools.Torso, local);
    pivot
      .copy(local)
      .multiply(translate.makeTranslation(-0.238, 1.015, 0))
      .multiply(translate.makeRotationY(look))
      .multiply(translate.makeTranslation(0.238, -1.015, 0));
    push(pools.Helmet, pivot);
  }
  function arm(side, x, y, z, yaw) {
    shoulder.set(-0.148, 0.911, 0.223 * side).applyMatrix4(local);
    hand.set(x, y, z);
    delta.subVectors(hand, shoulder);
    const len = Math.max(0.001, delta.length());
    delta.multiplyScalar(1 / len);
    pole.set(0.36, -0.92, 0.8 * side).transformDirection(local);
    pole.addScaledVector(delta, -pole.dot(delta)).normalize();
    const bend = Math.sqrt(Math.max(0.0015, reach * reach - len * len * 0.25));
    elbow.copy(shoulder).lerp(hand, 0.5).addScaledVector(pole, bend);
    bone(pools.UpperArm, shoulder, elbow);
    bone(pools.Forearm, elbow, hand);
    put(pools.Glove, x, y, z, yaw, 0.24);
  }

  function pose(car) {
    const pit = car.pitting;
    const { wheels: u, lift, remaining, repair } = pitMotion(pit);
    const dist = pit.box - car.s;
    // The rolling distance at the stopping mark remains constant through
    // entry and release. A wheel in a mechanic's hands never spins with the car.
    const stoppedAt = car.distance + dist;
    const stopped = pit.phase === 'stop',
      leaving = pit.phase === 'out';
    const penalty = Math.max(0, pit.pen - pit.time);
    const near = leaving ? 0 : ease(dist, 9, 0.15);
    const ready = near * (1 - ease(penalty, 0, 0.52));
    const working = ready * (1 - ease(u, 0.8, 1));
    bulbs.material.color.setRGB(...(leaving ? [0.05, 4.4, 1.1] : [5, 0.022, 0.018]));
    gantry.rotation.y = -track.pitSide * Math.PI * 0.48 * ease(pit.release, 0.18, 1.04);
    old.fit(pit.previous, pit.wear, car.water, model.coat.state.dust);
    fresh.fit(pit.type, 0, car.water);
    for (const mesh of batches) mesh.count = 0;
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = hubs[i],
        side = Math.sign(x),
        axle = Math.abs(x),
        height = y + lift;
      const axleEnd = axle + (i < 2 ? 0.158 : 0.183);
      const unscrew = ease(u, 0.012, 0.098) * (1 - ease(u, 0.17, 0.266));
      const tighten = ease(u, 0.597, 0.681) * (1 - ease(u, 0.81, 0.938));
      const contact = unscrew + tighten;
      const withdraw = 1 - working;
      const gunX = axleEnd + 0.435 * (1 - contact) + 0.28 * withdraw;
      const gunY = height + 0.105 * (1 - contact) + withdraw * 0.09;
      const gunZ = z + (1 - contact) * 0.07;
      const yaw = side > 0 ? 0 : Math.PI;
      const recoil = contact * 0.023 * Math.sin(u * 88);
      put(pools.WheelGun, side * gunX, gunY, gunZ, yaw, 0, recoil);
      const gunner = side * (1.85 + withdraw * 0.36);
      body(gunner, z, yaw, -0.13 + 0.46 * contact, 0.07 * side * (1 - contact));
      for (const d of sides)
        arm(
          d,
          side * (gunX + (d > 0 ? 0.305 : 0.205)),
          gunY - (d > 0 ? 0.085 : 0),
          gunZ + side * d * 0.069,
          yaw,
        );

      // Used wheels move behind the axle, replacements approach from ahead.
      // Slide axially first so the rim clears the hub before moving sideways.
      for (const direction of sides) {
        const incoming = direction < 0;
        const wheel = (incoming ? fresh : old).wheels[i];
        const away = incoming ? ease(u, WHEEL_ON, 0.49) : ease(u, WHEEL_OFF, 0.376);
        const travel = incoming ? ease(u, 0.548, 0.341) : ease(u, 0.311, 0.515);
        const reachIn = incoming
          ? ease(u, 0.29, 0.585) * (1 - ease(u, WHEEL_ON, 0.82))
          : ease(u, 0.07, WHEEL_OFF) * (1 - ease(u, 0.305, 0.542));
        const spacing = 0.4 * (1 - ready) * (1 - ease(u, 0.82, 0.98)) + 0.38 * ease(u, 0.82, 0.98);
        const wheelX = side * (axle + 0.415 * away + 0.165 * travel + spacing);
        const wheelZ = z + direction * 0.965 * travel;
        const wheelY = mix(height, y + 0.008, travel) + 0.078 * arc(away) + 0.038 * arc(travel);
        wheel.visible = incoming ? u < WHEEL_ON : u >= WHEEL_OFF;
        wheel.position.set(wheelX, wheelY, wheelZ);
        wheel.rotation.set(
          (-side * stoppedAt) / y + direction * 0.4 * side * travel,
          yaw + side * direction * 0.12 * travel,
          0,
          'YXZ',
        );
        if (wheel.visible) ground(wheelX, wheelZ, 0.35, 0.47);
        const mx = side * (1.699 - 0.306 * reachIn + spacing);
        const mz = z + direction * (0.82 - 0.245 * reachIn);
        const carry = wheel.visible ? 1 : reachIn;
        const destX = mix(side * 1.221 + side * spacing, wheelX, carry);
        const destZ = mix(z + 0.82 * direction, wheelZ, carry);
        const cx = side * (axle + 0.147);
        const palmX = wheel.visible ? wheelX + side * 0.126 : mix(destX, cx, reachIn);
        const palmZ = wheel.visible ? wheelZ : mix(destZ, z, reachIn);
        // A palm passes close to the hip midway through an exchange.
        // Follow a bounded torso arc instead of aiming the knees at the palm.
        const turn = yaw - side * direction * (0.09 + 0.49 * reachIn);
        body(
          mx,
          mz,
          turn,
          0.04 + 0.34 * reachIn,
          -0.16 * direction * side * reachIn,
          yaw - side * direction * 0.19,
        );
        for (const d of sides) {
          const grip = 0.171 * (wheel.visible ? 1 : reachIn);
          arm(
            d,
            palmX - 0.015 * (d * direction),
            wheel.visible ? wheelY + 0.199 : mix(0.51, height + 0.199, reachIn),
            palmZ + d * side * grip + (1 - carry) * d * side * 0.124,
            turn,
          );
        }
      }
    }
    for (const side of sides) {
      // Roll in from behind only once the rear axle passes the jack.
      // Pivot the front jack out during the drop and the first metre of launch.
      const clock = leaving ? -pit.release : remaining;
      const exit = stopped || leaving ? ease(clock, 0.3, side < 0 ? -0.38 : -0.6) : 0;
      const approach = stopped ? pit.time : -Math.sqrt(Math.max(0, dist) / 7);
      const rear = leaving ? 1 : ease(approach, -0.58, 0.116);
      const safe = Math.max(exit, side < 0 ? ease(dist, 6, 26) : 1 - rear);
      const yaw = -side * (Math.PI / 2 - track.pitSide * 0.35 * safe);
      const full = side < 0 ? 1.82 : 1.58;
      const jx = track.pitSide * safe * full;
      const jz = side * ((side < 0 ? 3.29 : 2.99) + 0.54 * safe);
      const tilt = -lift * 4.6;
      const dx = Math.cos(yaw),
        dz = -Math.sin(yaw);
      put(pools.Jack, jx, 0, jz, yaw);
      ground(jx - 0.26 * dx, jz - 0.26 * dz, 0.32, 0.6);
      put(pools.Handle, jx - 0.044 * dx, 0.066, jz - 0.044 * dz, yaw, tilt);
      const far = 0.474 * Math.cos(tilt) - 0.763 * Math.sin(tilt) - 0.044;
      const gripY = 0.066 + 0.474 * Math.sin(tilt) + 0.763 * Math.cos(tilt);
      body(jx + dx * 1.058, jz + dz * 1.058, yaw, -0.18 + (0.29 * lift) / 0.088, 0);
      for (const d of sides)
        arm(d, jx + far * dx - d * dz * 0.168, gripY, jz + far * dz + d * dx * 0.168, yaw);
    }
    damaged.nose.visible = spare.nose.visible = false;
    if (pit.repair) {
      // The two assemblies remain distinct while one is removed and the
      // second is brought into position. Their end poses match the car rig.
      const phase = leaving ? 1 : repair;
      for (const side of sides) {
        const newPart = side === track.pitSide;
        const part = newPart ? spare : damaged;
        if (!newPart && pit.damage >= 0.85) continue;
        part.nose.visible = newPart ? phase < NOSE_ON : phase >= NOSE_OFF;
        const away = newPart ? ease(phase, NOSE_ON - 0.072, 0.48) : ease(phase, NOSE_OFF + 0.07, 0.455);
        const pulled = newPart ? ease(phase, NOSE_ON, 0.71) : ease(phase, NOSE_OFF, 0.27);
        const step = newPart ? ease(phase, 0.8, 0.922) : ease(phase, 0.176, 0.052);
        const offset = side * 2.21 * away;
        const rise = 0.24 * pulled + lift * (1 - pulled);
        const out = 0.46 * pulled;
        if (part.nose.visible) {
          part.fit(car);
          part.nose.position.set(offset, rise, -out);
          ground(offset, -2.47 - out, 1, 0.41);
        }
        const x = offset + side * (0.744 + 1.17 * step);
        const z = -3.13 - out;
        body(x, z, Math.PI / 2, 0.48 - 0.19 * pulled - 0.23 * step, 0);
        for (const d of sides)
          arm(
            d,
            x + d * 0.183 - side * 0.034,
            0.224 + rise + 0.258 * step,
            z + 0.626 - 0.153 * step,
            Math.PI / 2,
          );
      }
    }
    for (const mesh of batches) mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    pose,
    dispose() {
      for (const mesh of batches) mesh.dispose();
      drops.geometry.dispose();
      drops.material.dispose();
      damaged.dispose();
      spare.dispose();
      old.dispose();
      fresh.dispose();
      bulbs.material.dispose();
    },
  };
}
