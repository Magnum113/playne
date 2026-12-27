import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { grainHeight, moisture, tarmac } from '../src/asphalt.js';
import { road, LAP } from '../src/circuit.js';

function wetFraction(from, to) {
  let total = 0,
    wet = 0;
  for (let s = from; s < to; s++)
    for (let d = -6; d <= 6; d += 0.3) {
      const m = moisture(s, d);
      assert.ok(m >= 0 && m <= 1);
      total++;
      if (m > 0.45) wet++;
    }
  return wet / total;
}

test('Вода на набережной, сухой тоннель и одинаковая карта на двух кругах', () => {
  const quay = wetFraction(1200, 1400);
  assert.ok(quay > 0.51 && quay < 0.92);
  assert.ok(wetFraction(780, 1160) < quay * 0.55);
  assert.equal(wetFraction(609, 700), 0);
  for (let d = -7; d <= 7; d += 0.25) {
    for (let s = -32; s < LAP; s += 5.25) assert.ok(Math.abs(moisture(s, d) - moisture(s + LAP, d)) < 1e-8);
    for (let s of [LAP - 200, LAP])
      assert.ok(Math.abs(moisture(s - 0.0001, d) - moisture(s + 0.0001, d)) < 0.001);
  }
});

test('Каждые 40 м асфальта стыкуются на поворотах, мосту и финише независимо от детализации', () => {
  const { strip, focus } = tarmac(new THREE.MeshBasicMaterial());
  assert.equal(strip.children.length, LAP / 40);
  const eye = new THREE.Vector3();
  for (let k = 0; k < strip.children.length; k++) {
    const current = strip.children[k],
      g = current.geometry;
    const next = strip.children[(k + 1) % strip.children.length].geometry;
    const { position: p, uv, finish, normal } = g.attributes;
    const cols = p.count / 101;
    assert.equal(cols, Math.round(cols));
    for (let x = 0; x < cols; x++) {
      const a = p.count - cols + x;
      for (let j = 0; j < 3; j++)
        assert.equal(p.getComponent(a, j), next.attributes.position.getComponent(x, j));
      assert.equal(finish.getX(a), next.attributes.finish.getX(x));
      assert.equal(uv.getY(a), 40 * (k + 1));
      if (x && Math.abs(uv.getX(x - 1)) <= 6 && Math.abs(uv.getX(x)) <= 6)
        assert.ok(Math.abs(uv.getX(x) - uv.getX(x - 1) - 0.15) < 1e-5);
    }
    for (let j = 0; j <= 100; j += 5) {
      const s = k * 40 + j * 0.4;
      for (let x = 0; x < cols; x += 4) {
        const i = j * cols + x;
        const d = uv.getX(i),
          base = road(s, d);
        const delta = p.getY(i) - base.y;
        assert.ok(Math.abs(delta) < 0.024);
        assert.ok(Math.abs(delta - grainHeight(base.x, base.z, d, moisture(s, d))) < 1e-5);
        assert.ok(normal.getY(i) > 0.94);
      }
    }
    focus(eye.copy(g.boundingSphere.center));
    assert.equal(g.index.count, (cols - 1) * 100 * 6);
    focus(eye.addScalar(110));
    assert.equal(g.index.count, (cols - 1) * 13 * 6);
    const end = g.index.array.slice(-6 * (cols - 1));
    for (let i = p.count - cols; i < p.count; i++) assert.ok(end.includes(i));
  }
  focus(eye.set(9000, 9000, 9000));
  assert.equal(
    strip.children.some((c) => c.visible),
    false,
  );
});
