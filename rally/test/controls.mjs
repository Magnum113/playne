import test from 'node:test';
import assert from 'node:assert/strict';
import { ManualRace } from '../src/manual.js';
import { recorder, reader, recordingTicks } from '../src/recording.js';
import { Prix } from '../src/gp/race.js';
import { drive, drivetrain } from '../src/gp/power.js';
import { circuits, sample, HZ } from '../src/gp/spec.js';
import { wingInfo, wings, zoneAt, straightZones } from '../src/gp/zones.js';
import {
  mustChange,
  pitDistance,
  pitGuide,
  pitMotion,
  serviceStage,
  PIT_CALL_END,
  WHEEL_OFF,
  WHEEL_ON,
} from '../src/gp/pit.js';
import { tape, inspectRecording, recordedCar, STRIDE } from '../src/gp/replay.js';

test('Пробел останавливает машину при зажатом газе, S сохраняет задний ход', () => {
  for (const city of [true, false]) {
    const r = new ManualRace(city);
    const c = r.cars[0];
    const run = (ticks, cmd) => {
      for (let i = 0; i < ticks; i++) r.tick(cmd);
    };
    run(180, { gas: 1 });
    assert.ok(c.forward > 6);
    run(480, { gas: 1, brake: true, holdBrake: true });
    assert.ok(Math.abs(c.forward) < 0.15);
    assert.equal(c.reverse, 0);
    run(120, { brake: true });
    assert.ok(c.forward < -0.5);
    run(150, { brake: true, holdBrake: true });
    assert.ok(Math.abs(c.forward) < 0.15);
  }
  for (const vehicle of [1, 11]) {
    const r = new Prix({ track: 'monza', vehicle, mode: 'asphalt' });
    const c = r.me;
    c.s = 44;
    c.v = 43;
    c.h = sample(r.track, c.s).h;
    for (let i = 0; i < 6 * HZ; i++) drive(r, c, { brake: true, holdBrake: true, gas: 1 });
    assert.equal(c.v, 0);
    assert.equal(c.gas, 0);
    for (let i = 0; i < HZ; i++) drive(r, c, { brake: true });
    assert.ok(c.v < -1);
    for (let i = 0; i < HZ; i++) drive(r, c, { holdBrake: true });
    assert.equal(c.v, 0);
  }
});

test('Запись удержания тормоза совместима с коробкой и обеими кнопками огня', () => {
  for (const manual of [true, false])
    for (const kit of [undefined, [0, 3]]) {
      const rec = recorder(manual, kit);
      for (let i = 0; i < 3755; i++)
        rec.add({ holdBrake: i < 95, brake: true, fire: i < 41, heavy: true, shift: i === 1 ? 1 : 0 });
      const text = rec.value(),
        next = reader(text);
      assert.equal(recordingTicks(text), 3755);
      for (let i = 0; i < 3755; i++) {
        const cmd = next(i);
        assert.equal(cmd.brake, true);
        assert.equal(!!cmd.holdBrake, i < 95);
        assert.equal(cmd.shift, manual && i === 1 ? 1 : 0);
        if (kit) {
          assert.equal(cmd.fire, i < 41);
          assert.equal(cmd.heavy, true);
        }
      }
    }
  assert.equal(recordingTicks('!A' + '_fAg'.repeat(60)), 0);
});

test('Границы зон режима прямой на всех трассах, включая стык кругов и мокрое покрытие', () => {
  for (const t of circuits) {
    for (const water of [0, 0.5]) {
      const zones = straightZones(t, water);
      if (t.key === 'monaco' || (water && t.key === 'port')) assert.equal(zones.length, 0);
      else assert.ok(zones.length > 0, t.key);
      for (const z of zones) {
        assert.ok(z.start >= 0 && z.start < t.length && z.length > 50 && z.length < t.length, t.key);
        assert.equal(zoneAt(t, z.start - 0.01, water), null, t.key);
        assert.equal(zoneAt(t, z.start, water), z);
        assert.equal(zoneAt(t, z.start + z.length - 0.01 - t.length, water), z);
        assert.equal(zoneAt(t, z.start + z.length, water), null, t.key);
        for (let i = 0; i < z.length; i += 7) if (water) assert.ok(zoneAt(t, z.start + i, 0), t.key);
      }
    }
  }
  const r = new Prix({ track: 'monza' });
  assert.equal(zoneAt(r.track, -46, 0), zoneAt(r.track, 1, 0));
  assert.equal(wingInfo(new Prix({ track: 'monaco' })).state, 'none');
});

test('Shift срабатывает на одно нажатие в зоне и сбрасывается при тормозе, флаге, дожде и повреждениях', () => {
  const r = new Prix({ track: 'monza' }),
    c = r.me;
  const normal = {
    s: 260,
    gas: 1,
    brake: 0,
    v: 50,
    water: 0,
    front: 0,
    rear: 0,
    pitting: null,
    d: 0,
    yaw: 0,
  };
  Object.assign(c, normal, { s: 650 });
  assert.equal(wings(r, c, true), false);
  assert.equal(wingInfo(r).state, 'next');
  Object.assign(c, normal);
  assert.equal(wings(r, c, false), false);
  assert.equal(wingInfo(r).state, 'ready');
  assert.equal(wings(r, c, true), true);
  assert.equal(wingInfo(r).state, 'open');
  assert.equal(wings(r, c, false), true);
  assert.equal(wings(r, c, true), false);
  for (const reason of [
    { gas: 0.2 },
    { brake: 1 },
    { front: 0.82 },
    { rear: 0.8 },
    { water: 0.92 },
    { d: 33 },
    { yaw: 0.57 },
    { pitting: {} },
    { s: 555 },
  ]) {
    Object.assign(c, normal);
    assert.equal(wings(r, c, true), true);
    Object.assign(c, reason);
    assert.equal(wings(r, c, false), false);
    assert.equal(wings(r, c, true), false);
  }
  Object.assign(c, normal);
  r.sc = {};
  assert.equal(wings(r, c, true), false);
  r.sc = null;
  r.yellow = 3;
  assert.equal(wings(r, c, true), false);
  r.yellow = 0;
  c.single = false;
  assert.equal(wings(r, c, true), false);
});

test('Активные крылья уменьшают сопротивление. На мокрой трассе открывается только переднее', () => {
  const acceleration = (water, open) => {
    const c = new Prix({ track: 'monza' }).me;
    Object.assign(c, { v: 74, gear: 7, water });
    let a;
    for (let i = 0; i < 26; i++) a = drivetrain(c, 1, 0, false, open, false, 0, false);
    assert.equal(c.aero, +(open && !water));
    assert.equal(c.flap, +open);
    return a;
  };
  assert.ok(acceleration(0, true) > acceleration(0, false) + 1);
  assert.ok(acceleration(0.35, true) > acceleration(0.35, false));
});

test('Запись Гран-при хранит импульс крыла, удержание тормоза и прежние скорости призрака', () => {
  const rec = tape();
  assert.equal(rec.add({ drs: true }).drs, true);
  for (let i = 0; i < 2800; i++) assert.equal(rec.add({ holdBrake: true }).brake, true);
  const bytes = Buffer.from(rec.pack(), 'base64');
  assert.equal(inspectRecording(bytes), 2801);
  bytes.writeUInt32LE((bytes.readUInt32LE(4) & ~4096) >>> 0, 4);
  assert.equal(inspectRecording(bytes), 0);
  const frames = Buffer.alloc(STRIDE * 4);
  const flag = 16384;
  [-399, 9172, flag + 8231, -flag - 5678].forEach((v, i) => frames.writeInt16LE(v, i * STRIDE + 8));
  const ghost = recordedCar({ frames });
  assert.equal(ghost.at(0).v, -3.99);
  assert.equal(ghost.at(0.1).aero, 0);
  assert.equal(ghost.at(0.2).v, 82.31);
  assert.equal(ghost.at(0.2).aero, 1);
  assert.equal(ghost.at(0.3).v, 56.78);
  assert.equal(ghost.at(0.3).flap, 1);
  assert.equal(ghost.at(0.3).aero, 0);
});

test('После пропуска въезда подсказка считает расстояние до следующего, на финишном круге боксы закрыты', () => {
  const r = new Prix({ track: 'monza', laps: 3 }),
    c = r.me,
    t = r.track,
    first = t.length - t.pitIn;
  assert.equal(pitDistance(r), first - c.s);
  c.s = first - 12;
  assert.equal(pitDistance(r), 12);
  assert.equal(mustChange(r), false);
  c.s = first + 2;
  assert.equal(pitDistance(r), 0);
  assert.equal(mustChange(r), false);
  c.s = t.length + PIT_CALL_END;
  assert.equal(pitDistance(r), first + t.length - c.s);
  assert.equal(mustChange(r), true);
  c.s += t.length;
  assert.equal(pitDistance(r), Infinity);
  assert.equal(mustChange(r), false);
  r.request('H');
  assert.equal(c.request, null);
  assert.equal(pitDistance(new Prix({ track: 'monza', laps: 1 })), Infinity);
});

test('Отмена вызова убирает дальнюю подсказку и сохраняет указатель у въезда', () => {
  const r = new Prix({ track: 'monza', laps: 3 });
  const guide = (distance, needed = false) => pitGuide(r, distance, needed, 2.7);
  assert.equal(guide(4500), null);
  r.request('H');
  assert.equal(guide(4500), 0);
  assert.equal(guide(320), 0.5);
  r.request(null);
  assert.equal(guide(4500), null);
  assert.equal(guide(500), null);
  assert.equal(guide(500, true), 1 - 500 / 640);
  assert.equal(guide(175), 0.5);
  r.request('S');
  assert.equal(guide(Infinity), null);
  r.time = 3;
  assert.equal(guide(4500), null);
  assert.equal(guide(320), 0.5);
});

test('Штраф, снятие колёс, установка, ремонт и выпуск идут в заданной последовательности', () => {
  const r = new Prix({ track: 'interlagos', laps: 3 }),
    c = r.me;
  Object.assign(c, { s: r.track.length - r.track.pitIn, front: 0.46, pen: 3, request: 'H', v: 31 });
  r.enter(c, r.track.length);
  const pit = c.pitting,
    stages = new Set();
  while (pit.phase === 'in' && c.pitLane < 40) r.service(c);
  assert.equal(pit.phase, 'stop');
  let last = 0;
  while (pit.phase === 'stop' && pit.time < 18) {
    const motion = pitMotion(pit);
    stages.add(serviceStage(pit, c.service));
    assert.ok(motion.wheels >= last);
    last = motion.wheels;
    if (pit.time < pit.pen) {
      assert.equal(motion.lift, 0);
      assert.equal(c.service, 0);
      assert.equal(c.tyre, 'M');
    }
    if (c.service >= WHEEL_OFF && c.service < WHEEL_ON) assert.ok(motion.lift > 0.08);
    if (c.service >= WHEEL_ON) assert.equal(c.tyre, 'H');
    if (motion.repair > 0.5) assert.equal(c.service, 1);
    r.service(c);
  }
  assert.deepEqual(
    [...stages],
    ['Штраф', 'Подъём', 'Снятие колёс', 'Установка', 'Затяжка гаек', 'Замена крыла', 'Спуск'],
  );
  assert.equal(pit.phase, 'out');
  assert.equal(c.pen, 0);
  assert.equal(c.front, 0);
  assert.equal(c.stops, 1);
  assert.ok(c.pitTime >= pit.pen + pit.duration && c.pitTime - pit.pen - pit.duration < 1 / HZ);
});

test('На последнем метре зоны крылья закрываются без повторного нажатия, сектор засчитывается между тактами', () => {
  const r = new Prix({ track: 'monza', vehicle: 11, pro: true });
  const c = r.me;
  c.s = 544.75;
  c.h = sample(r.track, c.s).h;
  c.d = 0;
  c.v = 63;
  c.gear = 6;
  r.step({ gas: 1, drs: true });
  assert.ok(c.s > 545);
  assert.equal(c.drs, false);
  assert.equal(wingInfo(r).state, 'next');
  c.s = 1401;
  c.h = sample(r.track, c.s).h;
  r.step({ gas: 1 });
  assert.equal(c.drs, false);
  r.step({ gas: 1, drs: true });
  assert.equal(c.drs, true);
  r.step({ gas: 1, holdBrake: true });
  assert.equal(c.drs, false);
  const marker = r.track.length / 3;
  c.s = marker - 0.3;
  c.h = sample(r.track, c.s).h;
  r.step({ gas: 1 });
  assert.equal(c.sectors.length, 1);
  assert.ok(c.sectors[0] > r.time - 1 / HZ && c.sectors[0] < r.time);
});
