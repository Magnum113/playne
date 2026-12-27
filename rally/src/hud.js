import { drivers, START, LENGTH, FINISH } from './plan.js';
import { roadX, clamp } from './course.js';
import { timeText } from './race.js';
import { DISTANCE, LAP, LAPS, progress, road } from './circuit.js';
import { city } from './mode.js';
import { motors, motorRPM } from './motors.js';
import { vehicles } from './vehicles.js';

// Окна игры наследуют настройку Playne. Приборы всегда контрастны поверх трассы.
function readTheme() {
  try {
    document.documentElement.dataset.theme =
      localStorage.getItem('playne:theme') === 'dark' ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
}
readTheme();
addEventListener('storage', (event) => {
  if (event.key === 'playne:theme' || event.key === null) readTheme();
});

const $ = (id) => document.getElementById(id);
const label = (id, text) => {
  const node = $(id);
  if (node.textContent !== String(text)) node.textContent = text;
};
const storageKey = city ? 'playne.aurora.4000.v8' : 'rally.severny.2400.v7';
let best = 0;
try {
  const stored = Number(localStorage.getItem(storageKey));
  if (Number.isFinite(stored) && stored > 0) best = stored;
} catch {}
function showRecord(time) {
  label('record', time ? timeText(time) : 'Нет заездов');
  $('record').classList.toggle('empty', !time);
}
showRecord(best);
let accountBest = null;
export function setAccountRecord(nickname, ms) {
  accountBest = nickname ? (ms || 0) / 1000 : null;
  const time = accountBest ?? best;
  showRecord(time);
  label('recordLabel', nickname ? 'Рекорд Playne' : 'Личный рекорд');
  if (accountBest) label('bestTime', timeText(accountBest));
}

let dialMotor;
let maxRPM;
function dial(motor) {
  dialMotor = motor;
  const step = motor.redline > 12000 ? 2000 : 1000;
  maxRPM = Math.ceil(motor.redline / step) * step;
  const count = (5 * maxRPM) / step;
  const point = (k, r) => {
    const a = ((135 + 270 * k) * Math.PI) / 180;
    return [120 + r * Math.cos(a), 120 + r * Math.sin(a)];
  };
  const arc = 'M' + point(0, 108) + ' A108 108 0 1 1 ' + point(1, 108);
  for (const id of ['arc', 'arcBack']) $(id).setAttribute('d', arc);
  let scale = '';
  let cuts = '';
  for (let i = 0; i <= count; i++) {
    const [x, y] = point(i / count, 77),
      big = i % 5 === 0,
      color = (i / count) * maxRPM >= motor.redline * 0.91 ? '#ffa072' : '#f7f7f2';
    if (i > 0 && i < count)
      cuts += '<path d="M' + point(i / count, 101) + 'L' + point(i / count, 115) + '"/>';
    scale +=
      '<path d="M' +
      point(i / count, 99) +
      ' L' +
      point(i / count, big ? 88 : 94) +
      '" stroke="' +
      color +
      '" stroke-width="' +
      (big ? 2.7 : 1.2) +
      '"/>';
    if (big)
      scale +=
        '<text x="' +
        x +
        '" y="' +
        y +
        '" fill="' +
        color +
        '" stroke="none">' +
        (i * step) / 5000 +
        '</text>';
  }
  $('scale').innerHTML = scale;
  $('notches').innerHTML = cuts;
}
const rows = drivers.map((d, i) => {
  const li = document.createElement('li');
  li.style.setProperty('--paint', d.color);
  if (!i) li.className = 'mine';
  li.innerHTML = '<b></b><span>' + d.name + '</span><i></i>';
  return li;
});
const nameFor = (race, i) => race.rivals?.[i - 1]?.nickname ?? drivers[i].name;
let previous = '';
function standings(race) {
  const order = race.order(),
    key = order.join('');
  if (key !== previous) {
    label('place', order.indexOf(0) + 1);
    order.forEach((id, index) => {
      rows[id].firstChild.textContent = index + 1;
      $('standings').append(rows[id]);
    });
    previous = key;
  }
  const me = race.cars[0];
  rows.forEach((row, i) => {
    const name = nameFor(race, i);
    if (row.children[1].textContent !== name) {
      row.children[1].textContent = name;
      row.children[1].title = name;
    }
    const diff = progress(race.cars[i]) - progress(me);
    const value =
      i === 0
        ? race.city
          ? vehicles[race.vehicle].name.split(' ')[0]
          : '№ ' + drivers[0].number
        : race.times[i] !== null
          ? 'Финиш'
          : Math.abs(diff) < 0.5
            ? '0 м'
            : (diff > 0 ? '+' : '−') + Math.round(Math.abs(diff)) + ' м';
    if (row.lastChild.textContent !== value) row.lastChild.textContent = value;
  });
}

// Та же ось дороги, что в физике. По горизонтали повороты увеличены.
const map = $('map'),
  ctx = map.getContext('2d');
// Чтение размеров карты после записи таймера и позиций принуждало
// браузер пересчитывать макет посреди каждого кадра.
let showMap = true,
  mapDirty = true;
new ResizeObserver(([entry]) => {
  showMap = entry.contentRect.width > 0;
  mapDirty = true;
}).observe(map);
const project = ({ x, z }) => [36 + x * 0.754, 241 + z * 0.754];
// Контур кольца постоянен. В кадре обновляем ближайший отрезок и метки.
const mapBase = city ? document.createElement('canvas') : null;
if (city) {
  mapBase.width = map.width;
  mapBase.height = map.height;
  const base = mapBase.getContext('2d');
  const circuit = new Path2D();
  for (let s = 0; s < LAP; s += 5) circuit.lineTo(...project(road(s)));
  circuit.closePath();
  base.lineJoin = ctx.lineJoin = 'round';
  base.lineWidth = 28;
  base.strokeStyle = '#04142adb';
  base.stroke(circuit);
  base.lineWidth = 12;
  base.strokeStyle = '#f6fbffea';
  base.stroke(circuit);
}
function cityMap(cars, ghost) {
  if (!showMap) return;
  ctx.clearRect(0, 0, map.width, map.height);
  ctx.drawImage(mapBase, 0, 0);
  ctx.lineWidth = 12;
  ctx.beginPath();
  for (let s = 0; s <= 133; s += 3) ctx.lineTo(...project(road(cars[0].s + s)));
  ctx.strokeStyle = '#61d7c1';
  ctx.stroke();
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = (j + i) % 2 ? 'white' : '#152035';
      ctx.fillRect(16 + i * 8, 233 + j * 8, 8, 8);
    }
  for (let i = 3; i >= 0; i--) {
    const car = cars[i];
    ctx.save();
    ctx.translate(...project(car));
    ctx.beginPath();
    if (!i) {
      ctx.rotate(car.h);
      ctx.moveTo(0, -29);
      ctx.lineTo(22, 20);
      ctx.lineTo(0, 11);
      ctx.lineTo(-22, 20);
      ctx.closePath();
    } else ctx.arc(0, 0, 13, 0, 2 * Math.PI);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#081526';
    ctx.stroke();
    ctx.fillStyle = i ? drivers[i].color : '#bea5f7';
    ctx.fill();
    ctx.restore();
  }
  if (ghost) {
    ctx.beginPath();
    ctx.arc(...project(ghost), 28, 0, 2 * Math.PI);
    ctx.strokeStyle = '#03152c';
    ctx.lineWidth = 13;
    ctx.stroke();
    ctx.strokeStyle = '#4cf8ff';
    ctx.lineWidth = 7;
    ctx.stroke();
  }
}
function minimap(cars, ghost) {
  if (!showMap) return;
  const s = -cars[0].z;
  const center = roadX(s);
  const at = (d, x = roadX(d)) => [200 + 2.55 * (x - center), 388 - (d - s) * 1.24];
  ctx.clearRect(0, 0, map.width, map.height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  const end = Math.min(FINISH, s + 301);
  for (let d = Math.max(START, s - 64); d < end; d += 3) ctx.lineTo(...at(d));
  ctx.lineTo(...at(end));
  ctx.lineWidth = 28;
  ctx.strokeStyle = '#071327aa';
  ctx.stroke();
  ctx.lineWidth = 13;
  ctx.strokeStyle = '#e7f2ffdc';
  ctx.stroke();
  if (end === FINISH) {
    const [x, y] = at(end);
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? 'white' : '#101927';
        ctx.fillRect(x - 25 + i * 10, y - 15 + j * 10, 10, 10);
      }
  }
  if (ghost && -ghost.z >= s - 64 && -ghost.z <= end) {
    ctx.beginPath();
    ctx.arc(...at(-ghost.z, ghost.x), 30, 0, Math.PI * 2);
    ctx.strokeStyle = '#041932';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#49faff';
    ctx.stroke();
  }
  for (let i = 3; i >= 0; i--) {
    const car = cars[i],
      d = -car.z;
    if (d > end || d < s - 64) continue;
    const [x, y] = at(d, car.x);
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    if (i === 0) {
      ctx.rotate(car.h);
      ctx.moveTo(0, -29);
      ctx.lineTo(22, 20);
      ctx.lineTo(0, 11);
      ctx.lineTo(-22, 20);
      ctx.closePath();
    } else ctx.arc(0, 0, 10, 0, 2 * Math.PI);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#081526';
    ctx.stroke();
    ctx.fillStyle = i ? drivers[i].color : '#bea5f7';
    ctx.fill();
    ctx.restore();
  }
}
const gearUp = document.querySelector('[data-control=up]');
let lastSignal, mapped, mappedAt;
export function updateHud(race, countdown, touch) {
  const me = race.cars[0],
    start = race.city ? 0 : START,
    length = race.city ? DISTANCE : LENGTH,
    distance = clamp(progress(me) - start, 0, length),
    left = Math.ceil(length - distance);
  const fraction = ((100 * distance) / length).toFixed(2) + '%';
  label('timer', timeText(race.time));
  label('speed', Math.round(me.v * 3.6));
  label('gear', me.forward < -0.55 || me.reverse > 0.35 ? 'R' : me.g + 1);
  const sliding = race.driftTime > 0.13;
  const recent = race.time - race.lastDriftAt < 1.46;
  const drift = $('drift');
  const hideDrift = countdown > 0 || (!sliding && !recent);
  if (drift.hidden !== hideDrift) drift.hidden = hideDrift;
  if (!drift.hidden) {
    drift.classList.toggle('held', sliding);
    drift.querySelector('strong').textContent =
      Math.round(sliding ? race.driftDistance : race.lastDrift) + ' м';
    drift.querySelector('span').textContent = sliding
      ? Math.round((Math.abs(me.sl) * 180) / Math.PI) + '°'
      : 'Завершён';
  }
  const motor = motors[race.vehicle];
  if (!touch && dialMotor !== motor) dial(motor);
  const revs = motorRPM(motor, me.rpm);
  if (touch) {
    $('revLevel').style.transform = 'scaleX(' + clamp(revs / motor.redline).toFixed(3) + ')';
  } else {
    const ratio = clamp(revs / maxRPM);
    $('arc').style.strokeDashoffset = 100 - 100 * ratio;
    $('dialTip').setAttribute('transform', 'rotate(' + (-135 + 270 * ratio) + ' 120 120)');
  }
  $('speedometer').classList.toggle('redline', revs >= motor.redline * 0.91);
  const lapLabel = 'Круг ' + Math.min(Math.floor(distance / LAP) + 1, LAPS) + '/' + LAPS;
  label('remaining', race.city ? lapLabel + ' · ' + left + ' м' : left + ' м до финиша');
  if ($('condition').hidden !== me.damage <= 0.05) $('condition').hidden = me.damage <= 0.05;
  if (!$('condition').hidden) {
    const text = 'Кузов ' + Math.round(100 * (1 - me.damage)) + '%';
    const value = $('condition').querySelector('span');
    if (value.textContent !== text) value.textContent = text;
    $('condition').classList.toggle('severe', me.damage >= 0.52);
  }
  $('progress').style.width = fraction;
  $('marker').style.left = fraction;
  // За 1/30 секунды метка сдвигается на долю пикселя. Стрелка, время,
  // скорость и сигналы по-прежнему синхронны с каждым кадром.
  if (!touch || mapDirty || race !== mapped || race.done || race.frame - mappedAt >= 4) {
    mapDirty = false;
    mapped = race;
    mappedAt = race.frame;
    standings(race);
    (race.city ? cityMap : minimap)(race.cars, race.ghostPose);
  }
  if ($('ghostHud').hidden !== !race.ghost) $('ghostHud').hidden = $('ghostMarker').hidden = !race.ghost;
  if (race.ghost) {
    const g = race.ghostPose;
    const gap = Math.round(progress(g) - progress(me));
    $('ghostMarker').style.left = (100 * clamp((progress(g) - start) / length)).toFixed(2) + '%';
    const pedal = g.buttons & 16 ? 'Ручник' : g.buttons & 2 ? 'Тормоз' : g.buttons & 1 ? 'Газ' : 'Накат';
    const turn = g.buttons & 4 ? '← ' : g.buttons & 8 ? '→ ' : '';
    label('ghostName', race.ghost.nickname);
    label(
      'ghostGap',
      g.finished
        ? 'На финише'
        : gap === 0
          ? 'Вровень'
          : gap > 0
            ? 'Впереди на ' + gap + ' м'
            : 'Позади на ' + -gap + ' м',
    );
    label('ghostSpeed', g.finished ? timeText(race.ghost.ms / 1000) : Math.round(g.v * 3.6) + ' км/ч');
    label('ghostAction', countdown || g.finished ? '' : turn + pedal);
  }
  const signal =
    countdown > 0 ? String(Math.ceil(countdown)) : race.time < (touch ? 0.7 : 0.95) ? 'Старт!' : '';
  if (signal !== lastSignal) {
    lastSignal = signal;
    label('signal', signal);
    $('hud').dataset.lights = signal ? String(Math.ceil(countdown)) : '';
    $('signal').classList.toggle('go', !countdown);
    if (signal && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('signal').animate(
        [
          { scale: '1.22', opacity: 0 },
          { scale: '1', opacity: 1, offset: 0.21 },
          { scale: '.98', opacity: 1, offset: 0.69 },
          { scale: '.96', opacity: touch && !countdown ? 0 : 1 },
        ],
        { duration: touch && !countdown ? 700 : 790 },
      );
  }
  const off = (Math.abs(me.d) > (race.city ? 7.47 : 3.58) && me.v < 6) || (me.rub > 0 && me.v < 1.4);
  const blocked =
    !touch &&
    race.cars.some((car, i) => {
      if (!i) return false;
      const gap = progress(car) - progress(me);
      return (
        race.times[i] === null &&
        gap > 0 &&
        gap < 6 &&
        Math.abs(race.city ? me.d - car.d : me.x - car.x) < 1.9
      );
    });
  const up =
    race.manual && !countdown && revs >= motor.redline * 0.976 && me.g < 6 && me.thr > 0.2 && !sliding;
  gearUp.classList.toggle('suggest', touch && up);
  let hint = '';
  if (countdown) {
    if (race.manual && !touch) hint = 'Q — ниже  ·  E — выше';
  } else if (race.manual && me.overrev > 0) hint = 'Сначала сбавьте скорость';
  else if (Math.cos(me.offAngle) < -0.24)
    hint = touch ? 'Обратное направление' : 'Обратное направление · R на трассу';
  else if (!sliding) {
    if (up && !touch) hint = 'E · Повысить передачу';
    else if (race.city && race.lapTime && race.time - race.lapTime < 2.5)
      hint = 'Последний круг · ' + timeText(race.lapTime);
    else if (off) hint = touch ? 'Задний ход · держите тормоз' : 'S · Задний ход   R · На трассу';
    else if (me.v < 1 && me.reverse < 0.25) {
      if (!touch) hint = 'Удерживайте W или ↑ для разгона';
      else if (race.time > 1.35) hint = 'Джойстик вверх для разгона';
    } else if (!touch && race.time > 1.8 && race.time < 5.2 && !me.lock) hint = 'A или D + пробел для заноса';
    else if (!touch && blocked && me.v > 15) hint = '←  Выберите сторону для обгона  →';
  }
  label('hint', hint);
}

export function finishHud(race) {
  const current = accountBest ?? best;
  const personal = !current || Math.round(race.time * 1000) < Math.round(current * 1000);
  if (accountBest === null && personal) {
    best = race.time;
    try {
      localStorage.setItem(storageKey, String(best));
    } catch {}
  }
  if (accountBest === null) showRecord(best);
  label('bestTime', timeText(personal ? race.time : current));
  const versus = $('versus');
  versus.hidden = !race.ghost;
  if (race.ghost) {
    const delta = Math.round(race.time * 1000) - race.ghost.ms;
    versus.querySelector('span').textContent = race.ghost.nickname;
    versus.querySelector('time').textContent = timeText(race.ghost.ms / 1000);
    versus.querySelector('b').textContent =
      delta === 0
        ? 'Ничья'
        : (delta < 0 ? 'Вы быстрее на ' : 'Вы медленнее на ') +
          (Math.abs(delta) / 1000).toFixed(3).replace('.', ',') +
          ' с';
  }
  label('rank', race.place + ' место');
  label('yourTime', timeText(race.time));
  label('maximum', Math.round(race.topSpeed * 3.6) + ' км/ч');
  $('bestSlide').hidden = !race.longestDrift;
  $('bestSlide').querySelector('b').textContent = Math.round(race.longestDrift) + ' м';
  $('laps').hidden = !race.city;
  if (race.city) {
    label('lapOne', timeText(race.lapTime));
    label('lapTwo', timeText(race.time - race.lapTime));
  }
  label('bestLabel', personal ? 'Личный рекорд' : 'Ваше время');
  $('bestLabel').classList.toggle('new', personal);
  label('arrivalRank', race.place);
  label('arrivalTime', timeText(race.time));
  $('arrival').classList.toggle('winner', race.place === 1);
  const sliding = race.driftTime > 0.13;
  $('arrivalSlide').hidden = !sliding;
  if (sliding)
    $('arrivalSlide').querySelector('span').textContent = 'Дрифт · ' + Math.round(race.driftDistance) + ' м';
  $('results').replaceChildren();
}

export function finishOrder(race, result) {
  const rows = result.map(({ i, time }, rank) => {
    const row = document.createElement('li');
    if (!i) row.className = 'mine';
    const place = document.createElement('b');
    place.textContent = rank + 1;
    const number = document.createElement('small');
    number.textContent = '№ ' + drivers[i].number;
    const driver = document.createElement('span');
    const showCar = race.city || race.grid[i] !== 0;
    driver.textContent =
      nameFor(race, i) + (showCar ? ' · ' + vehicles[race.grid[i]].name.split(' ')[0] : '');
    driver.title = driver.textContent;
    const clock = document.createElement('time');
    clock.textContent = time === null ? 'Сход' : timeText(time);
    row.append(place, number, driver, clock);
    return row;
  });
  $('results').replaceChildren(...rows);
}
