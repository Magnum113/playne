import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Prix, PIT_LIMIT } from '../src/gp/race.js';
import { circuits, types, sample, rounds, settings, angle, wetness, HZ } from '../src/gp/spec.js';
import { teams } from '../src/gp/teams.js';
import { guide, tyreGrip, drivetrain } from '../src/gp/power.js';
import { boardKey, tape, recordedCar, verifyRecording, inspectRecording } from '../src/gp/replay.js';

const tracks = circuits.slice(1);
const record = Buffer.from(readFileSync(new URL('./input/gp-monza.txt', import.meta.url), 'utf8'), 'base64');
const monza = settings({ laps: 1, track: 'monza', vehicle: 11 });

test('По одной машине от каждой из 11 команд на любой решётке Гран-при', () => {
  assert.equal(teams.length, 11);
  assert.equal(tracks.length, 23);
  assert.deepEqual(
    tracks.map((t) => t.round).sort((a, b) => a - b),
    Array.from({ length: 23 }, (_, i) => i + 1),
  );
  for (const t of tracks)
    for (let i = 11; i <= 21; i++) {
      const r = new Prix({ track: t.key, vehicle: i, laps: rounds[t.key] });
      assert.equal(r.cars.length, 11);
      assert.equal(r.total, t.length * rounds[t.key]);
      assert.equal(r.me.vehicle, i);
      assert.equal(new Set(r.cars.map((c) => c.team.key)).size, 11);
      assert.equal(new Set(r.cars.map((c) => c.number)).size, 11);
      assert.equal(new Set(r.cars.map((c) => c.s)).size, 11);
      assert.equal(r.me.order, 6);
    }
});

test('Автодромы замкнуты, поддерживают GT и болиды на асфальте', () => {
  for (const t of circuits) {
    for (const vehicle of [1, 11, 21]) {
      const r = new Prix({ track: t.key, mode: 'asphalt', vehicle });
      assert.equal(r.track, t);
      assert.equal(r.cars.length, 4);
      assert.equal(new Set(r.cars.map((c) => c.vehicle)).size, 4);
      assert.ok(r.cars.every((c) => c.single === r.me.single));
      assert.equal(r.total, 2 * t.length);
      assert.equal(r.mandatory, false);
      assert.ok(guide(t, r.me.single).target.every((x) => Number.isFinite(x) && x > 0));
    }
    const a = sample(t, -0.002),
      b = sample(t, 0.002);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.012);
    assert.ok(Math.abs(angle(a.h - b.h)) < 0.003);
  }
  assert.notEqual(boardKey(monza), boardKey({ ...monza, pro: true }));
  assert.notEqual(boardKey(monza), boardKey({ ...monza, track: 'austin' }));
  assert.notEqual(boardKey(monza), boardKey({ ...monza, laps: 3 }));
  assert.notEqual(boardKey(monza), boardKey({ ...monza, weather: 'rain' }));
  assert.notEqual(
    boardKey({ ...monza, mode: 'asphalt' }),
    boardKey({ ...monza, mode: 'asphalt', vehicle: 1 }),
  );
});

test('Рулит только игрок. Помощь при торможении не поворачивает машину на дуге', () => {
  for (const pro of [true, false]) {
    const r = new Prix({ pro });
    const c = r.me;
    c.s = 605;
    c.h = sample(r.track, c.s).h;
    c.d = 0;
    c.v = 22;
    const h = c.h;
    for (let j = 0; j < 20; j++) r.step({ gas: 1 });
    assert.equal(c.steerAngle, 0);
    assert.ok(Math.abs(angle(c.yaw + c.h - h)) < 1e-8);
    assert.ok(Math.abs(c.yaw) > 0.07);
  }
});

test('Отбойник не держит машину, столкновения повреждают аэродинамику, выезжает машина безопасности', () => {
  const r = new Prix(),
    c = r.me;
  c.s = 42;
  c.d = 12;
  c.v = 52;
  c.yaw = 0.335;
  c.h = sample(r.track, c.s).h;
  r.step({ gas: 1 });
  const d = c.d;
  assert.ok(c.front > 0.4);
  assert.ok(r.sc);
  for (let i = 0; i < 32; i++) r.step({ steer: -1, gas: 1 });
  assert.ok(c.d < d - 1);
  assert.ok(c.steerAngle < 0);
  for (let i = 0; i < 31 * HZ; i++) r.step({});
  assert.equal(r.sc, null);
  r.contact(c, 50, 'suspension');
  assert.ok(c.dnf && c.wheel && r.done);
});

test('Состав влияет на сцепление, в переменную погоду учитывается следующий отрезок', () => {
  const r = new Prix({ weather: 'mixed' }),
    c = r.me;
  const compounds = types.map((tyre) => ({ ...c, tyre, temp: 85 }));
  assert.ok(tyreGrip(compounds[0]) > tyreGrip(compounds[2]));
  for (const wheel of compounds) wheel.water = 0.96;
  assert.ok(tyreGrip(compounds[4]) > tyreGrip(compounds[2]));
  assert.equal(wetness('mixed', 1), 0);
  assert.equal(r.advice(), 'I');
  assert.equal(r.hasStrategy(), false);
  c.lap = 2;
  c.s = r.track.length + 650;
  r.leader = c;
  c.tyre = 'I';
  c.used.add('I');
  assert.equal(r.advice(), 'M');
  assert.equal(r.hasStrategy(), true);
  const dry = new Prix();
  dry.me.s = dry.total - 0.1;
  dry.me.lap = 3;
  dry.me.v = 21;
  dry.me.h = sample(dry.track, dry.me.s).h;
  dry.step({ gas: 1 });
  assert.equal(dry.me.dnf, true);
  assert.match(dry.reason, /состав/);
});

test('Восемь передач, режим обгона, накопление энергии и подвижные крылья', () => {
  const c = new Prix().me;
  c.gear = 7;
  c.v = 85;
  drivetrain(c, 1, 0, true, true, true, 1, false);
  assert.equal(c.gear, 8);
  for (let i = 0; i < 50; i++) drivetrain(c, 1, 0, true, true, true, 0, false);
  assert.ok(c.energy < 4 && c.boost > 0 && c.aero > 0.8);
  const energy = c.energy;
  for (let i = 0; i < 20; i++) drivetrain(c, 0, 1, false, true, true, 0, false);
  assert.ok(c.energy > energy && c.aero < 0.1);
});

test('Сервис на каждой трассе ограничивает скорость, меняет состав и ремонтирует нос', () => {
  for (const t of tracks) {
    const r = new Prix({ track: t.key }),
      c = r.me;
    c.s = t.length - t.pitIn - 0.12;
    c.d = 0;
    c.v = 28;
    c.front = 0.34;
    c.h = sample(t, c.s).h;
    r.step({ pit: 'H', gas: 1 });
    assert.ok(c.pitting);
    let service = 0;
    for (let i = 0; i < 56 * HZ && c.pitting; i++) {
      r.step({});
      if (c.pitting?.phase === 'stop') service++;
      if (c.s > t.length - 154) assert.ok(c.v <= PIT_LIMIT + 0.27);
    }
    assert.equal(c.pitting, null);
    assert.ok(service > 7 * HZ);
    assert.equal(c.stops, 1);
    assert.equal(c.front, 0);
    assert.equal(c.tyre, 'H');
    assert.ok(r.hasStrategy());
    assert.equal(c.lap, 2);
  }
});

test('Проверяем полный финиш, случайный ввод, лишние кадры и запись в составе нового заезда', async () => {
  const saved = await verifyRecording(monza, record);
  assert.ok(saved && saved.ms > 90000 && saved.ms < 120000);
  const ghost = recordedCar({ ...saved, id: 'saved', name: 'Участник', vehicle: 11 });
  const downloaded = recordedCar({
    id: 'saved',
    name: 'Участник',
    vehicle: 11,
    ms: saved.ms,
    frames: Buffer.from(saved.frames).toString('base64'),
  });
  for (const t of [0, 5.04, 30.058, saved.ms / 1000]) assert.deepEqual(downloaded.at(t), ghost.at(t));
  assert.ok(Math.abs(ghost.at(0).s + 46) < 0.01);
  assert.ok(Math.abs(ghost.at(30).s - ghost.line(ghost.at(30).s).s) < 0.15);
  const grid = new Prix({ ...monza, vehicle: 17 }, [ghost, ghost, { ...ghost, vehicle: 17 }]);
  assert.equal(grid.cars.filter((c) => c.recorded).length, 1);
  grid.step();
  assert.equal(grid.cars[1].name, 'Участник');
  assert.ok(grid.cars[1].s - grid.me.s > 32);
  assert.equal(await verifyRecording(monza, record.subarray(0, -4)), null);
  assert.equal(await verifyRecording(monza, Buffer.concat([record, record.subarray(0, 4)])), null);
  assert.equal(inspectRecording(Buffer.alloc(4)), 0);
  assert.equal(inspectRecording(Buffer.from([63, 0, 16, 0])), 0);
  const rec = tape();
  for (let i = 0; i < 25000; i++) rec.add({ steer: 1, gas: 1 });
  assert.equal(inspectRecording(Buffer.from(rec.pack(), 'base64')), 25000);
});

test('Плотная запись джойстика сжимается без потерь до отправки на сервер', async () => {
  const { inflateSync } = await import('node:zlib');
  const rec = tape();
  const ticks = 3 * 3600 * 60;
  for (let i = 0; i < ticks; i++) {
    rec.add({
      steer: Math.sin(i * 0.024) + 0.014 * Math.cos(i * 0.47),
      gas: 0.69 + 0.26 * Math.cos(i * 0.019),
      hand: i % 392 < 40,
      brake: i % 331 < 48,
    });
  }
  const original = Buffer.from(rec.pack(), 'base64');
  assert.equal(inspectRecording(original), ticks);
  assert.ok(original.length > 680000);
  const body = await rec.upload();
  assert.equal(body.encoding, 'deflate');
  assert.ok(body.recording.length < 975000);
  assert.ok(inflateSync(Buffer.from(body.recording, 'base64')).equals(original));
});
