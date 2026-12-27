import { battleUrl } from '../battle-routes.js';
import { mountInstruments } from './telemetry.js';
export { instruments } from './telemetry.js';
import { A } from '../world.js';
import { vehicles } from '../vehicles.js';
import {
  compounds,
  labelCar,
  distanceLabel,
  lapLabel,
  weatherNames,
  surfaces,
  clock,
  leaderboardKey,
} from './spec.js';
import { $, svg, showCar, tyreTag, save, read } from './pickers.js';

export function text(id, content) {
  const node = $(id);
  if (node.textContent !== String(content)) node.textContent = content;
}
const el = (tag, html, where, id) => {
  const o = document.createElement(tag);
  o.innerHTML = html;
  if (id) o.id = id;
  where.append(o);
  return o;
};
const bestKey = (cfg) => 'playne.gp.best.' + leaderboardKey(cfg);
export function record(cfg) {
  return Number(read(bestKey(cfg))) || 0;
}
const level = (cfg) => (cfg.pro ? 'Без помощи' : 'С подсказками');
const kilometre = (n) => (n / 1000).toFixed(2).replace('.', ',') + ' км';

export function setup() {
  document.body.classList.add('gp');
  document.documentElement.dataset.theme = read('playne:theme', 'light');
  const menu = $('menu'),
    headline = menu.querySelector('.headline');
  headline.innerHTML =
    '<button id="pickTrack" aria-haspopup="dialog"><span class="gpEyebrow"></span><span class="gpTitle" role="heading" aria-level="1"></span><span class="selectCaption">' +
    svg('route') +
    ' Сменить трассу ' +
    svg('turn') +
    '</span></button>';
  menu.querySelector('.facts').innerHTML =
    '<span>' +
    svg('route') +
    '<b id="gpDistance"></b></span><span>' +
    svg('drivers') +
    '<b id="gridSize"></b></span><span>' +
    svg('flag') +
    '<b id="gpFormat"></b></span>';
  const car = $('carPreview');
  const thumb = document.createElement('span');
  thumb.className = 'miniCar';
  thumb.id = 'carPreview';
  car.replaceWith(thumb);
  const config = el('button', '', $('menu').querySelector('.setup'), 'gpOptions');
  config.setAttribute('aria-haspopup', 'dialog');
  $('menu').querySelector('.launch').before(config);
  const credits = el('button', 'Авторы', menu, 'attribution');
  credits.onclick = () => {
    $('creditsText').textContent = Object.values(
      import.meta.glob('../assets/*LICENSE.txt', { eager: true, query: '?raw', import: 'default' }),
    ).join('\n\n');
    $('credits').showModal();
  };
  $('closeCredits').onclick = () => $('credits').close();
  $('start').firstElementChild.textContent = 'На старт';
  const hood = $('hud');
  mountInstruments(hood);
  document.querySelector('.lights').innerHTML = '<i></i>'.repeat(5);
  document.body.dataset.lights = '5';
  document.querySelector('.help').innerHTML =
    '<span><kbd>W</kbd> Газ</span><span><kbd>Пробел</kbd> Тормоз</span><span><kbd>S</kbd> Назад</span><span><kbd>A</kbd><kbd>D</kbd> Руль</span><span id="wingKey"><kbd>Shift</kbd> DRS</span><span id="boostKey"></span><span class="shiftHelp"><kbd>Q</kbd><kbd>E</kbd> Передачи</span><span id="boxKey"><kbd>B</kbd> Боксы</span><span><kbd>R</kbd> На трассу</span><span><kbd>Esc</kbd> Пауза</span>';
}

export function preview(r) {
  const cfg = r.config,
    c = r.me,
    t = r.track,
    team = c.team;
  const mode = r.formula ? 'formula' : 'asphalt';
  $(mode).setAttribute('aria-current', 'page');
  const armed = $('battleSwitch');
  armed.href = location.pathname + battleUrl(t.key) + (!c.single ? '&gt=' + vehicles[c.vehicle].key : '');
  armed.setAttribute('aria-label', 'Боевая гонка · ' + t.name);
  armed.title = armed.getAttribute('aria-label');
  document.body.dataset.mode = mode;
  document.body.toggleAttribute('data-manual', cfg.manual);
  document.body.classList.toggle('single', c.single);
  document.body.style.setProperty('--team', team?.color || 'var(--lilac)');
  $('pickTrack').querySelector('.gpEyebrow').textContent =
    (r.formula ? (cfg.laps === 1 ? 'Спринт · 2026' : 'Гран-при · 2026') : 'Кольцевая гонка') +
    '  /  ' +
    t.country;
  const title = $('pickTrack').querySelector('.gpTitle');
  title.textContent = t.name;
  title.style.setProperty('--size', Math.min(17.25, 116 / Math.max(3, t.name.length)) + 'cqw');
  title.classList.toggle('longName', t.name.length > 9);
  for (const node of document.querySelectorAll('.raceCourse'))
    node.textContent = t.name + ' · ' + lapLabel(cfg.laps);
  document.title = (r.formula ? 'Формула 1' : 'Асфальт') + ' — ' + t.name + ' | Playne';
  $('stage').setAttribute('aria-label', 'Гонка · ' + t.name);
  text('gpDistance', distanceLabel(t.length));
  text('gridSize', r.cars.length + (r.formula ? ' команд' : ' пилота'));
  text('gpFormat', cfg.laps === 1 ? 'Спринт' : lapLabel(cfg.laps));
  showCar($('carPreview'), cfg.vehicle);
  text('chosen', labelCar(cfg.vehicle));
  $('openGarage').querySelector('small').textContent = team ? 'Гараж  /  №' + c.number : 'Гараж';
  $('gearbox').querySelector('b').textContent = cfg.manual ? 'Ручная' : 'Авто';
  $('gearbox').setAttribute('aria-pressed', String(cfg.manual));
  const setup = r.formula
    ? tyreTag(cfg.tyre) +
      '<span><b>' +
      compounds[cfg.tyre].name +
      '</b> · ' +
      weatherNames[surfaces.indexOf(cfg.weather)] +
      '</span>'
    : svg('trackIcon') + '<span>' + level(cfg) + '</span>';
  $('gpOptions').innerHTML = setup + '<strong>Настройки</strong>' + svg('turn');
  const best = record(cfg);
  text('record', best ? clock(best) : 'Нет заездов');
  $('record').classList.toggle('empty', !best);
  text('recordLabel', 'Личный рекорд');
  const hand = document.querySelector('[data-control="hand"]');
  hand.innerHTML = c.single ? svg('energy') + 'Буст' : svg('slip') + 'Ручник';
  hand.setAttribute('aria-label', c.single ? 'Электрический буст' : 'Ручник для дрифта');
  $('boostKey').innerHTML = c.single ? '<kbd>X</kbd> Буст' : '<kbd>Shift</kbd> Дрифт';
  $('wingKey').hidden = !c.single || t.key === 'monaco';
  $('gpWing').hidden = !c.single;
  $('boxKey').hidden = !r.formula || cfg.laps < 2;
  $('gpPit').hidden = !r.formula;
  $('hybrid').hidden = !c.single;
  $('picked').hidden = !r.ghost;
  if (r.ghost) {
    text('opponent', r.ghost.name);
    text('targetTime', clock(r.ghost.ms / 1000));
  }
}

export function result(r) {
  const c = r.me,
    best = record(r.config);
  const valid = !c.dnf && c.finish > 0;
  if (valid && (!best || c.finish < best)) save(bestKey(r.config), String(c.finish));
  text('arrivalRank', c.order);
  text('arrivalTime', clock(c.finish));
  $('arrival').classList.toggle('winner', c.order === 1);
  text('rank', c.dnf ? (c.finish ? 'Вне зачёта' : 'Сход') : c.order + ' место');
  text('bestLabel', valid && (!best || c.finish < best) ? 'Новый рекорд' : 'Ваше время');
  text('yourTime', clock(c.finish ?? r.time));
  text('maximum', Math.round(c.peak) + ' км/ч');
  text('bestTime', clock(record(r.config) || NaN));
  $('results').replaceChildren();
  const sorted = r.order.filter((v) => v !== c);
  sorted.splice(c.order - 1, 0, c);
  sorted.forEach((v, i) => {
    const li = el('li', '<b></b><span></span><small></small><time></time>', $('results'));
    li.classList.toggle('mine', !v.id);
    li.children[0].textContent = v.dnf ? '—' : i + 1;
    li.children[1].textContent = v.name;
    li.children[2].textContent = v.team?.name || vehicles[v.vehicle].name;
    li.children[3].textContent = v.dnf
      ? v.finish
        ? 'Вне зачёта'
        : 'Сход'
      : v.finish
        ? clock(v.finish)
        : '−' + kilometre(Math.max(0, r.total - v.s));
  });
  $('laps').hidden = false;
  $('laps').innerHTML = '';
  if (r.reason) el('b', r.reason, $('laps'));
  else {
    el('span', 'Лучший круг <b>' + clock(Math.min(...c.laps)) + '</b>', $('laps'));
    if (r.formula) el('span', 'Пит-стопы <b>' + c.stops + '</b>', $('laps'));
    if (c.pen) el('span', 'Штраф <b>+' + c.pen + ' с</b>', $('laps'));
  }
  $('versus').hidden = !r.ghost;
  if (r.ghost) {
    $('versus').querySelector('span').textContent = r.ghost.name;
    $('versus').querySelector('time').textContent = clock(r.ghost.ms / 1000);
    $('versus').querySelector('b').textContent = valid && c.finish * 1000 < r.ghost.ms ? 'Победа' : 'Позади';
  }
}
