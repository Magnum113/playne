import test from 'node:test';
import assert from 'node:assert/strict';
import { RoadState } from '../src/road-state.js';
import { Prix } from '../src/gp/race.js';

function drive(c, { hz = 60, seconds = 2, water = 0, edge = 0, winter = false, single = false } = {}) {
  const film = new RoadState(winter, single);
  film.advance(c, 0);
  for (let frame = 1; frame <= hz * seconds; frame++) film.advance(c, frame / hz, water, edge);
  return film;
}

test('Энергия торможения и охлаждение сохраняются при смене частоты кадров', () => {
  const c = Object.freeze({ v: 60, brake: 1, skid: 0.1, gas: 0 });
  const slow = drive(c, { hz: 24, single: true });
  const fast = drive(c, { hz: 120, single: true });
  assert.ok(fast.frontHeat > fast.rearHeat && fast.frontHeat < 1 && fast.rearHeat > 0.55);
  for (const key of ['frontHeat', 'rearHeat', 'pressed', 'transfer', 'dust', 'wear']) {
    assert.ok(Math.abs(slow[key] - fast[key]) < 1e-6, key);
  }
  assert.ok(drive(c, { water: 1 }).frontHeat < drive(c).frontHeat);
  assert.ok(drive(c, { winter: true }).rearHeat < drive(c).rearHeat);
  assert.equal(drive({ v: 0, brake: 1 }).frontHeat, 0);
  assert.equal(drive({ ...c, air: 0.3 }).frontHeat, 0);
});

test('Ручник нагревает заднюю ось, в воздухе шины распрямляются', () => {
  const c = { v: 44, brake: 1, lock: 1, lat: 24 };
  const state = drive(c);
  assert.equal(state.frontHeat, 0);
  assert.ok(state.rearHeat > 0.7);
  assert.ok(state.compression(-1, true) > state.compression(1, true));
  const hot = state.rearHeat;
  Object.assign(c, { brake: 0, lock: 0, air: 0.12 });
  state.advance(c, 2.1);
  assert.equal(state.compression(-1, false), 0);
  assert.ok(state.rearHeat > 0 && state.rearHeat < hot);
  const trail = drive({ v: 46, brake: 1 });
  assert.ok(trail.compression(1, true) > trail.compression(1, false));
});

test('Снег и обочина оставляют больше следов, вода смывает грязь, пауза сохраняет состояние', () => {
  const c = { v: 37, brake: 0, skid: 0.1 };
  const dry = drive(c);
  const snow = drive(c, { winter: true });
  const dirty = drive(c, { edge: 1 });
  assert.ok(dirty.dust > snow.dust && snow.dust > dry.dust);
  assert.ok(dirty.pickup > dry.pickup && dirty.pickup <= 1);
  const { dust, pickup } = dirty;
  for (let i = 0; i < 60; i++) dirty.advance(c, 2, 1, 1);
  assert.equal(dirty.dust, dust);
  assert.equal(dirty.pickup, pickup);
  for (let i = 1; i <= 180; i++) dirty.advance(c, 2 + i / 60, 1, 0);
  assert.ok(dirty.dust < dust * 0.51 && dirty.pickup < pickup * 0.15);
  assert.ok(dirty.wet > 0.99 && dirty.wear > dry.wear);
});

test('Нос, борт и корма помнят разные удары. Финиш наследует их, следующая гонка начинается с чистой машиной', () => {
  const c = { v: 41, brake: 1 };
  const state = drive(c);
  state.mark({ localX: -0.78, localZ: -1.6, energy: 0.4 });
  state.mark({ localX: 0.78, localZ: 1.75, energy: 0.34 });
  state.mark({ localX: 0.7, localZ: 0.4, energy: 0.3 });
  state.mark({ localX: 0.78, localZ: -1.85, energy: 0.04 });
  assert.equal(state.frontSide, -1);
  assert.equal(state.rearSide, 1);
  assert.ok(state.flank > 0.8);
  assert.ok(state.frontHit > 0.9 && state.rearHit > 0.7 && state.sideHit > 0.6);
  const shot = { ...c };
  state.advance(shot, 2.02, 0, 0, true);
  assert.ok(state.frontHit > 0.9 && state.dust > 0 && state.rearHeat > 0);
  state.advance({ ...c }, 2.1);
  assert.equal(state.frontHit + state.rearHit + state.sideHit + state.dust + state.rearHeat, 0);
  state.advance(null, 0);
  assert.equal(state.owner, null);
});

test('Контакт Гран-при меняет только вид машины. Новые шины и нос не очищают понтоны и заднее крыло', () => {
  const r = new Prix({ track: 'monza', vehicle: 11, laps: 3 });
  const c = r.me;
  c.v = 61;
  c.wear = 0.74;
  c.brake = 1;
  const state = drive(c, { single: true });
  r.contact(c, 16, 'front', -1, true);
  const hit = r.events.find((e) => e.kind === 'crash');
  assert.ok(hit);
  state.mark(Object.freeze(hit));
  state.mark({ ...hit, location: 'rear', side: 1 });
  const before = JSON.stringify(c);
  state.advance(c, 2.1);
  assert.equal(JSON.stringify(c), before);
  assert.equal(state.wear, c.wear);
  assert.equal(state.frontSide, -1);
  assert.equal(state.rearSide, 1);
  c.service = 0.65;
  c.pitting = { phase: 'stop' };
  state.advance(c, 2.2);
  assert.equal(state.wear + state.pickup + state.compression(1, true), 0);
  c.service = 0;
  c.stops++;
  c.wear = 0;
  state.advance(c, 2.3);
  assert.equal(state.frontHit, 0);
  assert.ok(state.rearHit > 0.45 && state.dust > 0 && state.frontHeat > 0.3);
});
