import { Race, DT } from './race.js';
import { CityRace } from './city-race.js';
import { city } from './mode.js';
import { createGarage, vehicle } from './garage.js';
import { cityView } from './city-view.js';
import { createOnline } from './online.js';
import { createView } from './view.js';
import { updateHud, finishHud } from './hud.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
createGarage(async (id) => {
  await view.select(id);
  view.menu();
});
const online = createOnline(menu);
const stage = $('stage'),
  coarse = matchMedia('(pointer:coarse)');
const touch = () => coarse.matches || innerWidth <= 760;
const keys = new Set(),
  pointers = new Map();
const driving = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
let view,
  race,
  state = 'loading',
  pausedFrom,
  countdown = 0,
  last = 0,
  recover = false,
  acc = 0;
let budget = coarse.matches ? 750000 : 1550000,
  sampleTime = 0,
  frames = 0;
const active = () => state === 'racing' || state === 'countdown';
function transition(next) {
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  state = document.body.dataset.state = next;
  last = performance.now();
  if (!active()) {
    clearInput();
    audio.silence();
  }
}
function clearInput() {
  keys.clear();
  pointers.clear();
  document.querySelectorAll('.touch button').forEach((el) => el.classList.remove('active'));
}
function controls() {
  const on = (control, ...codes) =>
    [...pointers.values()].some((el) => el.dataset.control === control) || codes.some((k) => keys.has(k));
  return {
    gas: on('gas', 'KeyW', 'ArrowUp'),
    brake: on('brake', 'KeyS', 'ArrowDown'),
    left: on('left', 'KeyA', 'ArrowLeft'),
    right: on('right', 'KeyD', 'ArrowRight'),
    hand: keys.has('Space'),
  };
}
function go() {
  if (!view) return;
  clearInput();
  audio.wake();
  race = city ? new CityRace(vehicle()) : new Race(vehicle());
  recover = false;
  online.start(race);
  acc = frames = sampleTime = 0;
  countdown = 3;
  view.render(race, DT, budget);
  transition('countdown');
  updateHud(race, countdown, touch());
  audio.rev(race.cars[0], true);
  audio.beep();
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
  transition('menu');
  view.menu();
}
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
  if ((e.code === 'Enter' || e.code === 'Space') && e.target.closest?.('button,a')) return;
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
      if (state === 'paused') resume();
      else if (state === 'finished') menu();
      else pause();
      return;
    case 'KeyR':
      if (state === 'racing') recover = true;
      return;
    case 'Enter':
      if (state === 'paused') resume();
      else if (['menu', 'finished'].includes(state)) go();
      return;
  }
  if (state === 'menu' && ['Space', 'KeyW', 'ArrowUp'].includes(e.code)) go();
  if (active() && driving.includes(e.code)) keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
for (const button of document.querySelectorAll('[data-control]')) {
  button.addEventListener('pointerdown', (e) => {
    if (!active()) return;
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, button);
    button.classList.add('active');
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (![...pointers.values()].includes(button)) button.classList.remove('active');
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    button.addEventListener(name, release);
  button.oncontextmenu = (e) => e.preventDefault();
}
let resizing;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => {
    if (!view || state === 'loading') return;
    if (state === 'menu') view.menu();
    else {
      view.render(race, DT, budget);
      if (active()) updateHud(race, countdown, touch());
    }
  });
});

// Масштабируем только буферы WebGL, все эффекты остаются включёнными.
function adapt(dt) {
  sampleTime += dt;
  frames++;
  if (sampleTime < 1.6) return;
  const fps = frames / sampleTime;
  if (fps < 36)
    budget = Math.max(410000, Math.min(innerWidth * innerHeight * devicePixelRatio ** 2, budget) * 0.74);
  else if (fps > 56) budget = Math.min(1750000, budget * 1.1);
  frames = sampleTime = 0;
}

function frame(now) {
  if (active()) {
    let dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === 'countdown') {
      const old = Math.ceil(countdown);
      countdown -= dt;
      if (countdown <= 0) {
        dt = -countdown;
        countdown = 0;
        transition('racing');
        audio.beep(true);
      } else if (Math.ceil(countdown) !== old) audio.beep();
    }
    if (state === 'racing') {
      acc += dt;
      const input = controls();
      while (acc >= DT && !race.done) {
        online.record(input, recover);
        if (recover) race.recover();
        recover = false;
        race.tick(input);
        acc -= DT;
      }
      race.ghostPose = race.ghost?.at(race.time);
      adapt(dt);
      view.render(race, dt, budget);
    }
    audio.rev(race.cars[0], !!countdown, race.vehicle === 10);
    updateHud(race, countdown, touch());
    if (race.done) {
      finishHud(race);
      online.finish(race);
      transition('flag');
      $('signal').textContent = 'Финиш!';
      setTimeout(() => {
        if (state === 'flag') transition('finished');
      }, 1050);
    }
  }
  requestAnimationFrame(frame);
}

function failure() {
  transition('loading');
  $('loadingStatus').textContent =
    'Не удалось запустить 3D-графику. Проверьте поддержку WebGL 2 и аппаратное ускорение в браузере.';
  $('retry').hidden = false;
}
stage.addEventListener('webglcontextlost', failure);
async function boot() {
  view = await (city ? cityView : createView)(stage, (percent, text) => {
    $('loadingBar').style.width = percent + '%';
    $('loadingStatus').textContent = text;
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await view.select(vehicle());
  menu();
  online.ready();
  requestAnimationFrame(frame);
}
boot().catch((error) => {
  console.error(error);
  failure();
});
