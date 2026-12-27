import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ManualRace } from '../src/manual.js';
import { raceLine, rivalTrack, verifyRun, CITY_CONTACT, SNOW_CONTACT } from '../src/replay.js';
import { reader, recorder } from '../src/recording.js';

for (const [city, vehicle, file, version] of [
  [true, 1, 'port-v6', CITY_CONTACT],
  [false, 5, 'snow-v5', SNOW_CONTACT],
]) {
  const keys = readFileSync(new URL('./input/' + file + '.txt', import.meta.url), 'utf8').replace(/\s/g, '');
  const label = city ? 'Асфальт' : 'Снег';
  const record = async () => {
    const { frames, ms } = await verifyRun(keys, () => {}, version, vehicle);
    const line = raceLine(frames);
    assert.ok(line.byteLength < frames.byteLength / 3);
    return { vehicle, ms, nickname: 'Тест', at: rivalTrack(line, ms, version) };
  };

  test(label + ' · без контакта соперник сохраняет траекторию и время исходного финиша', async () => {
    const replay = await record();
    const race = new ManualRace(city, vehicle, 'contact', { rivals: [replay] });
    for (const i of [2, 3]) {
      race.times[i] = 0;
      race.sync(i);
    }
    assert.ok(Math.abs(race.cars[1].s - race.cars[0].s) > 5);
    for (let i = 0; i < keys.length + 120 && race.times[1] === null; i++) {
      race.tick({});
      if (i > 1100 && race.times[1] === null) {
        const c = race.cars[1],
          b = replay.at(race.time);
        assert.ok(Math.hypot(c.x - b.x, c.z - b.z) < 0.12);
      }
    }
    assert.equal(Math.round(race.times[1] * 1000), replay.ms);
  });

  test(label + ' · три одинаковые записи занимают разные стартовые места и сталкиваются', async () => {
    const replay = await record();
    const race = new ManualRace(city, vehicle, 'contact', { rivals: [replay, replay, replay] });
    assert.equal(new Set(race.cars.map((c) => c.s)).size, 4);
    for (let i = 0; i < keys.length + 400; i++) race.tick({});
    assert.ok(race.cars.slice(1).some((c) => c.damage > 0));
    assert.ok(race.times.slice(1).every((t) => t !== null));
    assert.deepEqual(race.fork().grid, race.grid);
  });
}
