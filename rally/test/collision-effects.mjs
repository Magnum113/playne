import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { warmContacts } from '../src/tyres.js';
import { ManualRace } from '../src/manual.js';
import { track } from '../src/route-motion.js';
import { hash } from '../src/course.js';
import { debrisRig } from '../src/debris-rig.js';
import { panelMeshes } from '../src/panel-batch.js';
import { SprayBuffer, stride } from '../src/spray-order.js';
import { snowBursts } from '../src/snow-bursts.js';
import { trajectories } from '../src/gp/trajectories.js';
import { cloudShape } from '../src/cloud-shape.js';
import { bins, vehicleCoverage } from '../src/vehicle-coverage.js';

test('Подготовка контактов не влияет на столкновение четырёх машин', () => {
  function pileup() {
    const race = new ManualRace(true, 2, 'contact');
    race.cars.forEach((car, i) => {
      const s = 58 + i * 5.87,
        d = [0, 0.21, -0.08, 0.31][i],
        v = 44 - i * 11;
      const p = track(true, s, d);
      Object.assign(car, {
        s,
        d,
        v,
        forward: v,
        h: p.angle,
        x: p.x,
        z: p.z,
        y: p.y,
        gy: p.y,
        vx: p.sin * v,
        vz: -p.cos * v,
      });
      race.rigs[i].reset(car);
      race.sync(i);
    });
    for (let i = 0; i < 120; i++) race.tick({ gas: 1 });
    assert.equal(new Set(race.events.filter((e) => e.kind === 'Car').map((e) => e.i)).size, 4);
    return { hits: race.events, cars: race.cars };
  }
  const reference = pileup();
  warmContacts();
  warmContacts();
  assert.deepEqual(pileup(), reference);
});

test('После стены, сна и повторного запуска деталь летит как новая', () => {
  for (const wing of [false, true])
    for (const snow of [false, true]) {
      const shape = new THREE.BoxGeometry(1.95, wing ? 0.19 : 0.51, wing ? 0.53 : 0.29);
      const make = () => debrisRig(new THREE.Mesh(shape), wing, snow);
      const reused = make();
      const offset = new THREE.Vector3(0, wing ? 1.12 : 0.45, wing ? 2.12 : -2.1);
      for (let i = 0; i < 4; i++) {
        const wall = i % 2 ? null : { x: 154, y: 12, z: 777, angle: -0.13 };
        const h = {
          originX: 152.9,
          y: 12.06,
          originZ: 777,
          h: 0.17 * i,
          p: 0.03 * i,
          q: 0.04,
          sign: i % 2 ? -1 : 1,
          vx: i * 3,
          vz: -35,
        };
        const fresh = make();
        for (const rig of [fresh, reused]) rig.launch(h, offset, wall);
        for (const t of [0, 0.025, 0.113, 0.62, 1.63, 2.1, 2.23]) {
          for (const rig of [fresh, reused]) rig.step(t);
          const a = reused.object,
            b = fresh.object;
          assert.ok(a.position.distanceTo(b.position) < 1e-10);
          assert.deepEqual(a.quaternion.toArray(), b.quaternion.toArray());
          assert.deepEqual(a.scale.toArray(), b.scale.toArray());
        }
      }
    }
});

test('Бампер сохраняет треугольники, цвет, шероховатость, металл и наклейку', () => {
  const solid = [0, 1].map((i) => ({
    geometry: new THREE.BoxGeometry(1 + i, 0.2, 0.3).translate(i, 0, 0),
    material: new THREE.MeshStandardMaterial({
      color: i ? 0x234567 : 0xabcdef,
      roughness: 0.2 + i * 0.5,
      metalness: i * 0.65,
      side: THREE.DoubleSide,
    }),
  }));
  const decal = {
    geometry: new THREE.PlaneGeometry(),
    material: new THREE.MeshStandardMaterial({ map: new THREE.Texture() }),
  };
  const parts = panelMeshes([solid[0], decal, solid[1]]);
  assert.equal(parts.length, 2);
  assert.equal(parts[1], decal);
  const { geometry: g, packed } = parts[0];
  assert.ok(packed);
  assert.equal(
    g.index.count,
    solid.reduce((n, x) => n + x.geometry.index.count, 0),
  );
  let offset = 0;
  for (const { geometry, material } of solid) {
    for (let k = 0; k < geometry.attributes.position.count; k++) {
      const i = k + offset;
      for (const name of ['position', 'normal'])
        for (const axis of ['getX', 'getY', 'getZ'])
          assert.equal(g.attributes[name][axis](i), geometry.attributes[name][axis](k));
      assert.equal(g.attributes.finishRM.getX(i), Math.fround(material.roughness));
      assert.equal(g.attributes.finishRM.getY(i), Math.fround(material.metalness));
      assert.equal(g.attributes.color.getX(i), Math.fround(material.color.r));
    }
    offset += geometry.attributes.position.count;
  }
});

test('Прозрачные частицы сортируются точно и стабильно при совпадении расстояний и переполнении', () => {
  const buffer = new SprayBuffer(8);
  for (const distances of [
    [],
    [42],
    [3, 1, 1, 3],
    Array.from({ length: 5040 }, (_, i) => 200 + 1e-10 * i),
    Array.from({ length: 12039 }, (_, i) => Math.floor(hash(i) * 250000) / 7),
    Array.from({ length: 65537 }, (_, i) => i % 100),
  ]) {
    buffer.length = 0;
    distances.forEach((d, i) => buffer.add(d, { x: i, y: 1, z: 2 }, 3, 4, 5, 6, 7, 8, 9, 10));
    const expected = distances.map((d, i) => i).sort((a, b) => distances[b] - distances[a]);
    assert.deepEqual([...buffer.order()], expected);
    const target = new Float32Array(199 * stride);
    const n = buffer.write(target);
    assert.equal(n, Math.min(199, expected.length));
    for (let i = 0; i < n; i++) {
      assert.equal(target[stride * i], expected[expected.length - n + i]);
      assert.deepEqual([...target.slice(stride * i + 1, stride * (i + 1))], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
  }
});

test('Шлейф после удара совпадает при приближении камеры, повторе и смене заезда', () => {
  const bursts = snowBursts();
  const event = [23.62, 2, 12],
    q = { x: 2, z: -300, h: 0.34, v: 28, gy: 0.3 };
  function show(cache, event, age, far, reset = false) {
    const out = [];
    const time = event[0] + age;
    cache.begin(time, reset);
    cache.emit(event, q, [1.27, 1.23, 0.805, 0.805], {}, time, 0.32, far, (_, flake, burst) => {
      assert.equal(burst, true);
      assert.equal(flake.birth, event[0]);
      assert.ok(flake.life >= age);
      out.push({ ...flake });
    });
    return out;
  }
  const a = show(bursts, event, 0.023, 4);
  assert.equal(a.length, 72);
  for (const [age, far] of [
    [0.06, 1],
    [0.12, 3],
    [0.35, 1.4],
    [0.86, 1],
    [1.2, 1],
  ]) {
    assert.deepEqual(show(bursts, event, age, far), show(snowBursts(), event, age, far));
  }
  assert.deepEqual(show(bursts, event, 0.023, 4, true), a);
  const next = [24.74, 0, 4];
  assert.deepEqual(show(bursts, next, 0.14, 1, true), show(snowBursts(), next, 0.14, 1));
});

test('При повторном использовании траектории обломков и искр зависят только от нового контакта', () => {
  const pool = trajectories();
  for (let i = 0; i < 7; i++) {
    const event = {
      s: i * 4,
      v: 69 - i * 3,
      side: i % 2 ? 1 : -1,
      impact: i * 7 + 1,
      location: i % 2 ? 'rear' : 'front',
      skid: i % 3 === 0,
      pose: { x: 1, y: 0, z: 100, h: 0.2, grade: 0.01 },
    };
    const path = pool.get(event);
    assert.equal(pool.get(event), path);
    const fresh = trajectories().get({ ...event, path: null });
    assert.equal(path.count, event.skid ? 0 : Math.floor(2 + event.impact * 0.63));
    for (const [k, n] of [
      ['sparks', 5 * path.n],
      ['chips', 5 * path.count],
    ])
      assert.deepEqual(path[k].subarray(0, n), fresh[k].subarray(0, n));
    pool.release(event);
    assert.equal(event.path, null);
  }
});

test('Геометрия дыма закрывает круг и всю область линейной фильтрации', () => {
  const shape = cloudShape(),
    pos = shape.attributes.position;
  let area = 0;
  for (let i = 0; i < pos.count; i++) {
    const j = (i + 1) % pos.count;
    const dx = pos.getX(j) - pos.getX(i),
      dy = pos.getY(j) - pos.getY(i);
    const cross = pos.getX(i) * pos.getY(j) - pos.getX(j) * pos.getY(i);
    const distance = cross / Math.hypot(dx, dy);
    if (dx && dy) assert.ok(distance > 0.5 + Math.SQRT2 / 64);
    else assert.equal(distance, 0.5);
    area += cross * 0.5;
  }
  assert.ok(area > 0.85 && area < 0.87);
});

test('Предварительный отбор в экранных ячейках сохраняет все болиды, тени шин и машину безопасности', () => {
  const project = vehicleCoverage();
  const vp = new THREE.Matrix4(),
    clip = new THREE.Vector4();
  const cars = Array.from({ length: 12 }, () => new THREE.Matrix4());
  const bounds = cars.map((_, i) => new THREE.Vector2(i % 2 ? 1.03 : 0.965, i % 2 ? 2.74 : 2.05));
  let seed = 420;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  let checked = 0;
  for (const aspect of [390 / 844, 844 / 390, 1, 16 / 9]) {
    const camera = new THREE.PerspectiveCamera(54, aspect, 0.15, 14000);
    camera.position.set(1230, 22, -2040);
    camera.rotation.set(-0.15, 1.9, -0.13, 'YXZ');
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (let n = 0; n < 40; n++) {
      for (const car of cars) {
        car.makeRotationFromEuler(new THREE.Euler(random() - 0.5, random() * 6.28, random() - 0.5));
        car.setPosition((random() - 0.5) * 16, (random() - 0.5) * 6, 3 - random() * 123);
        car.premultiply(camera.matrixWorld);
      }
      const masks = project(
        vp,
        cars.map((m) => m.clone().invert()),
        bounds,
        true,
      );
      cars.forEach((car, i) => {
        const local = vp.clone().multiply(car);
        for (let k = 0; k < 32; k++) {
          const x = k < 8 ? (k & 1 ? 1.54 : -1.54) : random() * 3.08 - 1.54;
          const y = k < 8 ? (k & 2 ? 1.95 : -0.38) : random() * 2.33 - 0.38;
          const z = k < 8 ? (k & 4 ? 3.15 : -3.15) : random() * 6.3 - 3.15;
          clip.set(x, y, z, 1).applyMatrix4(local);
          if (clip.w < camera.near || Math.abs(clip.x) >= clip.w || Math.abs(clip.y) >= clip.w) continue;
          const col = Math.floor((clip.x / clip.w + 1) * bins * 0.5);
          const row = Math.floor((clip.y / clip.w + 1) * bins * 0.5);
          assert.ok(masks[2 * col] & masks[2 * row + 1] & (1 << i));
          checked++;
        }
      });
    }
  }
  assert.ok(checked > 40000);
  const inverse = new THREE.Matrix4();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 14000);
  const map = () => project(camera.projectionMatrix, [inverse], bounds, true);
  const masks = map();
  assert.ok(masks.every((x) => x === 1));
  inverse.makeTranslation(0, 0, -12);
  assert.equal(map(), masks);
  assert.ok(masks.every((x) => x === 0));
  inverse.makeTranslation(0, 0, 45);
  assert.ok(map().some((x) => x === 1) && masks.some((x) => x === 0));
});
