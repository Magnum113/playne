import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { poolVisibility } from '../src/asphalt.js';
import { readTable } from '../src/baked-data.js';
import { LAP, road } from '../src/circuit.js';
import { tracks } from '../src/gp/tracks.js';
import { lightFormat } from '../src/hdr.js';
import { LEN } from '../src/plan.js';
import { PROBE_WIDTH, PROBE_EDGE, PROBE_COLUMNS, probeCount, probePair } from '../src/probe-layout.js';
import { rivalData, selectDetail } from '../src/rivals.js';
import { vehicles } from '../src/vehicles.js';

const asset = (key) => readFileSync(new URL('../src/assets/' + key, import.meta.url));
const file = (key) => () => ({ default: 'data:application/octet-stream;base64,' + asset(key).toString('base64') });
const routes = [{ key: 'snow', length: LEN }, { key: 'port', length: LAP }, ...tracks];

function dimensions(key) {
  const b = asset(key);
  assert.equal(b.toString('ascii', 8, 12), 'WEBP');
  if (b.toString('ascii', 12, 16) === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  assert.equal(b.toString('ascii', 12, 16), 'VP8 ');
  return [b.readUInt16LE(26) & 16383, b.readUInt16LE(28) & 16383];
}

function model(filename) {
  const b = asset(filename);
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  function visit(i) {
    const node = doc.nodes[i];
    const meshes = (doc.meshes[node.mesh]?.primitives ?? []).map((prim) => ({
      vertices: doc.accessors[prim.attributes.POSITION].count,
      indices: doc.accessors[prim.indices].count,
    }));
    return meshes.concat((node.children ?? []).flatMap(visit));
  }
  return Object.fromEntries(doc.scenes[doc.scene ?? 0].nodes.map((i) => [doc.nodes[i].name, visit(i)]));
}

test('Атлас освещения каждой трассы вмещает весь маршрут и замыкающую строку', () => {
  assert.equal(routes.length, 25);
  for (const { key, length } of routes) {
    const tiles = probeCount(length);
    const height = PROBE_EDGE * Math.ceil(tiles / PROBE_COLUMNS);
    assert.deepEqual(dimensions('light-' + key + '.webp'), [PROBE_WIDTH, height], key);
    assert.ok(height > tiles && length / tiles <= 18, key);
  }
  for (const tag of ['crown', 'needles', 'spruce']) assert.ok(dimensions('stand-' + tag + '.webp')[0] >= 448);
});

test('Отражения непрерывны при старте, переходе через ноль и на последнем метре ралли', () => {
  for (const { key, length } of routes) {
    const n = probeCount(length),
      loop = key !== 'snow';
    const pair = (s) => probePair(s, length, loop, {});
    const step = length / n;
    for (const s of [-length - 1, -1, -1e-14, 0, 1e-13, step, length - 1e-10, length, 2 * length + 10]) {
      const { x, y, z } = pair(s);
      assert.ok(x >= 0 && x < n && y >= 0 && y < n && z >= 0 && z <= 1, key + ' ' + s);
    }
    if (loop) {
      assert.deepEqual(pair(0), pair(length));
      const prev = pair(-step / 2);
      assert.equal(prev.x, n - 1);
      assert.equal(prev.y, 0);
      assert.ok(Math.abs(prev.z - 0.5) < 1e-10);
    } else {
      assert.deepEqual(pair(-20), pair(0));
      assert.deepEqual(pair(length + 4), { x: n - 1, y: n - 1, z: 0 });
    }
  }
});

test('Запечённое затенение совпадает с вершинами и порядком примитивов в GLB', async () => {
  const { index, values } = await readTable(file('shade.bin'));
  const sources = [
    'gp26.glb',
    'car.glb',
    'rally-lod.glb',
    'gp-tracks.glb',
    'harbor.glb',
    ...vehicles.slice(1).map(({ key }) => 'gt-' + key + '.glb'),
  ];
  assert.deepEqual(Object.keys(index).sort(), sources.sort());
  let end = 0;
  for (const [name, parts] of Object.entries(index)) {
    const meshes = model(name);
    let useful = false;
    for (const [key, primitives] of Object.entries(parts)) {
      assert.equal(meshes[key].length, primitives.length, key);
      for (const [i, [start, n]] of primitives.entries()) {
        assert.equal(start, end);
        assert.equal(n, meshes[key][i].vertices, name + ' ' + key);
        useful ||= values.subarray(start, start + n).some((v) => v > 0);
        end += n;
      }
    }
    assert.ok(useful, name);
  }
  assert.equal(end, values.length);
  assert.equal(await readTable(null), undefined);
  assert.equal(await readTable(() => ({ default: './missing.bin' })), undefined);
});

test('Дальние колёса и кузова ссылаются только на вершины своей модели', async () => {
  const archive = file('rivals.bin');
  for (const { key } of vehicles.slice(1)) {
    const shapes = await rivalData(key, archive);
    assert.equal(typeof shapes, 'function');
    let full = 0,
      far = 0;
    for (const [name, list] of Object.entries(model('gt-' + key + '.glb'))) {
      for (const [i, { vertices, indices }] of list.entries()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * vertices), 3));
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
        const lod = shapes(name, i, g);
        if (lod) {
          assert.equal(lod.attributes.position, g.attributes.position);
          assert.equal(lod.index.count % 3, 0);
          assert.ok(lod.index.array.every((v) => v < vertices));
          assert.equal(shapes(name, i, g), lod);
        }
        full += indices;
        far += lod?.index.count ?? indices;
      }
    }
    assert.ok(far < full * 0.7, key);
  }
});

test('Сетка соперника не меняется туда и обратно при небольшом колебании дистанции', () => {
  const root = new THREE.Group(),
    mesh = new THREE.Mesh(),
    stud = new THREE.Mesh();
  const full = mesh.geometry,
    reduced = new THREE.BufferGeometry();
  const choose = selectDetail(root, [[mesh, full, reduced]], [stud]);
  for (const [z, far] of [
    [0, false],
    [22, false],
    [25, true],
    [21, true],
    [20, true],
    [18, false],
  ]) {
    root.matrix.makeTranslation(0, 0, z);
    choose(new THREE.Vector3(), 21);
    assert.equal(mesh.geometry, far ? reduced : full);
    assert.equal(stud.visible, !far);
  }
});

test('Второй вид нужен только для видимой воды, в сухом тоннеле его нет', () => {
  const check = poolVisibility();
  const visible = { intersectsSphere: () => true };
  const at = (s) => {
    const p = road(s);
    return new THREE.Vector3(p.x, p.y + 2, p.z);
  };
  for (const s of [-5, 0, 200, 1295, LAP + 4]) assert.equal(check(at(s), visible), 1);
  assert.equal(check(at(617), visible), 0);
  assert.equal(check(at(1295), { intersectsSphere: () => false }), 0);
});

test('Без полного EXT_color_buffer_float сохраняется совместимый HDR-формат', () => {
  const renderer = (ext) => ({ extensions: { has: (name) => name === ext } });
  assert.equal(lightFormat(renderer('EXT_color_buffer_float')).type, THREE.UnsignedInt101111Type);
  assert.equal(lightFormat(renderer('EXT_color_buffer_half_float')).type, THREE.HalfFloatType);
});
