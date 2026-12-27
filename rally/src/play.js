import { DT } from './race.js';
import { ManualRace } from './manual.js';
import { city, battle, circuit as selectedCircuit } from './mode.js';
import { BattleRace } from './battle.js';
import { battleControls, selectedKit, updateBattle, battleStats } from './battle-hud.js';
import { createGarage, vehicle, manual } from './garage.js';
import { cityView } from './city-view.js';
import { touchControls } from './controller.js';
import { resolution } from './resolution.js';
import { createOnline, homeTrackHash } from './online.js';
import { createView } from './view.js';
import { updateHud, finishHud, finishOrder, prepareMap } from './hud.js';
import { createFinishShot } from './finish-shot.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
createGarage(async (id) => {
  await view.select(id);
  view.menu();
}, homeTrackHash);
const online = createOnline(menu);
const stage = $('stage'),
  coarse = matchMedia('(pointer:coarse)');
const touch = () => coarse.matches || innerWidth <= 760;
const keys = new Set();
const driving = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'];
let view,
  circuit,
  race,
  ending,
  state = 'loading',
  pausedFrom,
  countdown = 0,
  last = 0,
  recover = false,
  acc = 0;
const quality = resolution(coarse.matches);
const displayPixels = () => innerWidth * innerHeight * devicePixelRatio ** 2;
let nativePixels = displayPixels();
const active = () => state === 'racing' || state === 'countdown';
let gearStep = 0;
function shift(step) {
  if (state === 'racing' && race.manual) gearStep = step;
}
const pad = touchControls(active, shift);
const weapons = battle ? battleControls(active, () => view.menu()) : null;
function instruments() {
  updateHud(race, countdown, touch());
  if (battle) updateBattle(race, countdown, touch());
}
let pending = false;
function scheduleFrame() {
  if (pending || (!active() && state !== 'flag')) return;
  pending = true;
  requestAnimationFrame(frame);
}
function transition(next) {
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  state = document.body.dataset.state = next;
  last = performance.now();
  scheduleFrame();
  if (!active()) {
    clearInput();
    if (next !== 'flag') audio.silence();
  }
}
function clearInput() {
  keys.clear();
  gearStep = 0;
  pad.clear();
  weapons?.clear();
}
function controls() {
  const { gas, steer, brake, hand } = pad.input;
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const holdBrake = keys.has('Space');
  return {
    gas: holdBrake ? 0 : keys.has('KeyW') || keys.has('ArrowUp') ? 1 : gas,
    steer: left || right ? Number(right) - Number(left) : steer,
    brake: holdBrake || brake || keys.has('KeyS') || keys.has('ArrowDown'),
    holdBrake,
    hand: hand || keys.has('ShiftLeft') || keys.has('ShiftRight'),
    shift: gearStep,
  };
}
async function go() {
  if (!view || !['menu', 'paused', 'finished'].includes(state)) return;
  clearInput();
  audio.wake();
  ending = null;
  transition('staging');
  const id = vehicle(),
    useManual = manual();
  audio.prepare([id], battle);
  const kit = battle ? selectedKit() : undefined;
  const { rivals, ghost } = await online.start(id, useManual, kit);
  if (state !== 'staging') return;
  race = battle
    ? new BattleRace(city, id, { manual: useManual, kit, circuit })
    : new ManualRace(city, id, 'contact', { manual: useManual, rivals });
  audio.prepare(race.grid);
  race.ghost = ghost;
  race.ghostPose = ghost?.at(0);
  try {
    await view.select(id, race.grid);
  } catch {
    // Без загрузки части машин физика отличалась бы от серверной.
    menu();
    $('start').querySelector('span').textContent = 'Повторить старт';
    return;
  }
  if (state !== 'staging') return;
  recover = false;
  acc = 0;
  quality.reset();
  countdown = 3;
  view.render(race, DT, quality.pixels);
  await view.warm();
  transition('countdown');
  instruments();
  audio.rev(race, true);
  audio.beep();
  if (document.hidden) pause();
}
function pause() {
  if (!active()) return;
  pausedFrom = state;
  transition('paused');
}
function resume() {
  if (state !== 'paused') return;
  audio.wake();
  transition(pausedFrom);
}
function menu() {
  ending = null;
  transition('menu');
  view.menu();
}
function finish(input) {
  // Дальше кнопки и часы фильма не попадают в запись для проверки на Playne.
  finishHud(race);
  battleStats(race);
  online.finish(race);
  ending = createFinishShot(race, input, matchMedia('(prefers-reduced-motion: reduce)').matches);
  transition('flag');
  audio.finish(ending.film);
  showFinishFrame(0);
}
function showFinishFrame(dt) {
  const end = ending.advance(dt);
  view.render(ending.film, dt, quality.pixels);
  audio.rev(ending.film, false);
  if (end) return showResults();
  const order = ending.classification();
  if (order) finishOrder(race, order);
}
function showResults() {
  if (state !== 'flag') return;
  const order = ending.classification(true);
  if (order) finishOrder(race, order);
  transition('finished');
  $('finished').scrollTop = 0;
}
$('skipFinish').onclick = showResults;

function volume() {
  const enabled = audio.audible();
  $('volume').title = (enabled ? 'Выключить' : 'Включить') + ' звук (M)';
  $('volume').setAttribute('aria-label', $('volume').title.slice(0, -4));
  $('volume')
    .querySelector('use')
    .setAttribute('href', enabled ? '#sound' : '#mute');
}
$('volume').onclick = () => {
  audio.toggle();
  volume();
  $('volume').blur();
};
volume();
$('full').hidden = !document.fullscreenEnabled;
$('full').onclick = async () => {
  $('full').blur();
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    $('full').hidden = true;
  }
};
document.addEventListener('fullscreenchange', () => {
  const full = !!document.fullscreenElement;
  $('full').title = full ? 'Выйти из полноэкранного режима (F)' : 'На весь экран (F)';
  $('full').setAttribute('aria-label', $('full').title.slice(0, -4));
  $('full')
    .querySelector('use')
    .setAttribute('href', full ? '#shrink' : '#expand');
});
$('start').onclick = $('restart').onclick = $('again').onclick = go;
$('pause').onclick = pause;
$('resume').onclick = resume;
$('home').onclick = $('exit').onclick = menu;
$('retry').onclick = () => location.reload();
$('recover').onclick = () => {
  if (state === 'racing') recover = true;
  $('recover').blur();
};
addEventListener('keydown', (e) => {
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    !view ||
    state === 'loading' ||
    document.querySelector('dialog[open]')
  )
    return;
  if ((e.code === 'Enter' || (e.code === 'Space' && !active())) && e.target.closest?.('button,a')) return;
  if (driving.includes(e.code) || e.code === 'Enter') e.preventDefault();
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyM':
      $('volume').click();
      return;
    case 'KeyF':
      if (!$('full').hidden) $('full').click();
      return;
    case 'KeyP':
    case 'Escape':
      if (state === 'flag') showResults();
      else if (state === 'paused') resume();
      else if (state === 'finished') menu();
      else pause();
      return;
    case 'KeyE':
    case 'KeyQ':
      shift(e.code === 'KeyE' ? 1 : -1);
      return;
    case 'KeyR':
      if (state === 'racing') recover = true;
      return;
    case 'Enter':
      if (state === 'flag') showResults();
      else if (state === 'paused') resume();
      else if (['menu', 'finished'].includes(state)) go();
      return;
  }
  if (state === 'menu' && ['Space', 'KeyW', 'ArrowUp'].includes(e.code)) go();
  if ((active() || state === 'staging') && driving.includes(e.code)) keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    audio.stopPreview();
    if (state === 'flag') showResults();
    else pause();
  }
});
let resizing;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => {
    pad.clear();
    weapons?.clear();
    nativePixels = displayPixels();
    quality.reset();
    if (!view || state === 'loading' || state === 'staging') return;
    if (state === 'menu') view.menu();
    else {
      view.render(ending?.film ?? race, DT, quality.pixels);
      if (active()) instruments();
    }
  });
});

function frame(now) {
  pending = false;
  if (state === 'flag') {
    const dt = Math.min(0.12, Math.max(0, (now - last) / 1000));
    last = now;
    showFinishFrame(dt);
  } else if (active()) {
    let dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === 'countdown') {
      const old = Math.ceil(countdown);
      countdown -= dt;
      if (countdown <= 0) {
        dt = -countdown;
        countdown = 0;
        transition('racing');
        online.green();
        audio.beep(true);
      } else if (Math.ceil(countdown) !== old) audio.beep();
    }
    if (state === 'racing') {
      acc += dt;
      const input = controls();
      while (acc >= DT && !race.done) {
        weapons?.read(input);
        online.record(input, recover);
        if (recover) race.recover();
        recover = false;
        race.tick(input);
        gearStep = input.shift = 0;
        acc -= DT;
      }
      race.ghostPose = race.ghost?.at(race.time);
      quality.sample(dt, nativePixels);
      if (race.done) {
        instruments();
        finish(input);
        return;
      }
      view.render(race, dt, quality.pixels);
    }
    audio.rev(race, !!countdown);
    instruments();
  }
  scheduleFrame();
}

function failure() {
  transition('loading');
  $('loadingStatus').textContent =
    'Не удалось запустить 3D-графику. Проверьте поддержку WebGL 2 и аппаратное ускорение в браузере.';
  $('retry').hidden = false;
}
stage.addEventListener('webglcontextlost', failure);
async function boot() {
  if (selectedCircuit) {
    circuit = (await import('./battle-course.js')).battleCourse(selectedCircuit.key);
    $('titleLast').textContent = '1 круг · ' + (circuit.length / 1000).toFixed(2).replace('.', ',') + ' км';
  }
  if (city) prepareMap(circuit);
  view = await (city ? cityView : createView)(stage, (percent, text) => {
    $('loadingBar').style.width = percent + '%';
    $('loadingStatus').textContent = text;
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, circuit);
  await view.select(vehicle());
  if (online.prepare) {
    $('loadingStatus').textContent = 'Загрузка призрака…';
    await online.prepare;
  }
  menu();
  online.ready();
}
boot().catch((error) => {
  console.error(error);
  failure();
});
