import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleRace, collected, supplyPass, supplies } from '../src/battle.js';
import { kitCode, kitFromCode, validKit, weapons, rebootTicks } from '../src/armory.js';
import { recorder, recordedKit, recordingTicks, reader, MAX_TICKS } from '../src/recording.js';
import { HZ } from '../src/race.js';
import { LAP } from '../src/circuit.js';
import { START, FINISH } from '../src/plan.js';
import { vehicles } from '../src/vehicles.js';
import { createFinishShot } from '../src/finish-shot.js';
import {
  verifyRun,
  CITY_BATTLE,
  SNOW_BATTLE,
  CITY_CONTACT,
  SNOW_CONTACT,
  editions,
  validSetup,
  ghostTrack,
} from '../src/replay.js';

test('Оба боевых заезда используют автопарк своей трассы. Обычные рекорды не пересекаются с боем', () => {
  for (const [combat, original] of [
    [CITY_BATTLE, CITY_CONTACT],
    [SNOW_BATTLE, SNOW_CONTACT],
  ]) {
    assert.deepEqual(editions(combat), [combat]);
    assert.ok(!editions(original).includes(combat));
    for (const { id } of vehicles) {
      assert.equal(validSetup(combat, id), validSetup(original, id));
      if (!validSetup(combat, id)) continue;
      const race = new BattleRace(combat === CITY_BATTLE, id);
      assert.equal(race.vehicle, id);
      assert.equal(new Set(race.grid).size, 4);
      race.tick({ fire: true, heavy: true });
      assert.equal(race.battle.units[0].shots, 2);
    }
  }
});

test('Все девять пар оружия и обе коробки воспроизводят независимые нажатия и длительности', () => {
  for (let n = 0; n < 9; n++)
    for (const manual of [true, false]) {
      const kit = kitFromCode(n);
      assert.ok(validKit(kit));
      assert.equal(kitCode(kit), n);
      const rec = recorder(manual, kit);
      for (let i = 0; i < 30 * HZ; i++)
        rec.add(
          { steer: -1, gas: 1, fire: i < 88 || i === 316, heavy: i % 4 === 0, shift: i === 1 ? 1 : 0 },
          i === 698,
        );
      const text = rec.value(),
        next = reader(text);
      assert.equal(recordingTicks(text), 30 * HZ);
      assert.deepEqual(recordedKit(text), kit);
      for (let i = 0; i < 30 * HZ; i++) {
        const input = next(i);
        assert.equal(input.fire, i < 88 || i === 316);
        assert.equal(input.heavy, i % 4 === 0);
        assert.equal(input.shift, manual && i === 1 ? 1 : 0);
        assert.equal(input.recover, i === 698);
        assert.equal(input.gas, 1);
        assert.equal(input.steer, -1);
      }
    }
  for (const kit of [[1, 1], [0, 6], new Array(2), [0, null], [0.5, 4], [1, 3, 5]]) {
    assert.ok(!validKit(kit));
    assert.throws(() => new BattleRace(true, 1, { kit }));
  }
  const rec = recorder(false, [0, 3]);
  for (let i = 0; i < MAX_TICKS; i++) rec.add({ fire: i % 2 === 0 });
  assert.equal(recordingTicks(rec.value()), MAX_TICKS);
  assert.equal(recordingTicks(rec.value().replace('!BAA', '!BAJ')), 0);
  assert.equal(recordingTicks(rec.value() + 'AAAA'), 0);
});

test('Снаряды у всех пилотов летят строго по оси кузова, в том числе в заносе. Ракета не доворачивает', () => {
  for (let kit = 0; kit < 9; kit++) {
    const race = new BattleRace(true, 1, { kit: kitFromCode(kit) });
    for (let i = 0; i < 4; i++) {
      const car = race.cars[i],
        h = car.h + 0.29;
      // Направление скорости почти поперёк курса, соперники сбоку.
      Object.assign(car, { h, vx: 46 * Math.cos(h), vz: 46 * Math.sin(h), sl: 1.04, p: 0.06, q: 0.08 });
      race.fire(i, 0);
      race.fire(i, 1);
      car.h += 0.4;
      for (const shell of race.battle.shots.filter((s) => s.owner === i)) {
        const v = weapons[shell.id].speed;
        assert.ok(Math.abs(shell.vx - v * Math.sin(h)) < 1e-8);
        assert.ok(Math.abs(shell.vz + v * Math.cos(h)) < 1e-8);
        const { vx, vz } = shell;
        for (let tick = 0; tick < 4; tick++) {
          race.cars[(i + 1) % 4].x += 0.14;
          race.fly(shell);
          assert.equal(shell.vx, vx);
          assert.equal(shell.vz, vz);
        }
      }
    }
  }
});

test('Выстрел мимо соперника не засчитывается. Пули и взрывы наносят урон, стрелок не задевает себя', () => {
  const race = new BattleRace(true),
    [player, other] = race.battle.units;
  const [a, b] = race.cars;
  const offset = (d) =>
    Object.assign(b, {
      h: a.h,
      y: a.y,
      x: a.x + Math.sin(a.h) * 7 + Math.cos(a.h) * d,
      z: a.z - Math.cos(a.h) * 7 + Math.sin(a.h) * d,
    });
  for (let j = 2; j < 4; j++) race.times[j] = 1;
  offset(3.1);
  race.launch(0, 0);
  for (let i = 0; i < 8; i++) race.fly(race.battle.shots[0]);
  assert.equal(other.hp, 100);
  offset(0);
  race.launch(0, 0);
  for (let i = 0; i < 8; i++) if (!race.fly(race.battle.shots[1])) break;
  assert.ok(other.hp < 100);
  race.impact({ x: b.x + 0.4, y: b.y + 0.71, z: b.z, owner: 0, id: 3 }, 1);
  assert.equal(player.hp, 100);
  assert.ok(other.hp < 35);
  race.impact({ x: b.x, y: b.y + 0.71, z: b.z, owner: 0, id: 4 }, -1);
  assert.equal(other.hp, 0);
  assert.equal(player.kills, 1);
  assert.ok(race.battle.events.some((e) => e.type === 'wreck'));
});

test('Запас и скорострельность всех видов оружия ограничены. Ручной возврат на трассу не пополняет их', () => {
  for (let k = 0; k < 9; k++) {
    const r = new BattleRace(true, 1, { kit: kitFromCode(k) });
    const u = r.battle.units[0];
    for (let slot = 0; slot < 2; slot++) {
      const gear = weapons[u.kit[slot]];
      r.fire(0, slot);
      r.fire(0, slot);
      assert.equal(u.ammo[slot], gear.size - (gear.id === 2 ? 2 : 1));
      for (let j = 0; j < gear.size + 1; j++) {
        r.frame += gear.interval;
        r.fire(0, slot);
      }
      assert.equal(u.ammo[slot], 0);
    }
    assert.equal(
      u.shots,
      u.kit.reduce((n, id) => n + weapons[id].size, 0),
    );
    u.hp = 27;
    r.recover();
    assert.deepEqual(u.ammo, [0, 0]);
    assert.equal(u.hp, 27);
  }
});

for (const city of [true, false]) {
  const mode = city ? 'Порт' : 'Снег';
  test(mode + ' · разные пилоты подбирают один ящик независимо. Ремонт, лимит и новый круг', () => {
    const r = new BattleRace(city),
      b = r.battle;
    const boxes = supplies(city);
    assert.ok(boxes.every((box) => box.s > (city ? 0 : START) && box.s < (city ? LAP : FINISH)));
    const ammo = b.boxes.find((box) => !box.repair),
      repair = b.boxes.find((box) => box.repair);
    for (const i of [1, 0]) {
      const u = b.units[i],
        car = r.cars[i];
      Object.assign(car, { s: ammo.s, d: ammo.d, y: ammo.y });
      r.pickup(i);
      assert.equal(u.boxes, 0);
      u.ammo = [0, 0];
      r.pickup(i);
      assert.deepEqual(
        u.ammo,
        u.kit.map((id) => weapons[id].refill),
      );
      assert.ok(collected(ammo, i, 0));
      u.ammo = [0, 0];
      r.pickup(i);
      assert.deepEqual(u.ammo, [0, 0]);
      if (city) {
        car.s += LAP;
        assert.equal(supplyPass(ammo, car, city), 1);
        r.pickup(i);
        assert.ok(collected(ammo, i, 1));
        assert.ok(u.ammo[0] > 0 && u.ammo[1] > 0);
      }
      u.hp = 89;
      Object.assign(car, { s: repair.s, d: repair.d, y: repair.y });
      r.pickup(i);
      assert.equal(u.hp, 100);
      assert.ok(collected(repair, i, 0));
    }
  });
  test(mode + ' · взрыв исключает столкновения на 2,5 секунды, возврат на своём месте с защитой', () => {
    const r = new BattleRace(city),
      u = r.battle.units[0],
      s = r.cars[0].s;
    u.ammo = [5, 1];
    r.destroy(0, 1);
    assert.equal(r.physics.bodies[0].isActive(), false);
    assert.equal(r.fork().physics.bodies[0].isActive(), false);
    assert.equal(u.lost, 1);
    for (let j = 0; j < rebootTicks - 1; j++) {
      r.recover();
      r.tick({ fire: true, heavy: true, gas: 1 });
    }
    assert.equal(u.down, 1);
    assert.equal(r.cars[0].s, s);
    assert.deepEqual(u.ammo, [5, 1]);
    r.tick();
    assert.ok(u.shield > 0);
    assert.ok(r.physics.bodies[0].isActive());
    assert.equal(u.hp, 100);
    r.damage(0, { id: 3, owner: 1 }, 1000);
    assert.equal(u.hp, 100);
    assert.ok(r.cars[0].forward > 0);
  });
  test(
    mode + ' · сервер проверяет полный бой, принимает финиш, отклоняет запись обычной гонки и наоборот',
    async () => {
      const version = city ? CITY_BATTLE : SNOW_BATTLE,
        normal = city ? CITY_CONTACT : SNOW_CONTACT;
      const name = city ? 'port' : 'snow',
        id = city ? 1 : 0;
      const text = readFileSync(new URL('./input/' + name + '-battle.txt', import.meta.url), 'utf8').trim();
      const ms = city ? 100736 : 63310;
      assert.equal(await verifyRun(text, async () => {}, normal, id), null);
      assert.equal(await verifyRun('B'.repeat(6581), async () => {}, version, id), null);
      assert.equal(await verifyRun(text, async () => {}, version, id, [{}]), null);
      const result = await verifyRun(text, async () => {}, version, id);
      assert.equal(result.ms, ms);
      const at = ghostTrack(result.frames, ms, version);
      assert.ok(at(ms / 1000).finished);
      const race = new BattleRace(city, id, { kit: recordedKit(text) });
      const read = reader(text);
      for (let i = 0; i < recordingTicks(text) && !race.done; i++) {
        const input = read(i);
        if (input.recover) race.recover();
        race.tick(input);
      }
      assert.ok(race.done);
      assert.equal(race.place, result.place);
      const u = race.battle.units[0];
      assert.ok(u.kills > 0 && u.lost && u.hits > 0 && u.boxes > 0);
      const time = race.time,
        last = createFinishShot(race, {}, false);
      while (!last.advance(0.04)) {}
      const order = last.classification(true);
      assert.equal(order[race.place - 1].i, 0);
      assert.equal(race.time, time);
      assert.equal(last.film.battle.units[0].shots, u.shots);
    },
  );
}
