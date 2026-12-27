import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { ManualRace } from '../src/manual.js';
import { FINISH } from '../src/plan.js';
import { DISTANCE } from '../src/circuit.js';
import { track } from '../src/route-motion.js';
import { createFinishShot, finishCamera } from '../src/finish-shot.js';
import { CITY_CONTACT, SNOW_CONTACT, verifyRun } from '../src/replay.js';
import { HZ } from '../src/race.js';

const buttons = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function finishDrifting(city) {
  const race = new ManualRace(city, city ? 1 : 5);
  const original = readFileSync(
    new URL(city ? './input/port-v6.txt' : './input/snow-v5.txt', import.meta.url),
    'utf8',
  ).replace(/\s/g, '');
  // Перед чертой вместо разгона используем руль и ручник.
  const recording = city
    ? original.slice(0, -95) + 'Y'.repeat(107)
    : original.slice(0, -125) + 'U'.repeat(139);
  let input;
  for (const key of recording) {
    const b = buttons.indexOf(key);
    input = { gas: b & 1, brake: b & 2, left: b & 4, right: b & 8, hand: b & 16 };
    if (b & 32) race.recover();
    race.tick(input);
  }
  return { race, input, recording };
}

for (const city of [true, false]) {
  const course = city ? 'Порт Аврора' : 'Северный перевал';
  test(
    course + ' · при финише в заносе заезд и повтор заканчиваются точно на черте, а машина едет дальше',
    async () => {
      const { race, input, recording } = finishDrifting(city);
      const me = race.cars[0];
      assert.ok(race.done);
      assert.ok(race.driftDistance > 25 && Math.abs(Math.sin(me.offAngle)) > 0.8);
      const result = await verifyRun(
        recording,
        async () => {},
        city ? CITY_CONTACT : SNOW_CONTACT,
        race.vehicle,
      );
      assert.equal(result.ms, city ? 92732 : 55562);
      assert.equal(Math.round(race.time * 1000), result.ms);
      assert.equal(result.place, race.place);
      const saved = structuredClone([
        race.frame,
        race.cars,
        race.times,
        race.broken,
        race.hits,
        race.hist[0],
      ]);
      const { film, shot, advance, classification } = createFinishShot(race, input);
      const camera = new PerspectiveCamera(65, 1.6, 0.1, 500);
      let order, previous;
      for (let i = 0; i < 230; i++) {
        const done = advance(1 / 60);
        const car = film.sample(0, shot.time);
        finishCamera(camera, car, film);
        assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
        if (previous) assert.ok(camera.position.distanceTo(previous) < 1.5);
        previous = camera.position.clone();
        const dx = camera.position.x - car.x,
          dz = camera.position.z - car.z;
        assert.ok(dx * Math.sin(car.h) - dz * Math.cos(car.h) > 0);
        order ??= classification();
        if (done) break;
      }
      assert.equal(shot.phase, 1);
      assert.ok(film.cars[0].s - me.s > 16);
      assert.notEqual(film.cars[0].rollFL, me.rollFL);
      assert.deepEqual(order, race.results());
      assert.equal(order[0].i, 0);
      assert.equal(order[0].time, race.time);
      assert.deepEqual([race.frame, race.cars, race.times, race.broken, race.hits, race.hist[0]], saved);
      const quick = createFinishShot(race, input, true);
      assert.ok(quick.shot.duration < shot.duration);
      assert.deepEqual(quick.classification(true), order);
      assert.equal(quick.classification(true), null);
    },
  );

  test(course + ' · пересечение финиша боком и задом засчитывается с любым местом', () => {
    for (const [rank, angle] of [0, Math.PI / 2, -Math.PI / 2, Math.PI].entries()) {
      const race = new ManualRace(city);
      const end = city ? DISTANCE : FINISH;
      const s = end - 0.06;
      const point = track(city, s);
      race.frame = 90 * HZ;
      const car = race.cars[0];
      Object.assign(car, {
        s,
        d: 0,
        x: point.x,
        z: point.z,
        h: point.angle + angle,
        offAngle: angle,
        v: 24,
        vx: 24 * point.sin,
        vz: -24 * point.cos,
        forward: 24 * Math.cos(angle),
      });
      race.rigs[0].reset(car);
      race.sync(0);
      for (let i = 1; i <= rank; i++) {
        race.times[i] = 87 + i;
        race.sync(i);
      }
      race.tick({ hand: true });
      assert.equal(race.done, true);
      assert.equal(race.place, rank + 1);
      assert.ok(race.time > 90 && race.time < 90 + 1 / HZ);
      const time = race.time;
      race.tick({ gas: true });
      assert.equal(race.time, time);
      const shot = createFinishShot(race, { hand: true });
      shot.advance(0.2);
      assert.ok(shot.film.cars[0].s > end + 0.5);
      const cam = new PerspectiveCamera(60, 0.46, 0.1, 700);
      finishCamera(cam, shot.film.cars[0], shot.film);
      assert.ok(cam.position.toArray().every(Number.isFinite));
    }
  });
}
