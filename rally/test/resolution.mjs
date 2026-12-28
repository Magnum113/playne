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

test('Серия пропусков кадров при ударе не сбрасывает чёткость на несколько секунд', () => {
  for (const touch of [false, true]) {
    for (const start of [0, 0.3, 0.6, 0.8]) {
      const scale = resolution(touch),
        max = scale.pixels;
      run(scale, start, 60);
      for (const dt of [0.1332, 0.0334, 0.05, 0.0333]) scale.sample(dt, 3000000);
      run(scale, 2, 60);
      assert.equal(scale.pixels, max);
    }
  }
});

test('Если плавность уже восстановилась к моменту замера, не пересоздаём буферы', () => {
  const scale = resolution(true),
    max = scale.pixels;
  run(scale, 0.5, 30);
  run(scale, 1, 60);
  assert.equal(scale.pixels, max);
});

test('Повторяющиеся пропуски учитываем, пауза сбрасывает историю', () => {
  function uneven(scale) {
    // В среднем 45 кадров/с, один медленный кадр из девяти.
    for (let n = 0; n < 5; n++) {
      run(scale, 8 / 60, 60);
      scale.sample(1 / 15, 3000000);
    }
  }
  for (const touch of [true, false]) {
    const scale = resolution(touch),
      max = scale.pixels;
    uneven(scale);
    assert.equal(scale.pixels, max);
    scale.reset();
    uneven(scale);
    assert.equal(scale.pixels, max);
    uneven(scale);
    assert.ok(scale.pixels < max);
  }
});

test('При устойчивой нагрузке на телефоне сохраняем скорость адаптации и возвращаемся к полному размеру', () => {
  for (const hz of [30, 45]) {
    const scale = resolution(true),
      max = scale.pixels;
    run(scale, 1, hz);
    assert.equal(scale.pixels, max * (hz === 30 ? 0.68 : 0.82));
    run(scale, 8, 60);
    if (hz === 45) assert.equal(scale.pixels, max);
    else assert.ok(scale.pixels > max * 0.68 && scale.pixels < max);
  }
});
