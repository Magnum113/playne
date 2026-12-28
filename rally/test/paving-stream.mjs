import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tracks, outerBarrier, point, roadHeight } from '../src/gp/tracks.js';
import { venues } from '../src/gp/venues.js';
import { paving } from '../src/gp/paving.js';
import { terrain } from '../src/world.js';
import { roadX, zone } from '../src/course.js';
import { Z } from '../src/plan.js';

test('У секций перевала общие координаты и отдельные маски льда только там, где он есть', () => {
  const mountain = terrain();
  const strips = new Map(),
    storage = new Set();
  for (const mesh of mountain.children) {
    const { attributes, index } = mesh.geometry;
    const { position, dd, iz, crest } = attributes;
    for (const attribute of [index, ...Object.values(attributes)]) storage.add(attribute.array);
    if (!position.isInterleavedBufferAttribute) continue; // Combined distant mesh.
    assert.equal(position.data, crest.data);
    assert.ok(index.array instanceof Uint16Array);
    const n = position.count;
    if (!strips.has(n)) {
      strips.set(n, { dd, dry: new Set(), ice: new Set() });
      assert.ok(index.array.every((i) => i < n));
    }
    const group = strips.get(n);
    assert.equal(dd, group.dd);
    const frozen = iz.array.some((value) => value > 0);
    (frozen ? group.ice : group.dry).add(iz);
    for (let k = 0; k < n; k += 47) {
      const s = -position.getZ(k);
      assert.ok(Math.abs(iz.getX(k) - zone(s, Z.ice, 12)) < 0.00001);
      assert.ok(Math.abs(position.getX(k) - dd.getX(k) - roadX(s)) < 0.0001);
    }
  }
  assert.equal(strips.size, 2);
  for (const { dry, ice } of strips.values()) {
    assert.equal(dry.size, 1);
    assert.ok(ice.size > 0);
  }
  assert.ok([...storage].reduce((sum, buffer) => sum + buffer.byteLength, 0) < 31 * 1024 ** 2);
});

test('Высота отскока обломков совпадает с профилем всех автодромов, включая стык кругов', () => {
  for (const track of tracks) {
    for (let s = -21.15; s <= track.length + 24; s += 1.83) {
      assert.equal(roadHeight(track, s), point(track, s).y);
    }
    for (const s of [-track.length, 0, track.length, 2 * track.length]) {
      assert.equal(roadHeight(track, s), point(track, s).y);
    }
  }
});

for (const mobile of [true, false]) {
  test(
    'Полотно ' + (mobile ? 'на телефоне' : 'на компьютере') + ' готовится частями без изменения геометрии',
    () => {
      const track = tracks.find((t) => t.key === 'suzuka');
      let sides = 0;
      function build() {
        return paving(
          track,
          venues[track.key],
          (s, side) => {
            sides++;
            return outerBarrier(track, s, side);
          },
          new THREE.Group(),
          new THREE.MeshStandardMaterial(),
          mobile,
        );
      }
      const road = build();
      const compare = build();
      // Complete the preview from the starting grid. At racing speed the next
      // 40m should have time to arrive without rebuilding 101 rows at once.
      road.update(0);
      for (let i = 0; i < 16; i++) road.prepare();
      let work = 0;
      for (let s = 0; s < 400; s += 2.5) {
        sides = 0;
        if (s % 10 === 0) road.update(s);
        road.prepare();
        work += sides;
        assert.ok(sides <= 16, 'За один кадр рассчитано слишком много строк');
      }
      assert.ok(work > 1500);
      // A replay seek, backward movement, pit approach and crossing the seam
      // must all select the same completed grids as a cold camera jump.
      for (const s of [390, 2830, 2827.5, 2680, -180, -12, track.length - 1, 0.1]) {
        road.update(s);
        compare.update(s + 625);
        compare.update(s);
        for (let i = 0; i < road.meshes.length; i++) {
          const a = road.meshes[i],
            b = compare.meshes[i];
          assert.equal(a.visible, b.visible);
          assert.equal(a.geometry.index.count, b.geometry.index.count);
          if (a.geometry.attributes.position.count < 1000) continue;
          assert.deepEqual(a.geometry.boundingSphere, b.geometry.boundingSphere);
          assert.deepEqual(a.geometry.index.array, b.geometry.index.array);
          assert.deepEqual(
            a.geometry.attributes.position.data.array,
            b.geometry.attributes.position.data.array,
          );
        }
      }
      road.dispose();
      compare.dispose();
    },
  );
}
