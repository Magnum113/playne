import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ManualRace } from '../src/manual.js';
import { DT } from '../src/race.js';
import { road, curve, wrap, LAP } from '../src/circuit.js';
import { dynamics, motion, traction } from '../src/tyres.js';
import { panels } from '../src/panels.js';
import {
  CITY_SUSPENSION,
  SNOW_SUSPENSION,
  editions,
  ghostTrack,
  verifyRun,
  validSetup,
} from '../src/replay.js';

test('Разгон нагружает заднюю ось, торможение сжимает передние пружины', () => {
  const race = new ManualRace(true, 1),
    c = race.cars[0];
  for (let i = 0; i < 180; i++) race.tick({ gas: true });
  assert.ok(c.normalFL < 0.91 && c.normalRL > 1.1);
  assert.ok(c.p > 0 && c.travelFR < 0 && c.travelRR > 0);
  assert.ok(c.gripRear > c.gripFront);
  for (let i = 0; i < 29; i++) race.tick({ brake: true });
  assert.ok(c.normalFL > 1.18 && c.normalRL < 0.8);
  assert.ok(c.p < 0 && c.travelFR > 0 && c.travelRR < 0);
  assert.ok(c.gripRear < c.gripFront);
  assert.ok(Math.abs(c.travelFL - c.travelFR) < 0.00001);
});

test('Правые колёса на поребрике, разгрузка в прыжке и затухание колебаний', () => {
  const race = new ManualRace(true, 1),
    c = race.cars[0],
    rig = race.rigs[0];
  c.d = 7.02;
  rig.step(c);
  assert.ok(c.travelFR - c.travelFL > 0.05 && c.travelRR - c.travelRL > 0.05);
  assert.ok(c.normalFR > c.normalFL && c.normalRR > c.normalRL);
  c.d = 0;
  c.y += 0.39;
  rig.step(c);
  assert.equal(c.planted, 0);
  assert.ok(c.air > 0);
  let impact = 0;
  for (let i = 0; i < 240; i++) {
    rig.step(c);
    impact = Math.max(impact, c.hit);
  }
  assert.ok(impact > 1);
  assert.equal(c.air, 0);
  assert.ok(Math.abs(c.q) < 0.0001 && Math.abs(c.p) < 0.0001 && Math.abs(c.y - c.gy) < 0.0001);
  assert.ok(c.planted > 0.99);
});

function onPad(exit) {
  // Та же машина и тот же разгон. Убираем бордюры и соперников, чтобы
  // сравнить только работу шин после короткой блокировки задней оси.
  const race = new ManualRace(true, 1),
    c = race.cars[0],
    v = 34;
  Object.assign(c, { v, forward: v, h: 0, vz: -v, vx: 0, x: 0, z: 0 });
  const {
    world,
    bodies: [body],
  } = dynamics([], true, [c], [1], () => {});
  body.setLinearVelocity({ x: 0, y: -v });
  let peak = 0,
    metres = 0;
  for (let i = 0; i < 432; i++) {
    const t = i * DT,
      hand = t < 0.365;
    const st = hand || exit === 'turn' ? 1 : exit === 'counter' && t < 0.71 ? -1 : 0;
    const thr = exit === 'coast' && !hand ? 0 : 1;
    traction(body, c, 1, { st, thr, brk: 0, hand }, true, 1, c.air > 0.02);
    world.step(DT, 6, 3);
    motion(body, c, 1);
    race.rigs[0].step(c);
    const degrees = (Math.abs(c.sl) * 180) / Math.PI;
    peak = Math.max(peak, degrees);
    if (degrees > 8 && degrees < 65 && c.forward > 5) metres += DT * c.v;
  }
  return { peak, metres, angle: Math.abs(c.sl) };
}
test('Дрифт можно тянуть газом и поворотом или погасить контррулением', () => {
  const hold = onPad('turn'),
    counter = onPad('counter'),
    gas = onPad('gas'),
    coast = onPad('coast');
  assert.ok(hold.metres > 70 && hold.peak > 28 && hold.peak < 54);
  assert.ok(hold.angle > 0.22);
  assert.ok(counter.peak > 20 && counter.metres < 25 && counter.angle < 0.02);
  assert.ok(gas.metres > coast.metres + 8 && gas.metres < hold.metres);
});

test('Удар деформирует только задетые панели. Оторванный бампер не появляется повторно', () => {
  for (const city of [true, false]) {
    const race = new ManualRace(city),
      c = race.cars[0];
    const hit = (energy, x, y) => race.hit(0, 'Car', energy, Math.sign(x), undefined, { x, y });
    hit(0.215, -0.64, 2.13);
    assert.ok(c.backL > 0.45 && c.backR < 0.05);
    assert.equal(race.events.at(-1).bumper, null);
    assert.equal(c.frontL + c.frontR, 0);
    hit(0.292, -0.64, 2.13);
    const { detached, glass, bumper } = race.events.at(-1);
    assert.deepEqual([detached, glass, bumper], [true, true, 'tail']);
    hit(0.44, 0.8, 2);
    assert.equal(race.events.at(-1).bumper, null);
    hit(0.46, 0.93, 0);
    assert.ok(c.sideR > 0.9 && c.frontR === 0);
    hit(0.52, 0.9, -2.1);
    assert.equal(race.events.at(-1).bumper, 'nose');
    race.recover();
    assert.deepEqual(race.events, []);
    assert.ok(panels.every((k) => c[k] === 0) && c.damage === 0);
    assert.equal(c.planted, 1);
  }
});

test('На шве круга, в том числе после возврата на старт, координаты конечны', () => {
  for (const s of [-1e-14, -Number.EPSILON, 0, LAP, 2 * LAP]) {
    assert.ok(wrap(s) >= 0 && wrap(s) < LAP);
    assert.ok(Number.isFinite(curve(s)) && Number.isFinite(road(s).x));
  }
  const race = new ManualRace(true, 1);
  for (let i = 0; i < 300; i++) race.tick();
  race.recover();
  for (let i = 0; i < 30; i++) race.tick();
  assert.ok(Math.abs(race.cars[0].s) < 0.00001);
});

test('Новые повторы содержат независимый ход колёс и следы контактов на кузове', async () => {
  for (const [file, version, id, ms, peak] of [
    ['port-v6', CITY_SUSPENSION, 1, 92627, 213],
    ['snow-v5', SNOW_SUSPENSION, 5, 55448, 173],
  ]) {
    const city = version === CITY_SUSPENSION;
    assert.deepEqual(editions(version), city ? [2, 4, 6] : [1, 3, 5]);
    assert.equal(validSetup(version, 0), !city);
    const keys = readFileSync(new URL('./input/' + file + '.txt', import.meta.url), 'utf8').replace(
      /\s/g,
      '',
    );
    const result = await verifyRun(keys, () => {}, version, id);
    assert.deepEqual([result.ms, result.peak, result.place], [ms, peak, 1]);
    const at = ghostTrack(result.frames, ms, version);
    assert.throws(() => ghostTrack(result.frames, ms, version - 2));
    assert.equal(at(0).damage, 0);
    const finish = at(ms / 1000);
    assert.ok(finish.finished && Math.abs(finish.s - (city ? 4000 : 2460)) < 0.01);
    assert.ok(panels.some((k) => finish[k] > 0));
    let travel = 0,
      previous = at(0);
    for (let i = 1; i * 50 < ms; i++) {
      const c = at(i / 20);
      assert.ok(Math.abs(previous.h - c.h) < 0.3);
      travel = Math.max(travel, Math.abs(c.travelFR), Math.abs(c.travelRL));
      previous = c;
    }
    assert.ok(travel > (city ? 0.04 : 0.21));
    if (city) {
      assert.ok(at(5.3).buttons & 16);
      assert.ok(Math.abs(at(5.7).sl) > 0.45);
    }
    assert.equal(await verifyRun(keys.slice(0, -120), () => {}, version, id), null);
  }
});
