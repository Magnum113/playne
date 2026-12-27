import test from 'node:test';
import assert from 'node:assert/strict';
import { resolution } from '../src/resolution.js';

function run(scale, seconds, hz, pixels = 3000000) {
  for (let i = 0; i < seconds * hz; i++) scale.sample(1 / hz, pixels);
}

test('Стабильный FPS и одиночная задержка не пересоздают буферы кадра', () => {
  for (const touch of [false, true]) {
    const scale = resolution(touch),
      atStart = scale.pixels;
    run(scale, 12, 60);
    scale.sample(0.25, 3000000);
    run(scale, 1, 60);
    run(scale, 8, 120);
    assert.equal(scale.pixels, atStart);
  }
});

test('При просадке снижаем разрешение за секунду, после восстановления повышаем постепенно', () => {
  const scale = resolution(false),
    max = scale.pixels;
  run(scale, 1, 45);
  assert.ok(scale.pixels < max && scale.pixels > max * 0.75);
  run(scale, 8, 28);
  assert.equal(scale.pixels, 410000);
  scale.reset();
  run(scale, 5, 60);
  assert.equal(scale.pixels, 410000);
  run(scale, 2, 60);
  assert.ok(scale.pixels > 410000 && scale.pixels < max);
  run(scale, 80, 60);
  assert.equal(scale.pixels, max);
});
