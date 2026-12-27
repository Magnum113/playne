import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { axes } from '../src/controller.js';
import { ManualRace } from '../src/manual.js';
import { recorder, reader, recordingTicks, validRecording, MAX_TICKS } from '../src/recording.js';
import { verifyRun, CITY_CONTACT, SNOW_CONTACT } from '../src/replay.js';

test('Оси джойстика независимы, в центре нет дрожания, диагональ даёт полный газ', () => {
  assert.deepEqual(axes(-0.09, 0.02), { steer: 0, gas: 0 });
  assert.deepEqual(axes(0.06, 0.88), { steer: 0, gas: 1 });
  assert.deepEqual(axes(-0.75, 0.68), { steer: -1, gas: 1 });
  assert.deepEqual(axes(1.3, -0.5), { steer: 1, gas: 0 });
  const light = axes(0.37, 0.4);
  assert.ok(light.steer > 0 && light.steer < 0.4 && light.gas > 0.4 && light.gas < 0.6);
  assert.equal(axes(-0.37, 0.4).steer, -light.steer);
});

test('Ручная коробка держит ступень, режет тягу, блокирует перекрут и сбрасывается при возврате', () => {
  const race = new ManualRace(true, 1, 'contact', { manual: true });
  const car = race.cars[0];
  const drive = (ticks, shift = 0, brake = false) => {
    for (let i = 0; i < ticks; i++) race.tick({ gas: !brake, brake, shift: i ? 0 : shift });
  };
  drive(300);
  assert.equal(car.g, 0);
  assert.ok(car.forward > 12 && car.forward < 14);
  drive(1, 1);
  assert.equal(car.g, 1);
  drive(1, 1);
  assert.equal(car.g, 1);
  drive(100);
  assert.ok(car.forward > 18);
  drive(1, -1);
  assert.equal(car.g, 1);
  assert.ok(car.overrev > 0);
  drive(86, 0, true);
  drive(1, -1, true);
  assert.equal(car.g, 0);
  drive(40);
  drive(1, 1);
  race.recover();
  assert.equal(car.g, 0);
  assert.equal(car.shiftTime, 0);
});

test('Запись всех положений, тормозов, возврата и переключений воспроизводится без потери точности', () => {
  const log = recorder(true),
    ticks = [];
  for (let i = 0; i < 6200; i++) {
    const input = {
      ...axes(Math.sin(i / 41), Math.cos(i / 73)),
      brake: i % 34 === 0,
      hand: i % 137 === 0,
      shift: i % 77 === 0 ? 1 : i % 357 === 0 ? -1 : 0,
    };
    const recover = i % 320 === 0;
    log.add(input, recover);
    ticks.push({ ...input, recover });
  }
  const code = log.value(),
    read = reader(code);
  assert.equal(recordingTicks(code), ticks.length);
  for (const [i, t] of ticks.entries()) {
    const { bits, ...copy } = read(i);
    assert.deepEqual(copy, t);
  }
  for (const bad of [
    '!M',
    '!M____',
    code + 'A',
    code.replace('!M', '!A'),
    '!A' + '_A_A'.repeat(564),
    '!A' + '___A'.repeat(90),
    '!A' + '__AA'.repeat(99),
    'A'.repeat(MAX_TICKS + 1),
  ])
    assert.ok(!validRecording(bad));
});

test('Оригинальная запись и новая запись на автомате дают идентичный результат и данные призрака', async () => {
  for (const [file, version, vehicle] of [
    ['port-v6', CITY_CONTACT, 1],
    ['snow-v5', SNOW_CONTACT, 5],
  ]) {
    const keys = readFileSync(new URL('./input/' + file + '.txt', import.meta.url), 'utf8').replace(
      /\s/g,
      '',
    );
    const read = reader(keys),
      log = recorder(false);
    for (let i = 0; i < keys.length; i++) {
      const c = read(i);
      log.add(c, c.recover);
    }
    const before = await verifyRun(keys, () => {}, version, vehicle);
    const after = await verifyRun(log.value(), () => {}, version, vehicle);
    assert.ok(after && before);
    assert.deepEqual(after, before);
    assert.ok(log.value().length < keys.length / 3);
  }
});
