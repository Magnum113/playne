import * as THREE from 'three';
import { road, obstacles } from './circuit.js';
import { V, hash, batch as instances } from './world.js';
import { axles } from './tyres.js';

const fragments = {
  Crate: ['Plank', 'Plank', 'Plank', 'Slat'],
  Cone: ['Cone', 'Marker'],
  Drum: ['Drum', 'Panel', 'Steel'],
  Board: ['Slat', 'Marker', 'Steel'],
  Sign: ['Panel', 'Slat', 'Steel'],
  Window: ['Slat', 'Marker'],
};

export function impacts(scene, city) {
  const props = new Map(),
    tmp = new THREE.Object3D();
  const propMeshes = (city ? obstacles : []).map((item) => {
    if (!props.has(item.type)) {
      const o = new THREE.InstancedMesh(
        city.meshes[item.type],
        city.common,
        obstacles.filter((entry) => entry.type === item.type).length,
      );
      o.castShadow = o.receiveShadow = true;
      o.name = item.type;
      scene.add(o);
      props.set(item.type, instances(o));
    }
    const p = road(item.s, item.d);
    tmp.position.set(p.x, p.y + 0.024, p.z);
    tmp.rotation.y = -p.angle - (item.type === 'Window' ? (Math.sign(item.d) * Math.PI) / 2 : 0);
    tmp.updateMatrix();
    return { matrix: tmp.matrix.clone(), position: tmp.position.clone(), group: props.get(item.type) };
  });
  const pieceTypes = new Set(Object.values(fragments).flat());
  const pieces = new Map();
  function batch(key, geometry, mat, n, shadow = false) {
    const mesh = new THREE.InstancedMesh(geometry, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    pieces.set(key, mesh);
  }
  if (city) for (const name of pieceTypes) batch(name, city.meshes[name], city.common, 48, true);
  const object = new THREE.Object3D();
  const trail = tyres(scene);
  const v = V(0, 0, 0);
  function put(type, x, y, z, rx, ry, rz, scale) {
    const mesh = pieces.get(type);
    if (mesh.count >= mesh.instanceMatrix.count) return;
    object.position.set(x, y, z);
    object.rotation.set(rx, ry, rz);
    object.scale.setScalar(scale);
    object.updateMatrix();
    mesh.setMatrixAt(mesh.count++, object.matrix);
  }
  return (race, eye) => {
    const t = race?.time || 0;
    for (const mesh of pieces.values()) mesh.count = 0;
    for (let i = 0; i < propMeshes.length; i++) {
      const o = propMeshes[i];
      if (race && !race.broken.has(i) && eye.distanceToSquared(o.position) < 160 ** 2)
        o.group.add(i, o.matrix);
    }
    for (const group of props.values()) group.finish();
    trail(race);
    let shake = 0;
    for (const hit of race?.hits || []) {
      const { time, energy, i, kind, sign } = hit;
      const types = fragments[kind];
      // Only a player impact shakes the camera. Other cars already emit
      // their own glass and metal in damageEffects.
      if (i && !types) continue;
      const age = Math.max(0, t - time);
      const p = (race.circuit?.road ?? road)(hit.s, hit.d);
      v.set(p.x, p.y, p.z);
      if (eye.distanceToSquared(v) > 128 ** 2) continue;
      if (!i) shake += energy * Math.exp(-age * 8);
      if (!types) continue;
      const count = kind === 'Window' ? 8 : kind === 'Crate' ? 15 : kind === 'Cone' ? 3 : 9;
      const seed = time * 478.41 + i * 41;
      for (let j = 0; j < count; j++) {
        const r = (q) => hash(seed + q * 789.123 + j * 11.12);
        const k = types[j % types.length];
        const launch = 3 + 6 * r(1) + energy * 8;
        const startHeight = kind === 'Window' ? 0.57 + 2.55 * r(4) : 0.56;
        // Вычисляем положение из времени события. Визуальный отскок
        // не влияет на физику машины или результат серверного повтора.
        const first = (launch + Math.sqrt(launch * launch + 2 * 22 * startHeight)) / 22;
        const bounce = Math.max(0, age - first);
        const h =
          age < first
            ? startHeight + launch * age - 11 * age * age
            : Math.max(0, bounce * (launch * 0.36 - 11 * bounce));
        const elapsed = Math.min(age, first + bounce * 0.42);
        const spread = kind === 'Window' ? (r(3) - 0.5) * 5.1 : 0;
        const forward = spread + elapsed * (Math.min(39, hit.v) * (0.46 + r(4) * 0.68) + r(9) * 5);
        const lateral =
          (sign * (kind === 'Window' ? -0.72 : 0.38) + r(5) - 0.5) * (0.5 + elapsed * (5 + 10 * r(2)));
        const x = p.x + forward * p.sin + lateral * p.cos;
        const z = p.z - forward * p.cos + lateral * p.sin;
        const y = p.y + p.slope * forward + h + 0.096;
        const scale =
          Math.min(1, (2.21 - age) * 2.1) * (k === 'Drum' || k === 'Cone' ? 1 : 0.48 + r(9) * 0.74);
        if (scale > 0)
          put(k, x, y, z, elapsed * r(7) * 19, -p.angle + elapsed * r(6) * 10, elapsed * r(5) * 21, scale);
      }
    }
    for (const mesh of pieces.values()) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    return Math.min(0.54, shake);
  };
}

function tyres(scene) {
  const geo = new THREE.BufferGeometry();
  // Every tyre segment is a quad. Keep the same two triangles but write
  // their shared corners once, even when four cars drift at the same time.
  const segments = 4 * 2 * 32;
  const coords = new THREE.BufferAttribute(new Float32Array(segments * 4 * 3), 3);
  coords.setUsage(THREE.DynamicDrawUsage);
  const indices = new Uint16Array(segments * 6);
  for (let j = 0; j < segments; j++) {
    const k = j * 4;
    indices.set([k, k + 2, k + 3, k, k + 3, k + 1], j * 6);
  }
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setAttribute('position', coords);
  const marks = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: 0x101823,
      transparent: true,
      opacity: 0.43,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  marks.frustumCulled = false;
  scene.add(marks);
  let back, track;
  // Две позы на соседних участках следа. Остальные параметры машины
  // (панели, свет, обороты и подвеска передних колёс) тут не нужны.
  const trail = [0, 1].map(() => ({
    x: 0,
    z: 0,
    h: 0,
    air: 0,
    skid: 0,
    floorRL: 0,
    floorRR: 0,
    touchRL: 0,
    touchRR: 0,
  }));
  let n;
  function edge(c, side, sin, cos) {
    const x = side * track;
    const floor = (side < 0 ? c.floorRL : c.floorRR) + 0.029;
    coords.setXYZ(n++, c.x + (x - 0.115) * cos - sin * back, floor, c.z + sin * (x - 0.115) + cos * back);
    coords.setXYZ(n++, c.x + (x + 0.115) * cos - sin * back, floor, c.z + sin * (x + 0.115) + cos * back);
  }
  return (race) => {
    n = 0;
    if (race)
      for (let i = 0; i < 4; i++) {
        [, back, , track] = axles[race.grid[i]];
        let a = race.cars[i];
        for (let j = 1; j <= 32; j++) {
          const b = race.sample(i, race.time - j * 0.04, trail[j & 1]);
          if (a.air < 0.03 && b.air < 0.03 && a.skid > 0.15 && Math.hypot(a.x - b.x, a.z - b.z) > 0.05) {
            const sa = Math.sin(a.h),
              ca = Math.cos(a.h),
              sb = Math.sin(b.h),
              cb = Math.cos(b.h);
            for (let d = -1; d <= 1; d += 2) {
              if (d < 0 ? Math.min(a.touchRL, b.touchRL) < 0.5 : Math.min(a.touchRR, b.touchRR) < 0.5)
                continue;
              edge(a, d, sa, ca);
              edge(b, d, sb, cb);
            }
          }
          a = b;
        }
      }
    marks.visible = n > 0;
    geo.setDrawRange(0, (n / 4) * 6);
    if (n) {
      coords.clearUpdateRanges();
      coords.addUpdateRange(0, n * 3);
      coords.needsUpdate = true;
    }
  };
}
