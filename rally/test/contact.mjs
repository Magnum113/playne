import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ManualRace } from '../src/manual.js';
import { DT, HZ } from '../src/race.js';
import { track } from '../src/route-motion.js';
import { CITY_CONTACT, SNOW_CONTACT, editions, verifyRun } from '../src/replay.js';

// Одна и та же точка входа в поворот и одно управление в обеих версиях.
// В тесте нет контакта с соперниками, ручника, торможения и сброса на трассу.
function escape({ city, s, side, speed, degrees, delay = 0 }, profile) {
  const race = new ManualRace(city, city ? 1 : 0, profile);
  for (let i = 1; i < 4; i++) {
    race.physics.bodies[i].setActive(false);
    race.times[i] = 1;
  }
  const car = race.cars[0];
  const d = side * (city ? 7.81 : 4.08);
  const p = track(city, s, d);
  const offAngle = (side * degrees * Math.PI) / 180;
  const h = p.angle + offAngle;
  Object.assign(car, {
    s,
    d,
    x: p.x,
    z: p.z,
    offAngle,
    h,
    v: speed,
    forward: speed,
    vx: speed * Math.sin(h),
    vz: -speed * Math.cos(h),
  });
  race.rigs[0].reset(car);
  race.sync(0);
  let touched = false;
  let flight = 0;
  for (let i = -delay; i < 2.5 * HZ; i++) {
    race.advance({ gas: true, left: i >= 0 && side > 0, right: i >= 0 && side < 0 });
    if (car.rub > 0) touched = true;
    flight = Math.max(flight, car.air);
    if (side * car.d < (city ? 6.86 : 3.34)) {
      assert.ok(touched);
      assert.ok(car.forward > 3 && car.s > s);
      return { elapsed: i * DT, flight };
    }
  }
  assert.ok(touched);
  return { elapsed: Infinity, flight };
}

test('С газом и рулём от стены машина отходит от внешнего края в поворотах обоих направлений', () => {
  for (const entry of [
    { city: true, s: 160, side: -1, speed: 46, degrees: 0, delay: 11 },
    { city: true, s: 960, side: 1, speed: 42, degrees: 5 },
    { city: true, s: 1000, side: 1, speed: 42, degrees: 5 },
  ]) {
    assert.equal(escape(entry, 'suspension').elapsed, Infinity);
    assert.ok(escape(entry).elapsed < 1.25);
  }
});

test('После длительной притирки газ и руль от края позволяют уехать без заднего хода', () => {
  for (const city of [true, false]) {
    const race = new ManualRace(city);
    const c = race.cars[0];
    for (let j = 0; j < HZ * 14; j++) race.tick({ gas: true, right: j / HZ > 4.55 && j / HZ < 4.86 });
    const side = Math.sign(c.d);
    assert.ok(c.v < 3 && Math.abs(c.d) > (city ? 7.8 : 4));
    for (let i = 0; i < HZ; i++) race.tick({ gas: true, left: side > 0, right: side < 0 });
    assert.ok(c.v > 6 && Math.abs(c.d) < (city ? 6.5 : 3.2));
  }
});

test('Снежный борт не подбрасывает машину на несколько секунд без управления', () => {
  const entry = { city: false, s: 710, side: -1, speed: 42, degrees: 5 };
  const old = escape(entry, 'suspension');
  const current = escape(entry);
  assert.equal(old.elapsed, Infinity);
  assert.ok(old.flight > 1);
  assert.ok(current.flight < 0.3);
  assert.ok(current.elapsed < 1.2);
  // Сохраняем естественный полёт с первого трамплина на отметке 91 м.
  const jump = escape({ ...entry, s: 80, side: 1 });
  assert.ok(jump.flight > 0.4 && jump.flight < 0.8);
  assert.ok(jump.elapsed < 1.4);
});

test('Обычные заезды сохраняют время и траекторию. Архив доступен на своей трассе', async () => {
  for (const [file, version, vehicle] of [
    ['port-v6', CITY_CONTACT, 1],
    ['snow-v5', SNOW_CONTACT, 5],
  ]) {
    assert.deepEqual(editions(version), version === CITY_CONTACT ? [2, 4, 6, 8] : [1, 3, 5, 7]);
    const keys = readFileSync(new URL('./input/' + file + '.txt', import.meta.url), 'utf8').replace(
      /\s/g,
      '',
    );
    const archived = await verifyRun(keys, () => {}, version - 2, vehicle);
    const current = await verifyRun(keys, () => {}, version, vehicle);
    assert.ok(current && archived);
    assert.equal(current.ms, archived.ms);
    assert.equal(current.place, archived.place);
    assert.ok(current.frames.every((n, i) => n === archived.frames[i]));
  }
});
