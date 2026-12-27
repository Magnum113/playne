import { clamp } from './course.js';
import { HZ } from './race.js';

// Панорама поворачивается вместе с машиной. Вдали слышен в основном корпус
// удара, а не работа затвора. Положение фиксируем в момент события.
export function perspective(me, event) {
  const x = event.x - me.x,
    z = event.z - me.z;
  const distance = Math.hypot(x, z, event.y - me.y);
  const side = x * Math.cos(me.h) + z * Math.sin(me.h);
  return {
    distance,
    pan: clamp((side / Math.max(2.1, distance)) * 0.9, -0.9, 0.9),
    delay: Math.min(0.24, distance / 338),
    level: 1 / (1 + 0.09 * Math.max(0, distance - 2.6)),
    cutoff: 16000 / (1 + 0.078 * distance),
  };
}

// Короткое окно у слушателя. Учитываем реальную скорость обеих машин,
// а не положение прицела. Не свистим при прямом попадании и вдали.
export function flyby(me, shot) {
  const x = shot.x - me.x,
    z = shot.z - me.z,
    dx = shot.vx - me.vx,
    dz = shot.vz - me.vz;
  const t = -(x * dx + z * dz) / Math.max(1, dx * dx + dz * dz);
  if (t < -0.04 || t > 0.055) return;
  const px = x + dx * t,
    pz = z + dz * t;
  const distance = Math.hypot(px, pz, shot.y + shot.vy * t - me.y - 1.1);
  if (distance < 1.55 || distance > (shot.id > 2 ? 9 : 5)) return;
  const pan = (px * Math.cos(me.h) + pz * Math.sin(me.h)) / distance;
  return { pan: pan * 0.91, level: Math.min(1, 2.7 / distance) };
}

const panels = ['panelA', 'panelB', 'panelC'];
const chain = ['chainA', 'chainB', 'chainC'];
const rifles = ['rifleA', 'rifleB'];
const maxVoices = 36;
const direct = { pan: 0, level: 1, delay: 0, cutoff: 16000 };
const detune = () => 0.965 + Math.random() * 0.07;
const imports = {
  contacts: () => import('../sound/contacts.json', { with: { type: 'json' } }),
  combat: () => import('../sound/combat.json', { with: { type: 'json' } }),
};

export function createEffects(ctx, master, unpack) {
  const clips = new Map(),
    pending = new Map();
  const voices = new Set();
  const cannonIndex = [0, 0, 0, 0];
  const burstTimes = new Map();
  const closePasses = new WeakSet();
  let current,
    heard = 0,
    lastPass = -1,
    lastCrash = -1,
    hit = 0;
  let duckUntil = -1,
    firingUntil = -1;

  function load(bank) {
    if (!pending.has(bank)) {
      pending.set(
        bank,
        imports[bank]()
          .then((data) => {
            for (const [name, code] of Object.entries(data.default)) clips.set(name, unpack(code, 32000));
          })
          .catch(() => {
            // При потере сети остаётся синтетический звук. Следующий старт повторит загрузку.
            pending.delete(bank);
          }),
      );
    }
    return pending.get(bank);
  }
  function prepare(battle = false) {
    const base = load('contacts');
    return battle ? Promise.all([base, load('combat')]) : base;
  }

  function play(name, level, rate = 1, at = direct, offset = 0, important = false) {
    const buffer = clips.get(name);
    if (!buffer || at.level * level < 0.012) return;
    if (voices.size >= maxVoices) {
      if (!important) return;
      const oldest = voices.values().next().value;
      oldest.stop(ctx.currentTime + 0.006);
      voices.delete(oldest);
    }
    const node = ctx.createBufferSource();
    const vol = ctx.createGain();
    const panner = ctx.createStereoPanner();
    node.buffer = buffer;
    node.playbackRate.value = rate * detune();
    vol.gain.value = level * at.level;
    panner.pan.value = at.pan;
    node.connect(vol);
    let low;
    if (at.cutoff < 13700) {
      low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = at.cutoff;
      low.Q.value = -2;
      vol.connect(low).connect(panner);
    } else vol.connect(panner);
    panner.connect(master);
    voices.add(node);
    node.onended = () => {
      voices.delete(node);
      node.disconnect();
      vol.disconnect();
      low?.disconnect();
      panner.disconnect();
    };
    node.start(ctx.currentTime + at.delay + offset);
  }

  function crash(force, pos, kind, me) {
    if (!clips.has('crunch')) return false;
    const t = ctx.currentTime;
    const at = me && pos ? perspective(me, pos) : direct;
    if (at.distance > 83 || (t - lastCrash < 0.062 && force < 0.34)) return true;
    const glass = kind === 'Glass' || kind === 'Window';
    const weight = clamp(force * 2.25, 0.08, 1);
    if (glass) play('glass', 0.34 + 0.25 * weight, 1.04, at);
    if (kind === 'Glass' && pos?.kind === 'Blast') return true;
    if (!at.distance || at.distance < 6) lastCrash = t;
    if (weight < 0.39) play(panels[hit++ % 3], 0.12 + weight * 0.71, 0.87, at);
    else play('crunch', weight * 0.68, 1.21 - 0.35 * weight, at, 0, true);
    if (kind === 'Wall' && pos?.v > 8)
      play('scrape', Math.min(0.55, weight * 0.74), 0.96 + clamp(pos.v / 66) * 0.35, at, 0.04);
    else if (pos?.detached || pos?.bumper) play('scrape', 0.31, 1.31, at, 0.12);
    return true;
  }

  function fire(e, at, own, city) {
    // Кадр рендера иногда покрывает несколько тактов физики. Сохраняем
    // интервалы стволов, не складывая звуки в один громкий импульс.
    const key = e.i * 6 + e.id;
    const previous = burstTimes.get(key);
    const now = ctx.currentTime;
    const pair = previous?.tick === e.at;
    const spacing = pair ? 0.011 : (e.at - (previous?.tick ?? e.at)) / HZ;
    const delay = previous && spacing < 0.19 ? clamp(previous.time + spacing - now, 0, 0.085) : 0;
    burstTimes.set(key, { tick: e.at, time: now + delay });
    const cycle = cannonIndex[e.i]++;
    if (own) firingUntil = now + (e.id >= 3 ? 0.39 : 0.19);
    const gain = own ? 1.24 : 0.63;
    const shot = (name, level, pitch) => play(name, level * gain, pitch, at, delay, own);
    switch (e.id) {
      case 0:
        shot(rifles[cycle % 2], 0.69, 0.97);
        break;
      case 1:
        shot(chain[cycle % 3], 0.72, 0.94);
        if (cycle % 4 === 0) play('chainEnd', gain * 0.25, 0.87, at, delay + 0.012);
        break;
      case 2:
        shot(rifles[cycle % 2], pair ? 0.38 : 0.48, pair ? 1.16 : 1.04);
        break;
      case 3:
        shot('launch', 0.79, 0.87);
        play('motor', 0.48 * gain, 0.98, at, delay + 0.027);
        break;
      case 4:
        shot('tube', 0.54, 1.25);
        play('motor', 0.51 * gain, 1.31, at, delay);
        break;
      case 5:
        shot('tube', 0.72, 0.83);
        play('click', 0.27 * gain, 0.72, at, delay + 0.048);
        break;
    }
    if (own && !pair && e.id < 3 && cycle % (e.id === 1 ? 4 : 2) === 0)
      play('click', 0.127, 1.42, at, 0.004 + delay);
    // Короткое приглушённое отражение от построек, снаружи на снегу его нет.
    if (city && own && !pair && (e.id !== 1 || cycle % 3 === 0))
      play(
        e.id < 3 ? 'chainEnd' : 'tube',
        0.091,
        0.94,
        { ...direct, pan: cycle % 2 ? -0.47 : 0.46, cutoff: 3200 },
        delay + 0.079,
      );
  }

  function resume(b) {
    // Выстрелы, прозвучавшие при выключенном звуке, уже не актуальны.
    current = b;
    heard = b.seq;
    burstTimes.clear();
  }

  function battle(race, me) {
    const b = race.battle;
    const t = ctx.currentTime;
    if (current !== b) {
      current = b;
      heard = race.shot ? b.seq : 0;
      burstTimes.clear();
    }
    if (!clips.has('rifleA')) {
      heard = b.seq;
      return false;
    }
    let first = b.events.length;
    while (first && b.events[first - 1].seed > heard && race.frame - b.events[first - 1].at <= 25) first--;
    heard = b.seq;
    let impacts = 0,
      rivals = 0;
    for (let i = first; i < b.events.length; i++) {
      const e = b.events[i];
      if (e.type === 'trail') continue;
      if (e.type === 'box' || e.type === 'respawn') {
        if (e.i !== 0) continue;
        const repair = e.repair || e.type === 'respawn';
        play('mag', 0.38, repair ? 0.85 : 1.42);
        if (repair) play('click', 0.29, 1.25, direct, 0.16);
        continue;
      }
      const own = !e.i && e.type === 'fire';
      const at = own ? direct : perspective(me, e);
      if (at.distance > 96) continue;
      if (e.type === 'fire') {
        if (own || e.id >= 3 || ++rivals <= 3) fire(e, at, own, race.city);
      } else if (e.type === 'spark') {
        const mine = e.target === 0;
        if (!mine && ++impacts > 3) continue;
        if (e.hit) {
          play(panels[hit++ % 3], mine ? 0.64 : 0.47, mine ? 0.93 : 1.23, at, 0, mine);
          if (e.seed % 4 === 0) play('ping', 0.17, 1.57, at, 0.009);
        } else if (race.city && e.seed % 3 === 0) play('ping', 0.19, 1.25, at);
      } else if (e.type === 'boom' || e.type === 'wreck') {
        const wreck = e.type === 'wreck';
        const near = at.distance < 12;
        if (near) duckUntil = t + (wreck ? 0.46 : 0.23);
        // Когда снаряд взрывает машину, первый удар и разлёт деталей
        // звучат последовательно. Два одинаковых взрыва не удваивают пик.
        const destroyed = !wreck && b.events[i + 1]?.type === 'wreck' && b.events[i + 1].at === e.at;
        if (!destroyed) {
          const blast = { ...at, level: Math.sqrt(at.level) };
          play('boom', wreck ? 0.9 : 0.68, wreck ? 0.92 : e.id === 4 ? 1.38 : 1.14, blast, 0, true);
        }
        if (wreck) {
          play('crunch', 0.51, 1, at, 0.07);
          play('debris', 0.43, 1.08, at, 0.22);
          play('shards', 0.32, 1.07, at, 0.37);
        } else if (near && e.target === 0) play('panelC', 0.53, 0.82, at, 0.028);
      }
    }
    for (const shot of b.shots) {
      if (!shot.owner || closePasses.has(shot) || t - lastPass < 0.14) continue;
      const pass = flyby(me, shot);
      if (!pass) continue;
      lastPass = t;
      closePasses.add(shot);
      const heavy = shot.id >= 3;
      play(heavy ? 'motor' : 'zip', heavy ? 0.37 : 0.29, heavy ? 1.67 : 2.2, { ...direct, ...pass });
    }
    return true;
  }

  function stop() {
    for (const source of voices) source.stop(ctx.currentTime + 0.03);
    voices.clear();
    duckUntil = firingUntil = lastCrash = lastPass = -1;
    burstTimes.clear();
  }
  return {
    prepare,
    resume,
    battle,
    crash,
    stop,
    engineLevel: () => (ctx.currentTime < duckUntil ? 0.24 : ctx.currentTime < firingUntil ? 0.34 : 0.64),
  };
}
