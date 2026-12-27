import test from 'node:test';
import assert from 'node:assert/strict';
import { createEffects, flyby, perspective } from '../src/combat-audio.js';
import { weapons } from '../src/armory.js';

const me = { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: -20 };
test('Стерео следует за машиной, вдали звук запаздывает и глохнет', () => {
  const pos = { x: 5, y: 0, z: 0 };
  const near = perspective(me, pos);
  const far = perspective(me, { ...pos, x: 61 });
  assert.ok(near.pan > 0 && perspective({ ...me, h: Math.PI }, pos).pan < 0);
  assert.ok(near.delay < far.delay && near.level > far.level && near.cutoff > far.cutoff);
  assert.equal(perspective(me, me).pan, 0);
});

test('Пролёт звучит только у борта. Прямое попадание и далёкий снаряд не свистят', () => {
  const shot = { x: 2, y: 1.1, z: -6, vx: 0, vy: 0, vz: 161, id: 1 };
  assert.ok(flyby(me, shot).pan > 0);
  assert.ok(flyby(me, { ...shot, x: -3 }).pan < 0);
  for (const changes of [{ x: 0 }, { x: 11 }, { z: 18 }, { z: -50 }])
    assert.equal(flyby(me, { ...shot, ...changes }), undefined);
});

function mixer() {
  const clips = new Map(),
    voices = [];
  const node = () => ({
    connect(to) {
      return to;
    },
    disconnect() {
      this.disconnected = true;
    },
    gain: {},
    pan: {},
    frequency: {},
    Q: {},
    playbackRate: {},
    start(time) {
      this.at = time;
      voices.push(this);
    },
    stop() {
      this.onended();
    },
  });
  const ctx = {
    currentTime: 1,
    createBufferSource: node,
    createGain: node,
    createBiquadFilter: node,
    createStereoPanner: node,
  };
  const effects = createEffects(ctx, node(), (code, rate) => {
    const bytes = Buffer.from(code, 'base64');
    assert.equal(rate, 32000);
    assert.ok(bytes.length > 960 && bytes.length < 96000);
    clips.set(code, bytes);
    return bytes;
  });
  const battle = { seq: 0, events: [], shots: [] };
  const race = { city: true, battle, frame: 1 };
  const event = (data) => battle.events.push({ ...me, at: race.frame, seed: ++battle.seq, ...data });
  const mix = () => effects.battle(race, me);
  return { ctx, clips, voices, effects, race, battle, event, mix };
}

test('В обычных гонках загружаются только контакты, в бою добавляется оружие', async () => {
  const { clips, voices, effects, mix } = mixer();
  assert.equal(clips.size, 0);
  assert.equal(effects.crash(0.5, me, 'Wall', me), false);
  await effects.prepare(false);
  const contacts = clips.size;
  assert.ok(contacts > 0 && mix() === false);
  assert.ok(effects.crash(0.6, { ...me, v: 22 }, 'Wall', me));
  assert.ok(voices.length >= 2);
  await effects.prepare(true);
  assert.ok(clips.size > contacts);
  assert.ok(mix());
  const count = clips.size;
  await effects.prepare(true);
  assert.equal(clips.size, count);
});

test('Шесть видов оружия, очередь, лимит голосов и возврат после паузы', async () => {
  const { ctx, voices, effects, race, battle, event, mix } = mixer();
  await effects.prepare(true);
  for (const { id } of weapons) {
    const start = voices.length;
    event({ type: 'fire', i: 0, id });
    mix();
    assert.ok(voices.length > start);
    const after = voices.length;
    mix();
    assert.equal(voices.length, after);
    race.frame += 6;
  }
  assert.ok(effects.engineLevel() < 0.6);
  effects.stop();
  assert.ok(voices.every((v) => v.disconnected));
  const stop = voices.length;
  event({ type: 'fire', i: 0, id: 1 });
  effects.resume(battle);
  mix();
  assert.equal(voices.length, stop);
  race.city = false;
  event({ type: 'fire', i: 0, id: 1 });
  race.frame += 6;
  event({ type: 'fire', i: 0, id: 1 });
  mix();
  assert.ok(Math.abs(voices[stop].at + 0.05 - voices.at(-1).at) < 0.001);
  for (let n = 0; n < 50; n++) event({ type: 'spark', hit: true, target: 0, i: 1 });
  event({ type: 'boom', i: 1, id: 4 });
  event({ type: 'wreck', i: 0 });
  mix();
  assert.ok(voices.filter((v) => !v.disconnected).length <= 36);
  ctx.currentTime += 1;
  assert.ok(effects.engineLevel() > 0.6);
  effects.stop();
  assert.ok(voices.every((v) => v.disconnected));
});
