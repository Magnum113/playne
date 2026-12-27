import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleRace } from '../src/battle.js';
import { battleCourse } from '../src/battle-course.js';
import { battleCircuits, battleUrl, byCircuit, byVersion } from '../src/battle-routes.js';
import {
  CITY_CONTACT,
  CITY_BATTLE,
  SNOW_BATTLE,
  editions,
  ghostTrack,
  verifyRun,
  validSetup,
  versions,
} from '../src/replay.js';
import { tracks } from '../src/gp/tracks.js';

test('Выбор в бою охватывает все автодромы. У каждой трассы свой стабильный идентификатор', () => {
  assert.deepEqual(battleCircuits.map((c) => c.key).sort(), tracks.map((t) => t.key).sort());
  assert.equal(versions.length, new Set(versions).size);
  assert.equal(battleUrl('port'), '?battle=1');
  assert.equal(battleUrl('snow'), '?mode=snow&battle=1');
  assert.equal(battleUrl('monaco', '?view=history'), '?battle=1&circuit=monaco&view=history');
  assert.equal(byCircuit('monaco').version, 212);
  assert.equal(byCircuit('monza').version, 201);
  assert.throws(() => battleCourse('no-such-track'));
  for (const { key, version } of battleCircuits) {
    assert.equal(byVersion(version).key, key);
    assert.deepEqual(editions(version), [version]);
    for (const other of [CITY_CONTACT, CITY_BATTLE, SNOW_BATTLE])
      assert.ok(!editions(other).includes(version));
    assert.ok(!validSetup(version, 0) && !validSetup(version, 11));
    for (let id = 1; id <= 10; id++) assert.ok(validSetup(version, id));
  }
});

test('Ограждения, ящики и сетка старта используют геометрию выбранной трассы', () => {
  for (const { key } of battleCircuits) {
    const circuit = battleCourse(key);
    const race = new BattleRace(true, 1, { circuit });
    assert.equal(circuit.length, tracks.find((t) => t.key === key).length);
    assert.equal(circuit.wrap(-1), circuit.length - 1);
    assert.ok(Math.abs(circuit.separation(circuit.length - 2) + 2) < 1e-6);
    assert.deepEqual(circuit.road(0), circuit.road(circuit.length));
    assert.ok(race.battle.boxes.some((b) => b.repair));
    assert.ok(race.battle.boxes.length >= circuit.length / 116);
    for (const b of race.battle.boxes) {
      const road = circuit.road(b.s, b.d);
      assert.ok(b.s > 0 && b.s < circuit.length && Math.abs(b.d) < circuit.half, key);
      assert.ok(Math.hypot(b.x - road.x, b.y - road.y, b.z - road.z) < 0.001, key);
    }
    for (let i = 0; i < 36; i++) race.tick({ gas: 1, fire: true, heavy: true });
    assert.ok(race.battle.units[0].shots >= 2);
    for (const c of race.cars)
      assert.ok(Number.isFinite(c.x + c.y + c.z + c.s + c.d) && Math.abs(c.d) < circuit.half, key);
  }
});

test('Монако · серверный финиш и повтор привязаны к выбранному автодрому', async () => {
  const keys = readFileSync(new URL('./input/monaco-battle.txt', import.meta.url), 'utf8').trim();
  const version = byCircuit('monaco').version;
  const verify = (v) => verifyRun(keys, async () => {}, v, 1);
  const [run, wrongTrack] = await Promise.all([verify(version), verify(byCircuit('spa').version)]);
  assert.equal(wrongTrack, null);
  assert.equal(run.ms, 92406);
  assert.equal(run.place, 1);
  const at = ghostTrack(run.frames, run.ms, version);
  assert.ok(!at(45).finished && at(93).finished);
  assert.ok(Math.abs(at(93).s - battleCourse('monaco').length) < 1);
});
