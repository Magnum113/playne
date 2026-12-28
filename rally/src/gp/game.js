import { touchControls } from '../controller.js';
import * as legacy from '../audio.js';
import { createSound } from './sound.js';
import { settings, clamp, sameClass, DT, rounds } from './spec.js';
import { impactSounds } from './traffic.js';
import { Prix } from './race.js';
import { tape } from './replay.js';
import { makeView } from './view.js';
import {
  $,
  storeConfig,
  configFromRoute,
  trackPicker,
  carPicker,
  navigate,
  locationFor,
  strategy,
  pitStrategy,
} from './pickers.js';
import { setup, preview, instruments, result, text } from './display.js';
import { online } from './network.js';

setup();
const keys = new Set(),
  audio = createSound(),
  hold = () => new Promise((resolve) => requestAnimationFrame(resolve));
let state = 'loading',
  cfg = configFromRoute(),
  race = new Prix(cfg),
  view,
  hud,
  run,
  recorder;
let pausedFrom,
  waiting = 0,
  accumulator = 0,
  last = 0,
  queued = 0,
  shift = 0,
  drs = false,
  recover = false,
  pit,
  choosing = false;
let film, entry, roar;
const active = () => state === 'countdown' || state === 'racing';
const pressed = (...codes) => codes.some((code) => keys.has(code));

function retry(error) {
  console.error(error);
  change('loading');
  text('loadingStatus', 'Не удалось подготовить трассу. Проверьте соединение и WebGL.');
  $('retry').hidden = false;
  $('retry').onclick = () => location.reload();
}
const stick = touchControls(
  () => active() && !choosing,
  (direction) => (shift = direction),
);
function clear(keepHeld = false) {
  if (!keepHeld) {
    keys.clear();
    stick.clear();
  }
  drs = false;
  shift = 0;
  recover = false;
}
function request() {
  if (!queued) queued = requestAnimationFrame(loop);
}
function change(next) {
  state = document.body.dataset.state = next;
  if (!active()) {
    clear();
    if (next !== 'flag') silence();
  }
  if (active() || state === 'flag') {
    last = performance.now();
    request();
  }
}
function wake() {
  legacy.wake();
  if (race.me.single) audio.wake();
}
function silence() {
  legacy.silence();
  audio.stop();
}
function volume() {
  const enabled = legacy.audible();
  if (!enabled) audio.setEnabled(false);
  $('volume').title = (enabled ? 'Выключить' : 'Включить') + ' звук (M)';
  $('volume').setAttribute('aria-label', $('volume').title.slice(0, -4));
  $('volume')
    .querySelector('use')
    .setAttribute('href', enabled ? '#sound' : '#mute');
}
$('volume').onclick = () => {
  legacy.toggle();
  audio.setEnabled(legacy.audible());
  volume();
  $('volume').blur();
};
$('full').hidden = !document.fullscreenEnabled;
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    $('full').hidden = true;
  }
  $('full').blur();
};
document.addEventListener('fullscreenchange', () => {
  const full = !!document.fullscreenElement;
  $('full')
    .querySelector('use')
    .setAttribute('href', full ? '#shrink' : '#expand');
  $('full').setAttribute('aria-label', full ? 'Свернуть' : 'На весь экран');
});
function impact(force, pos, listener) {
  if (race.me.single) audio.hit(force, pos, listener);
  else legacy.crash(clamp(force / 19), pos, pos.wall ? 'Wall' : 'Car', listener);
}
function rev(positions) {
  const c = race.me;
  if (c.single) {
    const boost = c.boost,
      idle = waiting > 0;
    audio.update({
      engine: c.engine,
      rpm: idle ? (keys.has('KeyW') || stick.input.gas ? 8200 : 4400) : c.rpm,
      gear: c.gear,
      gas: idle ? 0.22 : c.gas,
      skid: c.skid,
      boost,
      pit: c.pitting?.phase === 'stop',
      service: c.service,
      speed: Math.abs(c.v),
      race,
      positions,
      waiting: idle,
    });
  } else if (positions?.length) {
    roar.time = race.time;
    roar.water = race.water;
    for (const c of race.cars) {
      Object.assign(roar.cars[c.id], positions[c.id], {
        bump: 0,
        pitting: c.pitting,
        rpm: c.rpm / 8300,
        g: c.gear - 1,
        thr: c.gas,
        v: Math.abs(c.v),
        skid: c.skid,
      });
      roar.times[c.id] = c.finish;
    }
    legacy.rev(roar, waiting > 0);
  }
}
function bindGhost(r, ghost) {
  if (!ghost) return;
  r.ghost = { ...ghost, car: new Prix({ ...r.config, vehicle: ghost.vehicle }).me };
}

async function menu(config = cfg, replace = false, clearGhost = false) {
  if (clearGhost) entry.clear();
  if (config.track === 'port' && config.vehicle < 11) return navigate(config);
  const target = new Prix(config);
  bindGhost(target, entry.ghost);
  cfg = target.config;
  if (!(await view.select(target, true))) return;
  race = target;
  film = null;
  pit = undefined;
  view.lights(0);
  preview(race);
  view.menu(race);
  storeConfig(cfg);
  if (replace) history.replaceState(null, '', location.pathname + locationFor(cfg) + entry.suffix());
  change('menu');
  entry.refresh(cfg);
}
async function start() {
  if (!['menu', 'finished', 'paused'].includes(state) || choosing) return;
  $('start').blur();
  change('staging');
  wake();
  await hold();
  const data = await entry.start(cfg);
  run = data.id;
  race = new Prix(cfg, data.rivals);
  recorder = tape();
  bindGhost(race, entry.ghost);
  waiting = 4.25;
  accumulator = 0;
  film = null;
  pit = undefined;
  clear();
  const grid = race.cars.map((c) => c.vehicle);
  if (!race.me.single) {
    legacy.prepare(grid);
    roar = {
      city: true,
      track: race.track,
      time: 0,
      grid,
      cars: grid.map(() => ({})),
      times: grid.map(() => null),
    };
  }
  await view.select(race, false);
  hud = instruments(race);
  hud(waiting);
  view.tick(race);
  view.lights(1);
  view.render(race, 0);
  await view.warm();
  await hold();
  change('countdown');
  legacy.beep();
}
function pause() {
  if (!active() || choosing) return;
  pausedFrom = state;
  change('paused');
}
function resume() {
  if (state !== 'paused') return;
  wake();
  change(pausedFrom);
}
function pitMenu() {
  if (state !== 'racing' || choosing || !race.formula || race.me.pitting || $('gpPit').disabled) return;
  choosing = true;
  // Keyup and pointer release remain live during tyre selection. The first
  // finger can keep the accelerator held while the second makes a choice.
  clear(true);
  silence();
  pitStrategy(race, (type) => {
    pit = type;
  });
  $('selection').addEventListener(
    'close',
    () => {
      choosing = false;
      if (document.hidden) {
        pause();
        return;
      }
      wake();
      last = performance.now();
      request();
    },
    { once: true },
  );
}
function finish() {
  result(race);
  entry.finish(run, race, recorder);
  if (race.me.dnf || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change('finished');
    return;
  }
  film = { time: 0, v: Math.max(14, race.me.v) };
  change('flag');
  legacy.finish(roar);
}
function summary() {
  change('finished');
  $('finished').scrollTop = 0;
}
function flyby(dt) {
  film.time += dt;
  for (const c of race.cars) {
    if (c.dnf || c.pitting) continue;
    const dx = Math.max(9, c.v) * dt * 0.48;
    c.s += dx;
    c.distance += dx;
    c.v = Math.max(9, c.v - 7 * dt);
    c.yaw *= Math.exp(-dt * 2.35);
    c.d *= Math.exp(-dt * 0.62);
    c.lat *= 0.92;
    c.acc = -1.1;
    c.drs = false;
    c.aero = c.flap = 0;
    c.steerAngle *= 0.91;
    c.rpm = Math.max(3660, c.rpm - 1880 * dt);
    c.gas *= 0.89;
    c.skid *= 0.9;
  }
  rev(view.render(race, dt, film));
  if (film.time >= 4.5) summary();
}
function controls() {
  const u = stick.input;
  const digital = Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft'));
  const holdBrake = keys.has('Space');
  const cmd = {
    gas: holdBrake ? 0 : pressed('KeyW', 'ArrowUp') ? 1 : u.gas,
    steer: digital || u.steer,
    brake: holdBrake || pressed('KeyS', 'ArrowDown') || u.brake,
    holdBrake,
    hand: u.hand || (race.me.single ? keys.has('KeyX') : pressed('ShiftLeft', 'ShiftRight')),
    drs,
    shift,
    recover,
    pit,
  };
  shift = 0;
  drs = false;
  pit = undefined;
  recover = false;
  return cmd;
}
let lastLights = 1;
function loop(now) {
  queued = 0;
  if (choosing || (!active() && state !== 'flag')) return;
  const dt = clamp((now - last) / 1000, 0, 0.24);
  last = now;
  if (state === 'flag') {
    flyby(dt);
    if (state === 'flag') request();
    return;
  }
  if (state === 'countdown') {
    waiting -= dt;
    const n = 1 + Math.min(4, Math.floor((4.25 - waiting) / 0.67));
    if (n !== lastLights) {
      lastLights = n;
      view.lights(n);
      legacy.beep();
    }
    if (waiting <= 0) {
      accumulator = -waiting;
      waiting = 0;
      lastLights = 1;
      view.lights(0);
      legacy.beep(true);
      change('racing');
    }
  } else accumulator += dt;
  if (state === 'racing') {
    while (accumulator + 1e-8 >= DT && !race.done) {
      race.step(recorder.add(controls()));
      if (race.events.length && legacy.audible()) impactSounds(race, impact);
      view.tick(race);
      accumulator -= DT;
    }
  }
  const positions = view.render(race, dt);
  rev(positions);
  hud(waiting);
  if (race.done) finish();
  if (active() || state === 'flag') request();
}

$('start').onclick = $('again').onclick = $('restart').onclick = () => start().catch(retry);
$('exit').onclick = $('home').onclick = () => menu().catch(retry);
$('skipFinish').onclick = summary;
$('resume').onclick = resume;
$('pause').onclick = pause;
$('recover').onclick = () => {
  recover = true;
  $('recover').blur();
};
$('gpPit').onclick = $('pitApproach').onclick = pitMenu;
// A second finger can finish a tap without generating a click. Keep normal
// clicks for mouse, keyboard and primary touch, including dialog scrolling.
function pitTap(e) {
  if (e.pointerType !== 'touch' || e.isPrimary) return;
  const btn = e.target.closest('button');
  if (!btn || btn.disabled || !btn.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
  if (e.currentTarget === $('selection') && !e.currentTarget.classList.contains('pitPicker')) return;
  e.preventDefault();
  btn.click();
}
for (const id of ['gpPit', 'pitApproach', 'selection']) $(id).addEventListener('pointerup', pitTap);
const wing = $('gpWing');
function toggleWing() {
  if (state === 'racing' && race.me.single && !choosing) drs = true;
}
wing.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  toggleWing();
});
wing.onclick = (event) => {
  if (event.detail === 0) toggleWing();
};
wing.title =
  'DRS · Режим прямой. Нажмите Shift в отмеченной зоне. Торможение или сброс газа закрывает крылья.';
$('pickTrack').onclick = () =>
  trackPicker(cfg.mode, cfg.track, (track) => {
    if (track !== cfg.track) navigate({ ...cfg, track, laps: cfg.laps > 5 ? rounds[track] : cfg.laps });
  });
$('openGarage').onclick = () =>
  carPicker(cfg.mode, cfg.vehicle, (vehicle) => {
    if (vehicle !== cfg.vehicle)
      menu({ ...cfg, vehicle }, true, !sameClass(vehicle, cfg.vehicle)).catch(retry);
  });
$('gearbox').onclick = () => menu({ ...cfg, manual: !cfg.manual }, true).catch(retry);
$('gpOptions').onclick = () =>
  strategy(cfg, (next) => {
    const different = ['weather', 'laps', 'pro'].some((k) => next[k] !== cfg[k]);
    menu(next, true, different).catch(retry);
  });
$('removeOpponent').onclick = () => menu(cfg, true, true).catch(retry);
const keyList = [
  'KeyA',
  'KeyS',
  'KeyW',
  'KeyD',
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyX',
  'KeyQ',
  'KeyE',
  'ShiftLeft',
  'ShiftRight',
];
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  const code = e.code;
  if (active() && keyList.includes(code)) {
    e.preventDefault();
    keys.add(code);
  }
  if (e.repeat) return;
  if (code === 'KeyF') $('full').click();
  if (code === 'KeyM') $('volume').click();
  if (code === 'Escape' || code === 'KeyP') {
    if (active()) pause();
    else if (state === 'paused') resume();
    else if (state === 'flag') summary();
  }
  if (code === 'Enter' && e.target === document.body) {
    if (state === 'menu' || state === 'finished') start().catch(retry);
    else if (state === 'flag') summary();
    else if (state === 'paused') resume();
  }
  if (!active()) return;
  if (code === 'ShiftLeft' || code === 'ShiftRight') toggleWing();
  if (code === 'KeyB') pitMenu();
  if (code === 'KeyR') recover = true;
  if (code === 'KeyQ' || code === 'KeyE') shift = code === 'KeyQ' ? -1 : 1;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => {
  clear();
  pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
addEventListener('resize', () => {
  if (!view || !race) return;
  if (state === 'menu') view.menu(race);
  if (state === 'paused' || state === 'finished') view.render(race, 0, film);
});
let drag;
$('menu').addEventListener('pointerdown', (e) => {
  if (e.target !== $('menu') || !view || state !== 'menu') return;
  drag = { id: e.pointerId, x: e.clientX };
  $('menu').setPointerCapture(e.pointerId);
});
$('menu').addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return;
  view.rotate((e.clientX - drag.x) * 0.006);
  drag.x = e.clientX;
});
$('menu').addEventListener('lostpointercapture', () => (drag = null));
async function boot() {
  volume();
  const progress = async (n, label) => {
    text('loadingStatus', label);
    $('loadingBar').style.width = n + '%';
    await hold();
  };
  entry = online(() => menu(cfg, true).catch(retry));
  document.querySelector('#loading h2').textContent = cfg.mode === 'formula' ? 'Формула 1' : 'Асфальт';
  const launch = await entry.open(cfg);
  if (launch) cfg = settings({ ...launch, manual: cfg.manual });
  race = new Prix(cfg);
  view = await makeView($('stage'), race, progress);
  await progress(100, 'На старт');
  await menu();
}
boot().catch(retry);
