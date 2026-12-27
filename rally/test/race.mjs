import test from 'node:test';
import assert from 'node:assert/strict';
import { Race, HZ, DT, timeText } from '../src/race.js';
import { START, FINISH } from '../src/plan.js';
import { roadX } from '../src/course.js';

test('Стартовая решётка и неподвижная машина без газа', () => {
  const race = new Race();
  assert.equal(race.time, 0);
  assert.equal(race.place, 4);
  assert.equal(race.results(), null);
  assert.ok(race.cars.every((c) => c.v === 0));
  for (let i = 0; i < 5 * HZ; i++) race.tick();
  assert.ok(Math.abs(-race.cars[0].z - START) < 0.02);
  assert.ok(race.cars[1].v > 20);
});

test('Пересечение линии между двумя шагами физики', () => {
  const race = new Race();
  for (let i = 0; i < 4; i++) {
    const c = race.cars[i];
    c.z = -FINISH + 0.01 * (4 - i);
    c.x = roadX(-c.z);
    c.h = 0;
    c.v = 24;
    c.vz = -24;
  }
  race.tick({ gas: true });
  assert.ok(race.done);
  assert.equal(race.place, 4);
  assert.ok(race.time > 0 && race.time < DT);
  assert.deepEqual(
    race.results().map((x) => x.i),
    [3, 2, 1, 0],
  );
});

test('Возврат на трассу сохраняет время и не даёт продвинуться вперёд', () => {
  const race = new Race();
  for (let i = 0; i < 4 * HZ; i++) race.tick({ gas: true });
  const me = race.cars[0];
  const { z, dist } = me;
  me.x += 5;
  race.recover();
  assert.equal(race.time, 4);
  assert.equal(me.z, z);
  assert.equal(me.dist, dist);
  assert.equal(me.x, roadX(-z));
  assert.ok(me.v <= 16);
  assert.equal(race.sample(0, 3.8).x, me.x);
});

for (const [place, wait, left, right] of [
  [1, 0, 8, 16],
  [2, 0, 12],
  [3, 0],
  [4, 10],
]) {
  test('Заезд до финиша, место ' + place, () => {
    const race = new Race();
    const held = (t) => race.time >= t && race.time < t + 0.58;
    while (!race.done && race.time < 85) {
      race.tick({ gas: race.time >= wait, left: held(left), right: held(right) });
    }
    assert.equal(race.place, place);
    assert.ok(race.done);
    assert.ok(race.topSpeed > 40);
    assert.ok(Math.abs(-race.sample(0, race.time).z - FINISH) < 0.00001);
    const frozen = JSON.stringify(race.cars);
    const result = race.results();
    assert.equal(result.length, 4);
    assert.equal(result[place - 1].i, 0);
    assert.equal(result[place - 1].time, race.time);
    assert.ok(result.every(({ time }, i) => Number.isFinite(time) && (!i || result[i - 1].time <= time)));
    race.tick({ gas: true });
    assert.equal(JSON.stringify(race.cars), frozen);
    assert.deepEqual(race.results(), result);
  });
}
test('Секундомер корректно переносит округление на следующую минуту', () => {
  assert.equal(timeText(59.9998), '01:00.000');
  assert.equal(timeText(0.081), '00:00.081');
});

test('Проверенный повтор сохраняет время, управление, траекторию и возврат на трассу', async () => {
  const { encodeInput, verifyRun, ghostTrack } = await import('../src/replay.js');
  const race = new Race();
  const snapshots = [];
  let recording = '';
  while (!race.done && race.time < 100) {
    const t = race.time;
    const input = {
      gas: true,
      brake: t > 5 && t < 5.6,
      left: t > 8 && t < 8.6,
      right: t > 16 && t < 16.6,
      hand: t > 11 && t < 11.18,
    };
    const reset = race.frame === 19 * HZ;
    if (reset) race.recover();
    recording += encodeInput(input, reset);
    race.tick(input);
    if (race.frame % 6 === 0 && !race.done) snapshots.push({ time: race.time, ...race.cars[0] });
  }
  assert.ok(race.done);
  let yields = 0;
  const result = await verifyRun(recording, async () => yields++);
  assert.ok(yields > 40);
  assert.equal(result.place, race.place);
  assert.equal(result.peak, Math.round(race.topSpeed * 3.6));
  assert.equal(result.ms, Math.round(race.time * 1000));
  const ghost = ghostTrack(result.frames, result.ms);
  for (const sample of snapshots) {
    const pose = ghost(sample.time);
    for (const k of ['x', 'z', 'y', 'st', 'h', 'p', 'q', 'v', 'gy', 'dist'])
      assert.ok(Math.abs(sample[k] - pose[k]) < 0.001);
  }
  assert.ok(ghost(5.2).buttons & 2);
  assert.ok(ghost(8.3).buttons & 4);
  assert.ok(ghost(16.3).buttons & 8);
  assert.ok(ghost(11.1).buttons & 16);
  assert.equal(ghost(0).z, -START);
  assert.equal(ghost(result.ms / 1000).z, -FINISH);
  assert.equal(ghost(999).finished, true);
  assert.deepEqual(ghost(42.456), ghost(42.456));
  assert.ok(Math.abs(ghost(0.125).z - (ghost(0.1).z + ghost(0.15).z) / 2) < 1e-6);
});

test('Некорректный повтор и недопустимые команды отклоняются', async () => {
  const { MAX_TICKS, validRecording, ghostTrack } = await import('../src/replay.js');
  for (const value of [false, null, {}, '', '*'.repeat(6500), 'A'.repeat(MAX_TICKS + 1)])
    assert.equal(validRecording(value), false);
  assert.throws(() => ghostTrack(new Float32Array(2), 52000));
});
