import test from 'node:test';
import assert from 'node:assert/strict';
import { acousticZone, relativeMotor, roadImpulse } from '../src/acoustics.js';
import { nearby, impactSounds, trafficSound } from '../src/gp/traffic.js';
import { circuits } from '../src/gp/spec.js';
import { Prix } from '../src/gp/race.js';

const zero = { x: 0, y: 0, z: 0, vx: 0, vz: 0, h: 0 };
const where = (x, z = 0) => ({ ...zero, x, z });
const circuit = (key) => circuits.find((t) => t.key === key);

test('Доплер учитывает относительное движение, поворот пилота меняет сторону и фильтр', () => {
  const moving = { ...zero, vz: -38 };
  const approaching = relativeMotor(moving, { ...where(0, -11), vz: -22 });
  const leaving = relativeMotor(moving, { ...where(0, -11), vz: -55 });
  assert.ok(approaching.rate > 1 && leaving.rate < 1);
  assert.equal(relativeMotor(moving, { ...where(0, -11), vz: -38 }).rate, 1);
  assert.equal(relativeMotor(zero, where(-3)).pan, -relativeMotor(zero, where(3)).pan);
  assert.ok(relativeMotor({ ...zero, h: Math.PI }, where(-3)).pan > 0.8);
  assert.ok(relativeMotor(zero, where(0, -7)).filter > relativeMotor(zero, where(0, 7)).filter);
  assert.equal(relativeMotor(zero, where(95)).level, 0);
  assert.ok(Object.values(relativeMotor(zero, zero)).every(Number.isFinite));
});

test('Ближайшие моторы не переключаются из-за сантиметров. Сходы, пит-бокс и верхняя эстакада молчат', () => {
  const poses = [zero, where(4), where(2), where(6), where(1), where(1), where(1), where(1), where(120)];
  poses[7].y = 11;
  const cars = [{}, {}, {}, {}, { dnf: true }, { finish: 22 }, { pitting: { phase: 'stop' } }, {}, {}];
  const rows = [],
    pool = [];
  const selected = (on) => nearby(cars, poses, new Set(on), 2, rows, pool).map((x) => x.index);
  assert.deepEqual(selected([]), [2, 1]);
  assert.deepEqual(selected([3]), [3, 2]);
  poses[3].x = 16;
  assert.deepEqual(selected([3]), [2, 1]);
  assert.equal(pool.length, 3);
  assert.deepEqual(nearby(cars, null, new Set(), 2, rows, pool), []);
});

test('Въезды в тоннели Порта и Монако совпадают на каждом круге, на пит-лейне нет звука поребрика', () => {
  const monaco = circuit('monaco'),
    monza = circuit('monza');
  for (const [route, s] of [
    [monaco, 1720],
    [circuit('port'), 645],
  ]) {
    for (const lap of [-1, 0, 1, 2]) {
      assert.equal(acousticZone(route, { s: s + lap * route.length, d: 0 }).tunnel, 1);
      assert.equal(acousticZone(route, { s: s - 260 + lap * route.length, d: 0 }).tunnel, 0);
    }
  }
  assert.ok(acousticZone(monza, { s: 557, d: 0 }).pan < 0);
  assert.ok(acousticZone(monza, { s: 1834, d: 0 }).pan > 0);
  const c = { s: 110, d: monza.width * 0.5 + 0.35 };
  assert.equal(acousticZone(monza, c).curb, 1);
  assert.equal(acousticZone(monza, { ...c, pitting: { phase: 'stop' } }).curb, 0);
  assert.equal(acousticZone(monza, { ...c, d: c.d + 2 }).edge, 1);
  assert.equal(acousticZone(monza, { ...c, d: c.d + 2, inLane: true }).edge, 0);
  assert.ok(acousticZone(null, { s: 601 }, true).wall > acousticZone(null, { s: 450 }, true).wall);
  for (const t of circuits) {
    for (const s of [-42, 0, 0.69 * t.length, t.length * 2]) {
      assert.ok(Object.values(acousticZone(t, { s, d: 4 })).every(Number.isFinite), t.key);
    }
  }
});

test('Один двухканальный отклик на контекст, с задержкой первого отражения и коротким мобильным хвостом', () => {
  for (const compact of [false, true])
    for (const sampleRate of [32000, 44100, 48000, 96000]) {
      const ctx = {
        sampleRate,
        createBuffer(channels, length, rate) {
          const samples = Array.from({ length: channels }, () => new Float32Array(length));
          return { duration: length / rate, getChannelData: (i) => samples[i] };
        },
      };
      const response = roadImpulse(ctx, compact);
      assert.equal(response, roadImpulse(ctx, compact));
      assert.equal(response.duration, compact ? 0.26 : 0.46);
      const l = response.getChannelData(0),
        r = response.getChannelData(1);
      assert.ok(l.slice(0, Math.floor(sampleRate * 0.02)).every((x) => x === 0));
      const energy = (a) => a.reduce((s, x) => s + x * x, 0);
      const a = energy(l),
        b = energy(r);
      assert.ok(a > 0.08 && b > 0.08 && Math.max(a, b) < 1.9 * Math.min(a, b));
      assert.ok(energy(l.map((x, i) => x - r[i])) > 0.008);
      assert.ok(energy(r.slice(-80)) < 0.00012);
    }
});

test('Один удар между двумя болидами не дублирует запись звука и сохраняет оба события для физики', () => {
  const r = new Prix({ track: 'monza', vehicle: 11, laps: 1 });
  r.time = 20;
  const crash = (id, s, d, location, side, impact) => ({
    id,
    s,
    d,
    location,
    side,
    impact,
    v: 44,
    kind: 'crash',
  });
  r.me.s = r.track.length - 2.5;
  r.me.d = 0;
  r.events = [
    crash(1, 2.52, 0, 'rear', -1, 18),
    crash(0, r.me.s, 0, 'front', 1, 21),
    crash(2, 500, 0, 'front', 1, 27),
  ];
  const calls = [];
  impactSounds(r, (...args) => calls.push(args));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 21);
  assert.equal(calls[0][1].other, false);
  assert.equal(r.events.length, 3);
  r.events = [2, 3, 4, 5].map((i) => crash(i, i * 8, 0, 'front', 1, 28));
  r.cars[2].lastWall = r.time;
  impactSounds(r, (...args) => calls.push(args));
  assert.equal(calls.length, 4);
  assert.equal(calls[1][1].wall, true);
});

test('При смене группы соперников и выключении звука освобождаются все зацикленные источники', () => {
  const voices = [];
  function node() {
    const param = () => ({
      value: 0,
      setTargetAtTime(x) {
        assert.ok(Number.isFinite(x));
        this.value = x;
      },
    });
    return {
      gain: param(),
      pan: param(),
      Q: param(),
      playbackRate: param(),
      frequency: param(),
      start() {
        this.on = true;
      },
      stop() {
        this.on = false;
        this.onended?.();
      },
      disconnect() {
        this.released = true;
      },
      connect(next) {
        return next;
      },
    };
  }
  const ctx = {
    currentTime: 0,
    createGain: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    createBufferSource() {
      const v = node();
      voices.push(v);
      return v;
    },
  };
  const mix = trafficSound(ctx, node(), () => ({ buffer: { duration: 1 }, rpm: 8500 }));
  const poses = [zero, where(4), where(5), where(6), where(20)];
  const cars = poses.map(() => ({ rpm: 9000, gas: 0.6 }));
  mix.update(cars, poses, false, false);
  assert.equal(voices.length, 3);
  ctx.currentTime = 0.1;
  poses[2].x = 80;
  mix.update(cars, poses, false, false);
  assert.equal(voices.length, 4);
  assert.equal(voices.filter((v) => v.on).length, 3);
  mix.stop();
  assert.ok(voices.every((v) => v.released && !v.on));
});
