import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ManualRace } from '../src/manual.js';
import { road, obstacles } from '../src/circuit.js';
import { steering, axles } from '../src/tyres.js';
import {
  CITY_MANUAL,
  SNOW_MANUAL,
  CITY_VERSION,
  VERSION,
  HZ,
  ghostTrack,
  verifyRun,
  validSetup,
} from '../src/replay.js';

function drive(race, seconds, input) {
  for (let i = 0; i < Math.round(seconds * HZ); i++) race.tick(input);
}

test('В обеих гонках зажатый газ не рулит за пилота, в том числе у ограждения', () => {
  for (const city of [true, false]) {
    const race = new ManualRace(city),
      car = race.cars[0],
      h = car.h;
    drive(race, 3.8, { gas: true });
    assert.ok(car.v > 30);
    assert.ok(Math.abs(car.h - h) < 1e-8);
    assert.ok(Math.abs(car.r) < 1e-8);
    drive(race, 108, { gas: true });
    assert.equal(car.st, 0);
    assert.equal(car.steer, 0);
    assert.ok(car.s < 720);
    assert.ok(car.damage > 0);
    assert.equal(race.done, false);
    const s = car.s;
    race.recover();
    assert.equal(car.s, s);
    assert.equal(car.damage, 0);
    assert.equal(car.offAngle, 0);
    assert.equal(race.sample(0, race.time - 0.1).h, car.h);
  }
});

test('Отпускание руля оставляет новый курс. Путь и поворот внутреннего колеса отличаются от внешнего', () => {
  for (const right of [false, true]) {
    const race = new ManualRace(true, 2),
      c = race.cars[0],
      initial = c.h;
    drive(race, 2.4, { gas: true });
    drive(race, 0.22, { gas: true, left: !right, right });
    const sign = right ? 1 : -1;
    const [f, r, half] = axles[2];
    assert.ok(sign * c.st > 0.08);
    assert.ok(sign * (c.h - initial) > 0.06);
    assert.ok(Math.abs(steering(c.st, sign, half, f + r)) > Math.abs(steering(c.st, -sign, half, f + r)));
    assert.ok(sign * (c.rollFL - c.rollFR) > 0.05);
    assert.ok(sign * (c.rollRL - c.rollRR) > 0.05);
    drive(race, 0.3, {});
    assert.equal(c.st, 0);
    assert.ok(sign * (c.h - initial) > 0.11);
  }
});

test('Тормоз на месте включает задний ход с задержкой, колёса катятся в обратную сторону', () => {
  for (const city of [true, false]) {
    const race = new ManualRace(city),
      car = race.cars[0],
      initial = car.s;
    drive(race, 0.3, { brake: true });
    assert.ok(Math.abs(car.v) < 0.001);
    drive(race, 0.9, { brake: true });
    assert.ok(car.forward < -3 && car.s < initial - 1);
    assert.ok(car.rollRL < 0 && car.rollFR < 0);
    drive(race, 0.9, { gas: true });
    assert.ok(car.forward > 0);
  }
});

test('Ручник блокирует только заднюю ось. Газ и контрруление позволяют выйти из заноса', () => {
  const race = new ManualRace(true, 1),
    c = race.cars[0];
  drive(race, 4.55, { gas: true });
  const hand = { gas: true, right: true, hand: true };
  drive(race, 0.12, hand);
  const old = { ...c };
  drive(race, 0.28, hand);
  assert.equal(c.rollRL, old.rollRL);
  assert.equal(c.rollRR, old.rollRR);
  assert.ok(c.rollFL > old.rollFL + 9 && c.rollFR > old.rollFR + 9);
  drive(race, 0.39, { gas: true, left: true });
  assert.ok(Math.abs(c.sl) > 0.3);
  assert.ok(race.driftDistance > 10);
  assert.equal(c.lock, 0);
  drive(race, 1.05, { gas: true });
  assert.ok(race.longestDrift > 15);
  assert.ok(Math.abs(c.sl) < 0.13);
  assert.ok(c.rollRR > old.rollRR + 20);
  assert.ok(c.v > 20);
});

test('В заносе на снегу считается дистанция, на стоянке и после возврата счётчик молчит', () => {
  const race = new ManualRace(false, 5);
  drive(race, 3.8, { gas: true });
  drive(race, 0.4, { gas: true, right: true, hand: true });
  drive(race, 0.47, { gas: true, left: true });
  assert.ok(race.longestDrift > 5);
  race.recover();
  assert.equal(race.driftDistance, 0);
  assert.equal(race.driftTime, 0);
  const stopped = new ManualRace(false);
  drive(stopped, 1, { hand: true, left: true });
  assert.equal(stopped.longestDrift, 0);
});

test('Удар разбивает витрину, возврат на трассу сохраняет разрушение', () => {
  const race = new ManualRace(true, 5),
    c = race.cars[0];
  const idx = obstacles.findIndex((x) => x.type === 'Window');
  const o = obstacles[idx],
    s = o.s - 4.25,
    d = Math.sign(o.d) * 7.57;
  const p = road(s, d);
  Object.assign(c, { x: p.x, z: p.z, h: p.angle, s, d, v: 28, forward: 28, vx: p.sin * 28, vz: -p.cos * 28 });
  race.sync(0);
  drive(race, 0.04, { gas: true });
  assert.equal(race.hits.filter((h) => h.kind === 'Window' && !h.i).length, 1);
  assert.ok(c.damage > 0);
  race.recover();
  assert.ok(race.broken.has(idx));
  assert.equal(c.damage, 0);
});

test('Сервер воспроизводит два полных ручных заезда, включая угол скольжения и четыре колеса', async () => {
  for (const [file, version, id, ms, old] of [
    ['port', CITY_MANUAL, 1, 93188, CITY_VERSION],
    ['snow', SNOW_MANUAL, 5, 55313, VERSION],
  ]) {
    // Одна строка содержит нажатия за секунду, последний отрезок короче.
    const keys = readFileSync(new URL('./input/' + file + '.txt', import.meta.url), 'utf8').replace(
      /\s/g,
      '',
    );
    assert.equal(validSetup(version, id), true);
    const v = await verifyRun(keys, () => {}, version, id);
    assert.equal(v.ms, ms);
    assert.equal(v.place, 1);
    assert.throws(() => ghostTrack(v.frames, ms, old));
    const at = ghostTrack(v.frames, ms, version);
    assert.equal(at(0).v, 0);
    assert.equal(at(200).finished, true);
    assert.ok(at(4).rollFL > 50 && at(4).rollRL > 50);
    if (version === CITY_MANUAL) {
      assert.ok(at(5.25).buttons & 16);
      assert.ok(Math.abs(at(5.84).sl) > 0.33);
      assert.equal(at(5.25).rollRL, at(5.35).rollRL);
      assert.ok(at(5.35).rollFL > at(5.25).rollFL);
      assert.ok(Math.abs(at(93.188).s - 4000) < 0.01);
    } else assert.ok(Math.abs(at(55.313).s - 2460) < 0.01);
    assert.equal(await verifyRun(keys.slice(0, -120), () => {}, version, id), null);
  }
});
