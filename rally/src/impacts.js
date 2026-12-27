import * as THREE from 'three';
import { road, obstacles } from './circuit.js';
import { V, hash } from './world.js';
import { crash } from './audio.js';
import { axles } from './tyres.js';

const fragments = {
  Crate: ['Plank', 'Plank', 'Plank', 'Slat'],
  Cone: ['Cone', 'Marker'],
  Drum: ['Drum', 'Panel', 'Steel'],
  Board: ['Slat', 'Marker', 'Steel'],
  Sign: ['Panel', 'Slat', 'Steel'],
  Wall: ['Steel', 'Slat'],
  Car: ['Steel', 'Marker'],
  Window: ['Shard', 'Shard', 'Slat', 'Shard', 'Marker', 'Shard'],
};

export function impacts(scene, city) {
  const propMeshes = obstacles.map((item) => {
    const mesh = new THREE.Mesh(city.meshes[item.type], city.common);
    const p = road(item.s, item.d);
    mesh.position.set(p.x, p.y + 0.024, p.z);
    mesh.rotation.y = -p.angle - (item.type === 'Window' ? (Math.sign(item.d) * Math.PI) / 2 : 0);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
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
  const glass = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    color: new THREE.Color(2.4, 2.4, 2.5),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  for (const name of pieceTypes)
    batch(name, city.meshes[name], name === 'Shard' ? glass : city.common, 48, name !== 'Shard');
  batch(
    'spark',
    new THREE.BoxGeometry(0.033, 0.035, 0.28),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 4.35, 0.42) }),
    246,
  );
  const object = new THREE.Object3D();
  const wings = new Map();
  let active, seen;
  // Пыль и скольжение на асфальте.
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
  return (race, cars, eye) => {
    const t = race?.time || 0;
    if (active !== race) {
      active = race;
      seen = new WeakSet();
      for (const wing of wings.values()) scene.remove(wing);
      wings.clear();
    }
    for (const mesh of pieces.values()) mesh.count = 0;
    for (const wing of wings.values()) wing.visible = false;
    for (let i = 0; i < propMeshes.length; i++) {
      const o = propMeshes[i];
      o.visible = !!race && !race.broken.has(i) && eye.distanceToSquared(o.position) < 160 ** 2;
    }
    trail(race);
    let shake = 0;
    for (const hit of race?.hits || []) {
      const { time, energy, i, kind, sign } = hit;
      const age = Math.max(0, t - time);
      const p = road(hit.s, hit.d);
      v.set(p.x, p.y, p.z);
      if (eye.distanceToSquared(v) > 128 ** 2) continue;
      if (!i) {
        shake += energy * Math.exp(-age * 8);
        if (!seen.has(hit)) {
          seen.add(hit);
          if (age < 0.21) crash(energy);
        }
      }
      const types = fragments[kind];
      const solid = kind === 'Wall' || kind === 'Car';
      const count = solid ? 4 : kind === 'Window' ? 44 : kind === 'Crate' ? 15 : kind === 'Cone' ? 3 : 9;
      const scatter = solid ? 25 : kind === 'Cone' ? 0 : 11;
      const seed = time * 478.41 + i * 41;
      for (let j = 0; j < count + scatter; j++) {
        const r = (q) => hash(seed + q * 789.123 + j * 11.12);
        const spark = j >= count;
        if (spark && age > 0.58) break;
        const k = spark ? 'spark' : types[j % types.length];
        const launch = 3 + 6 * r(1) + energy * 8;
        const startHeight = solid ? 0.36 : kind === 'Window' ? 0.57 + 2.55 * r(4) : 0.56;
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
          (sign * (solid || kind === 'Window' ? -0.72 : 0.38) + r(5) - 0.5) *
          (0.5 + elapsed * (5 + 10 * r(2)));
        const x = p.x + forward * p.sin + lateral * p.cos;
        const z = p.z - forward * p.cos + lateral * p.sin;
        const y = p.y + p.slope * forward + h + 0.096;
        const scale = spark
          ? (1 - age / 0.58) * (0.65 + 1.45 * r(8))
          : Math.min(1, (2.21 - age) * 2.1) * (k === 'Drum' || k === 'Cone' ? 1 : 0.48 + r(9) * 0.74);
        if (scale > 0)
          put(k, x, y, z, elapsed * r(7) * 19, -p.angle + elapsed * r(6) * 10, elapsed * r(5) * 21, scale);
      }
      if (hit.detached && cars[i].wing) {
        if (!wings.has(i)) {
          const wing = cars[i].wing.clone(true);
          scene.add(wing);
          wings.set(i, wing);
        }
        const wing = wings.get(i);
        const f = hit.v * 0.32 * age;
        wing.visible = age < 1.6;
        wing.position.set(
          p.x + p.sin * f + p.cos * age * 3 * sign,
          p.y + Math.max(0.15, 1 + age * 7 - 7 * age * age),
          p.z - p.cos * f,
        );
        wing.rotation.set(age * 9, -p.angle + age * 5, age * 3);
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
  const smoke = tyreSmoke(scene);
  const geo = new THREE.BufferGeometry();
  const coords = new THREE.BufferAttribute(new Float32Array(4 * 2 * 32 * 6 * 3), 3);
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
  return (race) => {
    smoke(race);
    let n = 0;
    const point = (c, side, edge) => {
      const x = side * track + edge * 0.115;
      coords.setXYZ(
        n++,
        c.x + x * Math.cos(c.h) - Math.sin(c.h) * back,
        c.gy + 0.035 - back * (c.p - c.pitch),
        c.z + Math.sin(c.h) * x + Math.cos(c.h) * back,
      );
    };
    if (race)
      for (let i = 0; i < 4; i++) {
        [, back, , track] = axles[race.grid[i]];
        let a = race.cars[i];
        for (let j = 1; j <= 32; j++) {
          const b = race.sample(i, race.time - j * 0.04);
          if (a.skid > 0.15 && Math.hypot(a.x - b.x, a.z - b.z) > 0.05) {
            for (const d of [-1, 1]) {
              point(a, d, -1);
              point(b, d, -1);
              point(b, d, 1);
              point(a, d, -1);
              point(b, d, 1);
              point(a, d, 1);
            }
          }
          a = b;
        }
      }
    marks.visible = n > 0;
    geo.setDrawRange(0, n);
    if (n) coords.needsUpdate = true;
  };
}

// Облака вырастают из пятна контакта задних шин. Фиксированная частота
// эмиссии сохраняет плотность и при смене частоты кадров.
function tyreSmoke(scene) {
  const rate = 72,
    lifetime = 1.1,
    slots = Math.ceil(rate * lifetime);
  const N = 4 * 2 * slots;
  const geo = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  geo.setIndex(plane.index);
  geo.setAttribute('position', plane.attributes.position);
  const center = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  geo.setAttribute('bubble', center);
  geo.setAttribute('strength', opacity);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
    attribute vec4 bubble;
    attribute float strength;
    varying vec2 offset;
    varying float density;
    void main() {
      offset=position.xy*2.;
      density=strength;
      vec4 c=modelViewMatrix*vec4(bubble.xyz,1.);
      gl_Position=projectionMatrix*(c+vec4(position.xy*bubble.w,0.,0.));
    }`,
      fragmentShader: `
    varying vec2 offset;
    varying float density;
    void main(){
      float r=dot(offset,offset);
      float billow=sin(offset.x*7.+offset.y*4.)*cos(offset.y*9.-offset.x*4.);
      float a=pow(max(0.,1.-r),1.85)*(.9+.1*billow);
      gl_FragColor=vec4(vec3(.76,.815,.9)*(1.-.24*r+.07*billow),density*a);
    }`,
    }),
  );
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (race) => {
    let count = 0;
    if (race) {
      const now = race.time,
        start = Math.floor(now * rate);
      for (let i = 0; i < 4; i++) {
        const [, back, , span] = axles[race.grid[i]];
        for (let n = start; n > start - slots && n > 0; n--) {
          const t = n / rate,
            age = now - t;
          const c = race.sample(i, t);
          if (c.skid < 0.11 || c.v < 7 || c.air > 0.04 || (race.times[i] !== null && t > race.times[i]))
            continue;
          for (const side of [-1, 1]) {
            const seed = i * 67 + n * 5 + side;
            const x = side * span + (hash(seed) - 0.5) * (0.19 + age * 1.35);
            const z = back + 0.21 + age * (1.4 + hash(seed + 27));
            // У земли дым тянется за шиной, затем замедляется и поднимается.
            const carried = 0.137 * (1 - Math.exp(-age * 3.1));
            center.setXYZW(
              count,
              c.x + Math.cos(c.h) * x - Math.sin(c.h) * z + c.vx * carried,
              c.gy + 0.145 + age * (0.93 + 0.8 * hash(seed + 1)),
              c.z + Math.sin(c.h) * x + Math.cos(c.h) * z + c.vz * carried,
              0.75 + age * (3.28 + hash(seed + 5)),
            );
            opacity.setX(
              count++,
              c.skid * (0.36 + 0.24 * hash(seed + 2)) * Math.max(0, 1 - age / lifetime) ** 2,
            );
          }
        }
      }
    }
    geo.instanceCount = count;
    mesh.visible = !!count;
    if (count) {
      center.needsUpdate = true;
      opacity.needsUpdate = true;
    }
  };
}
