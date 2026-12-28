import { mustChange, pitDistance, PIT_LIMIT } from './pit.js';
import { A } from '../world.js';
import { byCircuit } from '../battle-routes.js';
import { START, LENGTH } from '../plan.js';
import { roadX } from '../course.js';
import { vehicles } from '../vehicles.js';
import { teams } from './teams.js';
import { venues } from './venues.js';
import {
  circuits,
  port,
  sample,
  rounds,
  types,
  compounds,
  surfaces,
  weatherNames,
  lapLabel,
  distanceLabel,
  defaultTyre,
  settings,
} from './spec.js';

export const $ = (id) => document.getElementById(id);
export const svg = (name) => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
export const chevron = svg('turn');
export function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
export function read(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
export const gearKey = 'playne.race.transmission';
export const configKey = (mode) => 'playne.race.' + mode + '.2026';
export function storeConfig(config) {
  const cfg = settings(config);
  save(configKey(cfg.mode), JSON.stringify(cfg));
  save(gearKey, cfg.manual ? 'manual' : 'auto');
}
export function configFromRoute() {
  const url = new URLSearchParams(location.search);
  const mode = url.get('mode') === 'asphalt' ? 'asphalt' : 'formula';
  let loaded;
  try {
    loaded = JSON.parse(read(configKey(mode), '{}'));
  } catch {}
  return settings({
    ...loaded,
    mode,
    track: url.get('circuit') || loaded?.track,
    vehicle: Number(url.get('car')) || loaded?.vehicle,
    manual: read(gearKey) === 'manual',
  });
}
export function locationFor(config) {
  const c = settings(config);
  if (c.track === 'port' && c.vehicle < 11) return '?gt=' + vehicles[c.vehicle].key;
  return '?mode=' + c.mode + '&circuit=' + c.track + '&car=' + c.vehicle;
}
export function navigate(config) {
  if (config.manual !== undefined) storeConfig(config);
  location.href = location.pathname + locationFor(config);
}
const projection = new WeakMap();
export function mapInfo(t) {
  if (projection.has(t)) return projection.get(t);
  const points = [];
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < 600; i++) {
    const p = sample(t, (t.length * i) / 600);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.z);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.z);
    points.push(p);
  }
  const scale = Math.min(182 / (maxX - minX), 107 / (maxY - minY));
  const xy = (p) => [100 + (p.x - (minX + maxX) / 2) * scale, 62 + (p.z - (minY + maxY) / 2) * scale];
  const positions = points.map(xy);
  const path = 'M' + positions.map((a) => a.map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z';
  const info = { path, xy, positions };
  projection.set(t, info);
  return info;
}
export function routeSvg(t) {
  const { path, positions } = mapInfo(t);
  return (
    '<svg class="routeDrawing" viewBox="0 0 200 124"><path stroke-width="5.6" d="' +
    path +
    '"/><circle cx="' +
    positions[0][0] +
    '" cy="' +
    positions[0][1] +
    '" r="7"/></svg>'
  );
}
export function selection(category, title, kind) {
  const dialog = $('selection');
  $('circuitFilters')?.remove();
  dialog.className = kind;
  $('selectionCategory').textContent = category;
  $('selectionTitle').textContent = title;
  const content = $('selectionBody');
  content.replaceChildren();
  content.scrollTop = 0;
  $('closeSelection').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  return content;
}
function item(parent, text, chosen, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = text;
  if (chosen !== undefined) button.setAttribute('aria-pressed', String(chosen));
  button.onclick = handler;
  parent.append(button);
  return button;
}
function accept(callback, value) {
  $('selection').close();
  callback(value);
}
function snowRoute() {
  const values = Array.from({length: 151}, (_,i) => roadX(START + i * LENGTH / 150));
  const lo = Math.min(...values), span = Math.max(1, Math.max(...values) - lo);
  const path = values.map((v, i) => (10 + i * 1.2).toFixed(1) + ' ' + (18 + 88 * (v - lo) / span).toFixed(1)).join('L');
  return '<svg class="routeDrawing" viewBox="0 0 200 124"><path stroke-width="5.6" d="M' + path + '"/></svg>';
}

export function trackPicker(mode, current, onchange) {
  const root = selection(
    mode === 'formula' ? 'Формула 1 · 2026' : mode === 'battle' ? 'Боевая гонка' : 'Гонки по асфальту',
    'Трассы',
    'trackPicker',
  );
  const choices = circuits.filter((t) =>
    mode === 'battle' ? t === port || byCircuit(t.key) : mode !== 'formula' || t !== port,
  );
  if (mode === 'battle')
    choices.push({key:'snow', name:'Северный перевал', country:'Снежное ралли', length:LENGTH, round:0});
  const tabs = document.createElement('div');
  tabs.id = 'circuitFilters';
  tabs.className = 'gpTabs';
  root.before(tabs);
  choices.sort(
    (a, b) => Number(b.key === current) - Number(a.key === current) || (a.round ?? 0) - (b.round ?? 0),
  );
  const buttons = choices.map((t) => {
    const night = venues[t.key]?.night;
    const moon = night
      ? '<i class="afterDark" aria-label="Ночная трасса"><svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M8 1.8a8.3 8.3 0 1 0 10.1 10.6A7.6 7.6 0 0 1 8 1.8Z"/></svg></i>'
      : '';
    const b = item(
      root,
      moon +
        (t.key === 'snow' ? snowRoute() : routeSvg(t)) +
        '<small>' +
        (t.flag || '') +
        ' ' +
        t.country +
        '</small><b>' +
        t.name +
        '</b>' +
        '<span>' +
        distanceLabel(t.length) +
        (mode === 'battle' ? ' · ' + (t === port ? '2 круга' : t.key === 'snow' ? 'спринт' : '1 круг')
         : t.turns ? ' · ' + t.turns + ' пов.' : '') +
        '</span>' +
        svg('check'),
      t.key === current,
      () => accept(onchange, t.key),
    );
    b.dataset.track = t.key;
    return b;
  });
  const filters = [
    ['Все · ' + choices.length, () => true],
    ['Городские', (t) => t === port || venues[t.key]?.urban],
    ['Ночные', (t) => venues[t.key]?.night],
  ];
  filters.forEach(([label, test], i) => {
    const b = item(tabs, label, !i, () => {
      for (const button of tabs.children) button.setAttribute('aria-pressed', String(button === b));
      buttons.forEach((card, j) => (card.hidden = !test(choices[j])));
      root.scrollTop = 0;
    });
  });
}
export function showCar(el, id) {
  const formula = id >= 11;
  el.style.backgroundImage =
    'url("' + A(formula ? 'gp26-cars.webp' : 'show-' + vehicles[id].key + '.webp') + '")';
  el.style.backgroundSize = formula ? '100% 1100%' : 'contain';
  el.style.backgroundPosition = formula ? '0 ' + (id - 11) * 10 + '%' : 'center';
}
export function carPicker(mode, id, onchange) {
  const root = selection(mode === 'formula' ? 'Формула 1 · 2026' : 'Асфальт', 'Гараж', 'carPicker');
  const tabs = document.createElement('div'),
    fleet = document.createElement('div');
  tabs.className = 'gpTabs';
  fleet.className = 'carStore';
  if (mode === 'asphalt') root.append(tabs);
  root.append(fleet);
  function open(single) {
    fleet.replaceChildren();
    tabs.replaceChildren();
    if (mode === 'asphalt') {
      item(tabs, 'Гоночные', !single, () => open(false));
      item(tabs, 'Болиды 2026', single, () => open(true));
    }
    const list = single ? teams : vehicles.slice(1);
    list.forEach((v, i) => {
      const index = single ? 11 + i : i + 1;
      const text = single
        ? '<div class="teamLine"><b>' +
          v.name +
          '</b><i>' +
          v.numbers[0] +
          '</i></div><small>' +
          v.car +
          ' · ' +
          v.engine +
          '</small>'
        : '<b>' + v.name + '</b><small>' + v.speed + ' км/ч</small>';
      const button = item(fleet, '<div class="miniCar"></div>' + text + svg('check'), index === id, () =>
        accept(onchange, index),
      );
      button.dataset.vehicle = index;
      button.style.setProperty('--team', v.color || '#bea5f7');
      showCar(button.firstElementChild, index);
    });
  }
  open(id >= 11);
}
export const tyreTag = (type) =>
  '<i class="tyreIcon" style="--rubber:' + compounds[type].color + '">' + type + '</i>';
export function strategy(config, apply) {
  const cfg = { ...config },
    formula = config.mode === 'formula';
  const root = selection(formula ? 'Формула 1 · 2026' : 'Гонки по асфальту', 'Настройки', 'strategy');
  function option(label, options, key, describe, change) {
    const row = document.createElement('section');
    const caption = document.createElement('h3');
    caption.textContent = label;
    const choices = document.createElement('div');
    choices.className = 'gpTabs';
    for (const [j, value] of options.entries()) {
      const b = item(choices, describe(value, j), cfg[key] === value, () => {
        cfg[key] = value;
        change?.(value);
        refresh();
      });
      b.dataset[key] = value;
    }
    row.append(caption, choices);
    root.append(row);
    return row;
  }
  function note(text, style = '') {
    const p = document.createElement('p');
    p.className = style;
    p.textContent = text;
    root.append(p);
  }
  function refresh() {
    root.replaceChildren();
    if (formula) {
      const full = rounds[config.track];
      option(
        'Дистанция',
        [1, 3, 5, full],
        'laps',
        (v) => (v === 1 ? 'Спринт' : lapLabel(v)),
        (v) => {
          if (cfg.weather === 'mixed') cfg.tyre = v === 1 ? 'I' : 'M';
        },
      );
      note(
        cfg.laps === 1
          ? 'Один круг без пит-стопа. Выберите шины на всю дистанцию.'
          : 'На сухой трассе нужны два разных состава. Заезжайте в боксы до последнего круга.',
      );
      option(
        'Погода',
        surfaces,
        'weather',
        (_, i) => weatherNames[i],
        (v) => (cfg.tyre = v === 'mixed' && cfg.laps === 1 ? 'I' : defaultTyre(v)),
      );
      option('Стартовые шины', types, 'tyre', tyreTag).className = 'tyreRow';
      note(
        compounds[cfg.tyre].name +
          ' · ' +
          {
            S: 'Быстро прогреваются и быстрее изнашиваются.',
            M: 'Баланс сцепления и ресурса.',
            H: 'Долгий отрезок, медленный прогрев.',
            I: 'Для влажного асфальта и небольшого дождя.',
            W: 'Для сильного дождя и глубоких луж.',
          }[cfg.tyre],
        'rubberText',
      );
    }
    option('Помощь в поворотах', [false, true], 'pro', (v) => (v ? 'Без помощи' : 'Линия и торможение'));
    note(
      cfg.pro
        ? 'Тормозите сами перед поворотами.'
        : 'Красные отметки показывают, где машина начнёт тормозить. Рулите сами.',
    );
    const run = item(root, 'Готово ' + svg('check'), undefined, () => accept(apply, cfg));
    run.className = 'primary';
  }
  refresh();
}
const stints = {
  S: 'Лучшее сцепление, быстрый износ',
  M: 'Баланс скорости и ресурса',
  H: 'Для длинного отрезка',
  I: 'Влажная трасса и слабый дождь',
  W: 'Для сильного дождя',
};

export function pitStrategy(r, apply) {
  const c = r.me;
  const distance = pitDistance(r);
  const required = mustChange(r, distance);
  const direction = r.track.pitSide > 0 ? 'справа' : 'слева';
  const advice = r.advice();
  const root = selection(
    'Въезд ' + direction + ' · ' + (distance ? Math.ceil(distance) + ' м' : 'сейчас'),
    'Пит-стоп',
    'pitPicker',
  );
  const summary = document.createElement('section');
  summary.className = 'pitPlan';
  const wear = Math.max(0, Math.round((1 - c.wear) * 100));
  const jobs = [];
  if (c.pen) jobs.push('Штраф +' + c.pen + ' с');
  if (c.front > 0.22) jobs.push('Замена крыла +5,3 с');
  summary.innerHTML =
    '<div>' + tyreTag(c.tyre) + '<strong>Остаток ' + wear + '%</strong><span>' +
    Math.round(c.temp) + ' °C</span><em>' + Math.round(3.6 * PIT_LIMIT) + ' км/ч</em></div>' +
    '<p>Выберите шины для автозаезда в боксы.</p>' +
    (required ? '<b>Последний въезд. Нужен другой состав.</b>' : '') +
    (jobs.length ? '<b>' + jobs.join(' · ') + '</b>' : '');
  root.append(summary);

  for (const t of types) {
    const invalid = required && c.tyre === t;
    const note = invalid ? 'Уже использован' : stints[t];
    const label = c.request === t ? 'Выбрано' : t === advice ? 'Совет' : '';
    const button = item(root,
      tyreTag(t) + '<span><b>' + compounds[t].name + '</b><small>' + note + '</small></span>' +
      (label ? '<strong>' + label + '</strong>' : ''),
      c.request === t, () => accept(apply, t),
    );
    button.dataset.tyre = t;
    button.classList.toggle('teamAdvice', t === advice);
    button.disabled = invalid;
  }
  if (c.request) item(root, 'Отменить заезд в боксы', undefined, () => accept(apply, null));
}
