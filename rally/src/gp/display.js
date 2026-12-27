import { battleUrl } from '../battle-routes.js';
import { setupDial } from '../dial.js';
import { A } from '../world.js';
import { motors, motorRPM } from '../motors.js';
import { vehicles } from '../vehicles.js';
import {
  compounds,
  labelCar,
  distanceLabel,
  lapLabel,
  weatherNames,
  surfaces,
  clock,
  clamp,
  sample,
  leaderboardKey,
  mod,
} from './spec.js';
import { $, svg, showCar, tyreTag, mapInfo, save, read } from './pickers.js';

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
  const status = el(
    'button',
    '<span id="gpTyre"></span><span class="gpBoxInfo"><b id="gpCall"></b><small id="gpTemp"></small></span><kbd>B</kbd>',
    hood,
    'gpPit',
  );
  status.setAttribute('aria-label', 'Выбор шин и пит-стоп');
  el('div', '<i><span id="powerLevel"></span></i><b id="powerLabel"></b>', hood, 'hybrid');
  el('div', '', hood, 'raceRadio').setAttribute('role', 'status');
  el('div', '', hood, 'raceControl');
  el('div', '', hood, 'gpHealth');
  el('div', '', hood, 'gpGhost');
  $('map').width = 400;
  $('map').height = 248;
  document.querySelector('.lights').innerHTML = '<i></i>'.repeat(5);
  document.body.dataset.lights = '5';
  document.querySelector('.help').innerHTML =
    '<span><kbd>W</kbd> Газ</span><span><kbd>S</kbd> Тормоз</span><span><kbd>A</kbd><kbd>D</kbd> Руль</span><span id="boostKey"></span><span class="shiftHelp"><kbd>Q</kbd><kbd>E</kbd> Передачи</span><span id="boxKey"><kbd>B</kbd> Боксы</span><span><kbd>R</kbd> На трассу</span><span><kbd>Esc</kbd> Пауза</span>';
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
  $('boostKey').innerHTML = '<kbd>Пробел</kbd> ' + (c.single ? 'Буст' : 'Дрифт');
  $('boxKey').hidden = !r.formula;
  $('gpPit').hidden = !r.formula;
  $('hybrid').hidden = !c.single;
  $('picked').hidden = !r.ghost;
  if (r.ghost) {
    text('opponent', r.ghost.name);
    text('targetTime', clock(r.ghost.ms / 1000));
  }
}

function minimap(r) {
  const context = $('map').getContext('2d');
  const { path, xy } = mapInfo(r.track),
    loop = new Path2D(path);
  const dot = (s, color, size, stroke) => {
    const [x, y] = xy(sample(r.track, s));
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, size, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = stroke;
    context.lineWidth = 1.5;
    context.stroke();
  };
  context.setTransform(2, 0, 0, 2, 0, 0);
  return () => {
    context.clearRect(0, 0, 200, 124);
    context.lineJoin = 'round';
    context.lineWidth = 10;
    context.strokeStyle = '#040914bb';
    context.stroke(loop);
    context.lineWidth = 4.2;
    context.strokeStyle = '#fffef2ee';
    context.stroke(loop);
    for (const c of r.cars)
      if (c.id && !c.dnf && !c.finish) dot(c.s, c.team?.color || '#bd9bfa', 3.65, '#15141c');
    if (r.sc) dot(r.sc.s, '#ffb32a', 5, '#3b2501');
    if (r.ghost) dot(r.ghost.at(r.time).s, '#7beeff', 4.8, '#1f3540');
    dot(r.me.s, '#60ffcf', 7, '#102123');
  };
}

export function instruments(r) {
  const c = r.me,
    t = r.track;
  const meter = minimap(r);
  const max = setupDial(c.single ? { redline: 12600 } : motors[c.vehicle]);
  const position = $('place');
  position.nextElementSibling.textContent = ' / ' + r.cars.length;
  const names = r.cars.map((car) => {
    const row = document.createElement('li');
    row.innerHTML = '<b></b><span></span><i></i>';
    row.children[1].textContent = car.name;
    row.classList.toggle('mine', !car.id);
    row.style.setProperty('--paint', car.team?.color || '#bea5f7');
    return row;
  });
  const bulbs = document.querySelectorAll('.lights i');
  let update = -1,
    last = '',
    compound,
    openAt = -1;
  const health = $('gpHealth');
  return (waiting = 0) => {
    const lights = waiting > 0 ? clamp(1 + Math.floor((4.25 - waiting) / 0.67), 1, 5) : 0;
    document.querySelector('.lights').hidden = !lights;
    bulbs.forEach((lamp, i) => lamp.classList.toggle('lit', i < lights));
    const rev = c.single ? c.rpm : motorRPM(motors[c.vehicle], c.rpm / 8300);
    const speed = Math.round(Math.abs(c.v) * 3.6),
      rpm = clamp(rev / max);
    text('timer', clock(r.time));
    text('speed', speed);
    text('gear', c.v < -0.2 ? 'R' : c.gear);
    text('place', c.order);
    $('revLevel').style.transform = 'scaleX(' + rpm.toFixed(3) + ')';
    $('arc').style.strokeDashoffset = 100 - 100 * rpm;
    $('dialTip').setAttribute('transform', 'rotate(' + (-135 + 270 * rpm) + ' 120 120)');
    $('speedometer').classList.toggle('redline', rpm > 0.89);
    const percent = 100 * clamp(c.s / r.total) + '%';
    $('progress').style.width = percent;
    $('marker').style.left = percent;
    if (r.time < update) return;
    update = r.time + 0.081;
    const until = t.length - mod(Math.max(0, c.s), t.length);
    text('remaining', 'Круг ' + c.lap + '/' + r.config.laps + ' · ' + Math.ceil(until) + ' м');
    const order = r.order,
      from = clamp(c.order - 2, 0, Math.max(0, order.length - 3));
    const nearby = order.slice(from, from + 3);
    const key = nearby.map((o) => o.id).join('-');
    if (last !== key) {
      $('standings').replaceChildren(...nearby.map((o) => names[o.id]));
      last = key;
    }
    for (const entry of nearby) {
      const row = names[entry.id];
      row.firstElementChild.textContent = entry.order;
      const gap = (entry.s - c.s) / Math.max(9, c.v, entry.v);
      row.lastElementChild.textContent = entry.dnf
        ? 'Сход'
        : entry.finish
          ? 'Финиш'
          : entry.pitting
            ? 'BOX'
            : entry.id === 0
              ? entry.team?.name || ''
              : (gap > 0 ? '+' : '') + gap.toFixed(1) + ' с';
    }
    if (compound !== c.tyre) {
      compound = c.tyre;
      $('gpTyre').innerHTML = tyreTag(c.tyre);
    }
    const inLane = c.pitting;
    const pct = Math.max(0, Math.round((1 - c.wear) * 100));
    const noPit = c.lap === r.config.laps || (c.lap === r.config.laps - 1 && c.s > 0 && until <= t.pitIn);
    text(
      'gpCall',
      inLane ? 'Пит-лейн' : c.request ? 'Шины ' + c.request : noPit ? 'Остаток ' + pct + '%' : 'Боксы',
    );
    text('gpTemp', (noPit ? '' : pct + '% · ') + Math.round(c.temp) + ' °C');
    $('gpPit').disabled = !!inLane || !!waiting || noPit;
    $('gpPit').classList.toggle('called', !!c.request);
    $('gpPit').classList.toggle(
      'needed',
      !c.request && r.mandatory && ((!r.hasStrategy() && c.lap === r.config.laps - 1) || c.wear > 0.74),
    );
    const energy = clamp(c.energy * 0.25);
    $('powerLevel').style.transform = 'scaleX(' + energy.toFixed(3) + ')';
    text(
      'powerLabel',
      (c.boost > 0.1 ? 'Буст' : c.overtake ? 'Обгон' : 'ERS') + ' ' + Math.round(energy * 100) + '%',
    );
    $('hybrid').classList.toggle('deploying', c.boost > 0.1);
    const msg = r.news?.until > r.time ? r.news : null;
    if (c.aero > 0.78) {
      if (openAt < 0) openAt = r.time;
    } else if (c.aero < 0.15) openAt = -1;
    const flag = r.sc
      ? msg?.text.startsWith('Машина безопасности')
        ? ''
        : 'SC · Без обгонов'
      : r.yellow > r.time
        ? 'Жёлтый флаг'
        : openAt >= 0 && r.time - openAt < 1.6
          ? 'Крылья открыты'
          : '';
    text('raceControl', flag);
    $('raceControl').classList.toggle('warning', !!r.sc || r.yellow > r.time);
    const service = inLane?.phase === 'stop';
    let radio = service
      ? (inLane.time < inLane.pen ? 'Штраф' : c.front > 0.22 ? 'Замена крыла' : 'Пит-стоп') +
        ' · ' +
        inLane.time.toFixed(1) +
        ' с'
      : r.time < 0.9 && !waiting
        ? 'Старт!'
        : msg?.text || '';
    if (!radio && c.request && until < t.pitIn + 310 && until > t.pitIn)
      radio = 'Въезд в боксы через ' + Math.round(until - t.pitIn) + ' м';
    text('raceRadio', radio);
    $('raceRadio').dataset.flag = msg?.flag || 'normal';
    const damage = Math.max(c.front, c.rear, c.suspension);
    const warn =
      damage > 0.2
        ? (c.front === damage && c.single ? 'Нос' : 'Урон') + ' ' + Math.round(damage * 100) + '%'
        : '';
    const penalty = c.pen ? '+' + c.pen + ' с' : '';
    health.textContent = [warn, penalty].filter(Boolean).join(' · ');
    if (r.ghost) {
      const pose = r.ghost.at(r.time);
      text('gpGhost', r.ghost.name + ' ' + (pose.s > c.s ? '+' : '') + Math.round(pose.s - c.s) + ' м');
    } else text('gpGhost', '');
    meter();
  };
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
