import test from 'node:test';
import assert from 'node:assert/strict';
import { axes } from '../src/controller.js';
import { Prix } from '../src/gp/race.js';
import { HZ, sample, wall } from '../src/gp/spec.js';
import { pitDistance, pitPath, PIT_CALL_END, PIT_ENTRY_END, PIT_LIMIT } from '../src/gp/pit.js';
import { tracks, outerBarrier, pitDivider, PIT_WALL_START, PIT_WALL_END } from '../src/gp/tracks.js';

function approach(track, options = {}, pastSign = 12) {
  const race = new Prix({ track: track.key, laps: 3, ...options });
  const c = race.me;
  const s = track.length - track.pitIn + pastSign;
  Object.assign(c, { s, h: sample(track, s).h, d: track.pitSide * (track.width / 2 - 2), v: 60 / 3.6 });
  return race;
}

test('Въезд и выезд открыты до внешнего отбойника. У боксов остаётся сплошной разделитель', () => {
  for (const t of tracks) {
    for (const s of [-t.pitIn, -t.pitIn + 16, PIT_WALL_START - 1, PIT_WALL_END, t.pitOut - 7]) {
      const at = t.length + s;
      assert.equal(wall(t, at, t.pitSide), outerBarrier(t, at, t.pitSide), t.key);
      assert.equal(wall(t, at, -t.pitSide), outerBarrier(t, at, -t.pitSide), t.key);
      assert.ok(wall(t, at, t.pitSide) > pitDivider(t) + 4, t.key);
    }
    for (const s of [PIT_WALL_START, -42, 0, PIT_WALL_END - 1]) {
      assert.equal(wall(t, t.length + s, t.pitSide), pitDivider(t), t.key);
    }
  }
});

test('Рулём и джойстиком можно въехать без заявки с обеих сторон на всех автодромах', () => {
  for (const t of tracks)
    for (const touch of [false, true]) {
      const r = approach(t),
        c = r.me;
      const cmd = touch ? axes(0.55 * t.pitSide, 0.82) : { gas: 1, steer: t.pitSide };
      const tyre = r.advice();
      for (let i = 0; i < 3 * HZ && !c.pitting; i++) r.step(cmd);
      assert.ok(c.pitting, t.key);
      assert.equal(c.pitting.type, tyre, t.key);
      assert.equal(c.lastWall, -5, t.key);
      assert.equal(c.front, 0, t.key);
      assert.equal(c.warnings, 0, t.key);
      assert.ok(Math.abs(c.d - pitPath(t, c.s, c.pitting)) < 1e-6, t.key);
      let serviced = false;
      for (let i = 0; i < 48 * HZ && c.pitting; i++) {
        const before = c.d;
        r.step({});
        if (c.pitting?.phase === 'stop') serviced = true;
        if (c.s >= t.length + PIT_WALL_START && c.s < t.length + PIT_WALL_END) {
          assert.ok(c.d * t.pitSide > pitDivider(t) + 1.3, t.key);
          assert.ok(c.v <= PIT_LIMIT + 0.01, t.key);
        }
        assert.ok(Math.abs(c.d - before) < 0.6, t.key);
      }
      assert.ok(serviced, t.key);
      assert.equal(c.pitting, null, t.key);
      assert.equal(c.lap, 2, t.key);
      assert.equal(c.tyre, tyre, t.key);
      assert.equal(c.stops, 1, t.key);
      assert.equal(c.pen, 0, t.key);
      assert.equal(r.hasStrategy(), true, t.key);
    }
});

test('После знака ещё можно вызвать команду. При позднем выборе нет скачка в сторону', () => {
  for (const t of tracks) {
    const r = approach(t, {}, t.pitIn + PIT_CALL_END - 2),
      c = r.me;
    c.d = -t.pitSide * (t.width / 2 - 1);
    c.v = 59;
    assert.equal(pitDistance(r), 0, t.key);
    r.step({ gas: 1, pit: 'S' });
    assert.equal(c.pitting?.type, 'S', t.key);
    const start = c.d;
    r.step({});
    assert.ok(Math.abs(c.d - start) < 0.1, t.key);
    while (c.s < t.length + PIT_WALL_START && r.tick < 4 * HZ) r.step({});
    assert.ok(c.d * t.pitSide > pitDivider(t) + 1.3, t.key);
  }
});

test('После закрытия автозаезда пунктир ещё можно пересечь передним колесом', () => {
  for (const t of tracks) {
    const r = approach(t, {}, t.pitIn + PIT_ENTRY_END - 2),
      c = r.me;
    c.d = (pitDivider(t) - 0.8) * t.pitSide;
    c.yaw = 0.09 * t.pitSide;
    assert.ok(pitDistance(r) > 0, t.key);
    r.step({ steer: t.pitSide, gas: 0.4 });
    assert.ok(c.d * t.pitSide < pitDivider(t), t.key);
    assert.ok(c.pitting, t.key);
    assert.equal(c.pitting.line, t.length, t.key);
    while (c.s < t.length + PIT_WALL_START && r.tick < 2 * HZ) r.step({});
    assert.ok(c.d * t.pitSide > pitDivider(t) + 1.3, t.key);
    assert.equal(c.front, 0, t.key);
  }
});

test('Обычная траектория, обратный ход, отмена и проезд мимо въезда не заводят машину в боксы', () => {
  for (const t of tracks) {
    const r = approach(t),
      c = r.me;
    r.request('H');
    for (const d of [t.width / 2 - 0.1, t.width / 2 + 0.16, pitDivider(t) - 0.25, -t.width / 2]) {
      c.d = d * t.pitSide;
      r.step({ pit: null, gas: 1 });
      assert.equal(c.pitting, null, t.key);
      assert.equal(c.request, null, t.key);
      assert.equal(c.lastWall, -5, t.key);
    }
    c.v = -4;
    c.d = t.pitSide * (pitDivider(t) + 0.1);
    r.step({ brake: true });
    assert.equal(c.pitting, null, t.key);
    c.s = t.length + PIT_ENTRY_END + 1;
    c.h = sample(t, c.s).h;
    c.d = 0;
    c.v = 22;
    r.step({ pit: 'S' });
    assert.equal(c.pitting, null, t.key);
    assert.equal(c.request, 'S', t.key);
    assert.ok(pitDistance(r) > t.length - t.pitIn, t.key);
  }
});

test('В спринте, на финишном круге и в режиме асфальта въезд закрыт', () => {
  for (const t of tracks)
    for (const options of [{ laps: 1 }, { laps: 3 }, { mode: 'asphalt', vehicle: 11 }]) {
      const r = approach(t, options),
        c = r.me;
      if (options.laps === 3) {
        c.lap = 3;
        c.s += 2 * t.length;
      }
      assert.equal(pitDistance(r), Infinity);
      c.d = t.pitSide * (pitDivider(t) + 0.1);
      r.step({ pit: 'H', gas: 1, steer: t.pitSide });
      assert.equal(c.pitting, null, t.key);
      assert.equal(c.request, null, t.key);
      assert.ok(Math.abs(c.d) < pitDivider(t), t.key);
    }
});
