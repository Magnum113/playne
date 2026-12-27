import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CityRace } from '../src/city-race.js';
import { LAP, DISTANCE, road, curve, wrap, obstacles } from '../src/circuit.js';
import { encodeInput, verifyRun, ghostTrack, validSetup, VERSION, CITY_VERSION, HZ } from '../src/replay.js';
import { vehicles, grid } from '../src/vehicles.js';

test('Ось замкнута, мост поднят над гаванью, курс непрерывен на двух кругах', () => {
  assert.equal(DISTANCE, 4000);
  assert.equal(wrap(-2), 1998);
  assert.equal(road(0).z, road(2 * LAP).z);
  assert.ok(road(1600).y > 10);
  let length = 0;
  let previous = road(0);
  for (let i = 1; i <= DISTANCE; i++) {
    const p = road(i);
    assert.ok(Math.abs(p.angle - previous.angle) < 0.09);
    assert.ok(Math.abs(curve(i)) < 0.09);
    length += Math.hypot(p.x - previous.x, p.z - previous.z);
    previous = p;
  }
  assert.ok(Math.abs(length - DISTANCE) < 1);
});

function glb(key) {
  const b = readFileSync(new URL('../src/assets/' + key + '.glb', import.meta.url));
  assert.equal(b.toString('utf8', 0, 4), 'glTF');
  assert.equal(b.readUInt32LE(8), b.length);
  const bytes = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + bytes));
}
test('Десять самостоятельных моделей с четырьмя осями колёс, обложками и источниками', () => {
  const models = vehicles.slice(1);
  assert.equal(models.length, 10);
  const urls = JSON.parse(readFileSync(new URL('../blender/sources.json', import.meta.url)));
  const credits = readFileSync(new URL('../src/assets/garage-LICENSE.txt', import.meta.url), 'utf8');
  assert.equal(new Set(Object.values(urls).map((x) => x.sha256)).size, 10);
  for (const { id, key } of models) {
    const j = glb('gt-' + key);
    assert.ok(j.nodes.some((n) => n.name === 'Body'));
    for (const name of ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR']) {
      const node = j.nodes.find((n) => n.name === name);
      assert.ok(node && node.translation[1] > 0.22 && node.translation[1] < 0.5, key + name);
      assert.equal(node.translation[2] < 0, name[5] === 'F');
    }
    assert.equal(new Set(grid(id)).size, 4);
    assert.equal(
      readFileSync(new URL('../src/assets/show-' + key + '.webp', import.meta.url)).toString('ascii', 8, 12),
      'WEBP',
    );
    const info = Object.values(urls).find((v) => v.key === key);
    assert.ok(credits.includes(info.url) && credits.includes(info.author));
    assert.equal(info.license, 'https://creativecommons.org/licenses/by/4.0/');
  }
  const names = new Set(glb('harbor').nodes.map((n) => n.name));
  const layout = JSON.parse(readFileSync(new URL('../src/city-layout.json', import.meta.url)));
  for (const k of [...Object.keys(layout), 'Road', 'Bridge', 'Tunnel', ...obstacles.map((o) => o.type)])
    assert.ok(names.has(k), k);
});

test('Все десять моделей финишируют, результаты и повтор рассчитываются одинаково', async () => {
  for (const v of vehicles.slice(1)) {
    const race = new CityRace(v.id);
    for (let i = 0; i < 20; i++) race.tick();
    assert.equal(race.cars[0].s, 0);
    let inputs = encodeInput({}).repeat(20);
    while (!race.done && race.time < 140) {
      const c = race.cars[0];
      const target = Math.max(-3, Math.min(3, curve(c.s + 24) * 250));
      const input = { gas: true, right: race.line < target - 0.095, left: race.line > target + 0.095 };
      inputs += encodeInput(input);
      race.tick(input);
    }
    assert.ok(race.done);
    assert.equal(race.place, 1);
    assert.ok(race.lapTime > 30 && race.lapTime < race.time - 28);
    assert.ok(Math.abs(race.sample(0, race.time).s - DISTANCE) < 0.00001);
    const before = JSON.stringify(race.cars);
    const result = race.results();
    assert.equal(result.length, 4);
    assert.equal(result[0].i, 0);
    assert.ok(result.every(({ time }, i) => Number.isFinite(time) && (!i || result[i - 1].time <= time)));
    assert.equal(JSON.stringify(race.cars), before);
    const replay = await verifyRun(inputs, () => {}, CITY_VERSION, v.id);
    assert.equal(replay.ms, Math.round(race.time * 1000));
    assert.equal(replay.place, race.place);
    const ghost = ghostTrack(replay.frames, replay.ms, CITY_VERSION);
    assert.ok(ghost(0).s === 0 && ghost(race.lapTime + 1).s > LAP && ghost(138).s === DISTANCE);
    assert.ok(ghost(138).finished);
    assert.throws(() => ghostTrack(replay.frames, replay.ms));
    assert.ok(ghost(4).buttons & 1);
  }
});

test('Столкновение разбивает предмет один раз. Восстановление чинит машину на месте', () => {
  const race = new CityRace(1),
    me = race.cars[0];
  const index = obstacles.findIndex((o) => o.type === 'Crate');
  const box = obstacles[index];
  for (const lap of [0, LAP]) {
    me.s = box.s + lap - 2.67;
    me.v = 44;
    me.d = race.line = box.d;
    race.tick({ gas: true });
    assert.ok(race.broken.has(index));
    if (!lap) assert.ok(me.v < 42 && me.damage > 0.05);
    else assert.ok(me.v >= 44);
    const s = me.s;
    race.recover();
    assert.equal(me.s, s);
    assert.equal(me.damage, 0);
    assert.ok(race.broken.has(index));
  }
  let wall = false;
  for (let i = 0; i < 8 * HZ; i++) {
    race.tick({ gas: true, right: true });
    if (race.hits.some((e) => e.i === 0 && e.kind === 'Wall')) wall = true;
  }
  assert.ok(wall);
  assert.ok(me.damage > 0 && me.damage <= 1);
  assert.deepEqual(new CityRace().broken.size, 0);
});

test('Осколки витрины не появляются снова на втором круге, повтор сохраняет повреждение', async () => {
  const race = new CityRace(1);
  const idx = obstacles.findIndex((o) => o.type === 'Window');
  const me = race.cars[0];
  let input = '',
    hits = 0,
    damagedAt;
  while (!race.done && race.time < 140) {
    const local = wrap(me.s);
    const controls = { gas: true, right: local > 52 && local < 88, left: local > 91 && local < 119 };
    input += encodeInput(controls);
    race.tick(controls);
    for (const h of race.hits)
      if (h.i === 0 && h.kind === 'Window' && h.time === race.time && h.s === obstacles[idx].s) {
        hits++;
        damagedAt = race.time;
      }
  }
  assert.ok(race.done);
  assert.equal(hits, 1);
  assert.ok(race.broken.has(idx));
  const result = await verifyRun(input, () => {}, CITY_VERSION, 1);
  const ghost = ghostTrack(result.frames, result.ms, CITY_VERSION);
  assert.ok(ghost(damagedAt + 0.12).damage >= 0.1);
  assert.equal(result.ms, Math.round(race.time * 1000));
});

test('Несовместимые модели, неизвестная трасса и незавершённый круг не проходят проверку', async () => {
  for (const id of [0, 11, -1, 1.3, NaN, null, '1']) assert.equal(validSetup(CITY_VERSION, id), false);
  assert.equal(validSetup(VERSION, 0), true);
  assert.equal(validSetup(17, 0), false);
  assert.equal(await verifyRun('B'.repeat(5400), () => {}, CITY_VERSION, 1), null);
  assert.equal(await verifyRun('B'.repeat(9753), () => {}, CITY_VERSION, 0), null);
});
