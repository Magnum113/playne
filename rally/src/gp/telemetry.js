import { $, svg, tyreTag, mapInfo } from './pickers.js';
import { clamp, clock, compounds, mod, sample } from './spec.js';
import { lowGrip, straightZones, wingInfo } from './zones.js';
import { mustChange, pitDistance, pitGuide, serviceStage, PIT_LIMIT } from './pit.js';
import { motorRPM, motors } from '../motors.js';

const decimal = (n, digits = 1) => n.toFixed(digits).replace('.', ',');
const write = (node, value) => {
  const next = String(value);
  if (node.textContent !== next) node.textContent = next;
};
const set = (id, value) => write($(id), value);
const attr = (node, name, value) => {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
};
const wingIcon =
  '<svg aria-hidden="true" viewBox="0 0 34 22" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M2 5v15h5m25-15v15h-5M4 16h26"/><path class="activeFlap" d="M5 10h24"/></svg>';
const entryIcon =
  '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3.5"><path d="M6 28v-8c0-6 4-10 10-10h11m-8-7 8 7-8 8"/></svg>';

export function mountInstruments(hood) {
  // Keep the touch controller and race lights attached to the original HUD.
  hood.dataset.pit = '';
  hood.querySelector('.cluster').remove();
  hood.querySelector('.route').remove();
  $('standings').remove();
  $('speedometer').remove();
  hood.insertAdjacentHTML(
    'beforeend',
    `
  <div id="gpTower">
    <div class="towerHeader">
      <div class="towerPosition"><b id="place"></b><span id="fieldSize"></span></div>
      <div class="towerLap"><span>Круг</span><b id="gpLap"></b><span id="gpLaps"></span></div>
    </div>
    <div class="sectorBand" aria-hidden="true">
      <i><i></i></i><i><i></i></i><i><i></i></i>
    </div>
    <ol id="standings" aria-label="Интервалы относительно вас"></ol>
    <button id="gpPit" type="button" aria-keyshortcuts="B" aria-haspopup="dialog">
      <span id="gpTyre"></span><span class="gpBoxInfo"><b id="gpCall"></b><small id="gpTemp"></small></span>
      <span class="boxButton"><kbd>B</kbd>${svg('turn')}</span>
    </button>
    <div id="gpHealth"></div>
  </div>
  <div id="gpClock">
    <div><span>Круг</span><time id="timer"></time></div>
    <div class="lapBest"><span id="gpSplit"></span><b id="gpBest"></b></div>
    <div id="gpGhost"></div>
  </div>
  <div id="gpDrive">
    <div id="speedometer">
      <div class="engineLights" aria-hidden="true"><i id="revLevel"></i></div>
      <div class="driveRow">
        <b id="gear" aria-label="Передача"></b>
        <div class="driveSpeed"><b id="speed"></b><small>км/ч</small></div>
        <div class="pedalInput" aria-hidden="true"><i id="gpBrake"></i><i id="gpGas"></i></div>
      </div>
    </div>
    <div id="hybrid"><kbd>X</kbd><b id="boostLabel"></b><i><i id="powerLevel"></i></i><strong id="powerLabel"></strong></div>
  </div>
  <button type="button" id="gpWing" aria-keyshortcuts="Shift" aria-pressed="false">
    <span class="wingMark">${wingIcon}<b>DRS</b></span>
    <span class="wingStatus"><b id="wingLabel"></b><span id="wingDistance"></span></span><kbd>Shift</kbd>
  </button>
  <div id="gpMessages">
    <div id="raceControl" role="status"></div>
    <div id="raceRadio" role="status"></div>
  </div>
  <button id="pitApproach" hidden type="button" aria-haspopup="dialog">
    <span class="boxArrow">${entryIcon}</span>
    <span class="entryCopy"><b id="entryTitle"></b><span id="entryHint"></span></span>
    <strong id="entryDistance"></strong>
    <i class="entryMeter"></i>
  </button>
  <div id="gpService" hidden>
    <div class="laneStatus">
      <span id="pitLimit">80</span><b id="laneTitle"></b><time id="laneValue"></time>
    </div>
    <div class="jobStatus">
      <div class="jobClock"><small id="jobTitle">Пит-стоп</small><span><time id="jobTime"></time> с</span></div>
      <div class="jobWork">
        <div id="jobTyres"></div><b id="jobStage" role="status"></b>
        <div id="jobBar"><i></i><i></i><i></i><i></i></div>
      </div>
    </div>
  </div>`,
  );
  $('map').width = 400;
  $('map').height = 248;
}

// Relative intervals are timed at common 5 m gates, even when the cars
// brake at different moments. The last lap fits in one ring per car.
function timingGates(r) {
  const n = Math.ceil(r.track.length / 5);
  const gates = r.cars.map((car) => ({
    times: new Float32Array(n),
    s: car.s,
    time: r.time,
  }));
  function record() {
    for (const c of r.cars) {
      const row = gates[c.id];
      if (c.s <= row.s) {
        row.time = r.time;
        continue;
      }
      for (let j = Math.max(0, Math.floor(row.s / 5) + 1); j * 5 <= c.s; j++)
        row.times[j % n] = row.time + ((r.time - row.time) * (j * 5 - row.s)) / (c.s - row.s);
      row.time = r.time;
      row.s = c.s;
    }
  }
  function gap(c) {
    const delta = r.me.s - c.s;
    const sign = delta < 0 ? '−' : '+';
    if (Math.abs(delta) > r.track.length) return sign + Math.floor(Math.abs(delta) / r.track.length) + ' кр.';
    const ix = Math.floor(Math.min(c.s, r.me.s) / 5) % n;
    const dt = gates[c.id].times[ix] - gates[0].times[ix];
    if (ix < 0 || !gates[0].times[ix] || !gates[c.id].times[ix])
      return r.time ? sign + Math.round(Math.abs(delta)) + ' м' : '—';
    return (dt < 0 ? '−' : '+') + decimal(Math.abs(dt), 2) + ' с';
  }
  return { record, gap };
}

function tower(r) {
  const c = r.me,
    field = $('standings'),
    stamps = timingGates(r);
  const rows = r.cars.map((car) => {
    const row = document.createElement('li');
    row.innerHTML = '<b></b><span></span><time></time><em></em>';
    write(row.children[1], car.name);
    row.classList.toggle('mine', !car.id);
    row.style.setProperty('--paint', car.team?.color || '#b9a2ff');
    return row;
  });
  const count = Math.min(5, r.cars.length);
  const bands = document.querySelectorAll('.sectorBand>i');
  set('fieldSize', '/ ' + r.cars.length);
  set('gpLaps', '/ ' + r.config.laps);
  let lineup = '',
    lastCompound;
  const split = (j) => c.sectors[j] - (c.sectors[j - 1] ?? 0);
  const clockPanel = $('gpClock');
  return (waiting) => {
    stamps.record();
    const from = clamp(c.order - 3, 0, Math.max(0, r.cars.length - count));
    const near = r.order.slice(from, from + count);
    const key = near.map((o) => o.id).join('-');
    if (key !== lineup) {
      field.replaceChildren(...near.map((o) => rows[o.id]));
      lineup = key;
    }
    const mobileStart = clamp(c.order - 2, 0, Math.max(0, r.cars.length - 3));
    for (const entry of near) {
      const row = rows[entry.id];
      row.classList.toggle('far', entry.order <= mobileStart || entry.order > mobileStart + 3);
      write(row.firstElementChild, entry.order);
      const state = entry.dnf ? 'Сход' : entry.finish ? 'Финиш' : entry.pitting ? 'PIT' : null;
      write(
        row.children[2],
        state || (!entry.id ? (c.team ? '№ ' + c.number : '0,00 с') : stamps.gap(entry)),
      );
      row.classList.toggle('inBox', !!entry.pitting);
      if (r.formula && row.lastElementChild.textContent !== entry.tyre) {
        write(row.lastElementChild, entry.tyre);
        row.lastElementChild.style.setProperty('--rubber', compounds[entry.tyre].color);
      }
    }
    set('gpLap', c.lap);
    const lapPosition = mod(Math.max(c.s, 0), r.track.length) / r.track.length;
    const k = c.sectors.length - 1;
    const show = k >= 0 && !c.pitting && r.time - c.sectors[k] < 3.2;
    const completedLap = show && k % 3 === 2;
    bands.forEach((b, i) => {
      const index = (c.lap - (completedLap ? 2 : 1)) * 3 + i;
      const timed = index >= 3 && index <= k;
      b.classList.toggle('faster', timed && split(index) < split(index - 3));
      b.classList.toggle('slower', timed && split(index) > split(index - 3));
      const progress = completedLap ? 1 : clamp(lapPosition * 3 - i);
      b.firstChild.style.transform = 'scaleX(' + progress.toFixed(3) + ')';
    });
    // Use the existing clock for a brief split. On narrow screens the two
    // readings share one slot so the minimap stays in place.
    if (show) {
      const delta = k < 3 ? 0 : split(k) - split(k - 3);
      attr(
        clockPanel,
        'data-sector',
        k < 3 || Math.abs(delta) < 0.0005 ? 'time' : delta < 0 ? 'gain' : 'loss',
      );
      set('gpSplit', 'Сектор ' + ((k % 3) + 1));
      set(
        'gpBest',
        k < 3
          ? decimal(split(k), 3) + ' с'
          : (delta < -0.0005 ? '−' : '+') + decimal(Math.abs(delta), 3) + ' с',
      );
    } else {
      if (clockPanel.hasAttribute('data-sector')) clockPanel.removeAttribute('data-sector');
      set('gpSplit', c.laps.length ? 'Лучший' : 'До линии');
      set(
        'gpBest',
        c.laps.length ? clock(Math.min(...c.laps)) : Math.ceil((1 - lapPosition) * r.track.length) + ' м',
      );
    }
    if (!r.formula) return;
    const inLane = c.pitting;
    const noPit = !Number.isFinite(pitDistance(r));
    const wear = Math.max(0, Math.round((1 - c.wear) * 100));
    const needed = mustChange(r) || c.wear > 0.74 || c.front > 0.22;
    if (lastCompound !== c.tyre) {
      lastCompound = c.tyre;
      $('gpTyre').innerHTML = tyreTag(c.tyre);
    }
    set(
      'gpCall',
      inLane
        ? 'Пит-лейн'
        : c.request
          ? 'Боксы → ' + c.request
          : noPit
            ? r.config.laps === 1
              ? 'Без боксов'
              : 'Пит закрыт'
            : needed
              ? 'В боксы'
              : 'Пит-стоп',
    );
    set('gpTemp', wear + '% · ' + Math.round(c.temp) + ' °C');
    const btn = $('gpPit');
    const disabled = !!inLane || !!waiting || noPit;
    if (btn.disabled !== disabled) btn.disabled = disabled;
    attr(
      btn,
      'aria-label',
      $('gpCall').textContent + '. Шины ' + compounds[c.tyre].name + ', остаток ' + wear + '%',
    );
    btn.classList.toggle('called', !!c.request);
    btn.classList.toggle('needed', !c.request && needed && !noPit);
  };
}

function minimap(r) {
  const t = r.track,
    ctx = $('map').getContext('2d');
  const { path, xy } = mapInfo(t),
    loop = new Path2D(path);
  const routes = [0, 0.4].map((water) => {
    const path = new Path2D();
    for (const z of straightZones(t, water)) {
      path.moveTo(...xy(sample(t, z.start)));
      for (let d = 9; d < z.length; d += 9) path.lineTo(...xy(sample(t, z.start + d)));
      path.lineTo(...xy(sample(t, z.start + z.length)));
    }
    return path;
  });
  const point = (s, color, size, stroke) => {
    const [x, y] = xy(sample(t, s));
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.lineJoin = ctx.lineCap = 'round';
  return () => {
    ctx.clearRect(0, 0, 200, 124);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#050916d9';
    ctx.stroke(loop);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#f8f6fc';
    ctx.stroke(loop);
    if (r.me.single && r.water < 0.76 && !r.sc && r.time >= r.yellow) {
      ctx.lineWidth = 5.1;
      ctx.strokeStyle = '#36eec9';
      ctx.stroke(routes[+lowGrip(r.water)]);
    }
    if (r.formula && Number.isFinite(pitDistance(r))) {
      const [x, y] = xy(sample(t, -t.pitIn));
      ctx.fillStyle = '#141428';
      ctx.fillRect(x - 7, y - 7, 14, 14);
      ctx.strokeStyle = '#ceacff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 7, y - 7, 14, 14);
      ctx.fillStyle = '#e3cbff';
      ctx.font = 'bold 11px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('P', x, y + 4);
    }
    for (const c of r.cars)
      if (c.id && !c.dnf && !c.finish) point(c.s, c.team?.color || '#bd9bfa', 3.65, '#141728');
    if (r.sc) point(r.sc.s, '#ffb32a', 5, '#3b2501');
    if (r.ghost) point(r.ghost.at(r.time).s, '#7beeff', 4.8, '#1f3540');
    point(r.me.s, '#fff', 6.1, '#0f1022');
    point(r.me.s, '#352164', 2.52, '#352164');
  };
}

function pitDisplay(r) {
  const t = r.track,
    c = r.me,
    hud = $('hud'),
    approach = $('pitApproach'),
    service = $('gpService');
  let choice = '',
    previous = '',
    showUntil = 0;
  approach.classList.toggle('left', t.pitSide < 0);
  const direction = t.pitSide > 0 ? 'справа' : 'слева';
  const progress = $('jobBar').children;
  return (waiting) => {
    const pit = c.pitting;
    const distance = pitDistance(r);
    const required = mustChange(r, distance);
    const needed = required || c.wear > 0.74 || c.front > 0.22;
    if (c.request !== previous) {
      previous = c.request;
      if (c.request) showUntil = r.time + 2.7;
    }
    const guide = waiting ? null : pitGuide(r, distance, needed, showUntil);
    const show = guide !== null;
    const mode = pit?.phase ?? (show ? 'approach' : '');
    attr(hud, 'data-pit', mode);
    if (service.hidden === !!pit) service.hidden = !pit;
    if (approach.hidden === show) approach.hidden = !show;
    if (show) {
      const call = !!c.request;
      const here = distance === 0;
      approach.classList.toggle('booked', call);
      approach.classList.toggle('urgent', !call && needed);
      set('entryTitle', (call || here ? 'Въезд ' : 'Боксы ') + direction);
      set(
        'entryHint',
        call
          ? 'Автозаезд · ' + c.tyre + ' → ' + c.request
          : here
            ? 'Пересеките пунктир'
            : required
              ? 'Нужен другой состав'
              : c.front > 0.22
                ? 'Замена крыла'
                : c.wear > 0.74
                  ? 'Смените шины'
                  : 'Выбрать шины',
      );
      set('entryDistance', here ? 'Сейчас' : Math.ceil(distance) + ' м');
      approach.style.setProperty('--until', guide.toFixed(3));
    }
    if (!pit) return;
    const stop = pit.phase === 'stop',
      out = pit.phase === 'out';
    const limit = c.v <= PIT_LIMIT + 0.02;
    $('pitLimit').classList.toggle('slowing', !limit);
    const toGo = out ? pit.line + t.pitOut - c.s : pit.box - c.s;
    set('laneTitle', out ? 'До трассы' : limit ? 'До бокса' : 'Снижение скорости');
    set('laneValue', Math.max(0, Math.ceil(toGo)) + ' м');
    if (stop || out) {
      const key = pit.previous + pit.type;
      if (key !== choice) {
        $('jobTyres').innerHTML = tyreTag(pit.previous) + svg('turn') + tyreTag(pit.type);
        choice = key;
      }
      const elapsed = out ? c.pitTime : pit.time;
      set('jobTime', decimal(elapsed, 2));
      set('jobTitle', out ? 'Пит-стоп' : 'В боксах');
      const task = serviceStage(pit, c.service);
      set(
        'jobStage',
        out ? 'Выезд разрешён' : task === 'Штраф' ? 'Штраф ' + Math.ceil(pit.pen - pit.time) + ' с' : task,
      );
      const f = clamp((elapsed - pit.pen) / pit.duration);
      for (let i = 0; i < 4; i++) progress[i].style.transform = 'scaleX(' + clamp(f * 4 - i).toFixed(3) + ')';
    }
    service.classList.toggle('sent', out && c.s - pit.box < 30);
  };
}

function hybrid(r) {
  const c = r.me,
    btn = $('gpWing');
  return () => {
    const info = wingInfo(r);
    const pressed = info.state === 'open';
    attr(btn, 'data-state', info.state);
    attr(btn, 'aria-pressed', String(pressed));
    attr(btn, 'aria-disabled', String(!pressed && info.state !== 'ready'));
    set('wingLabel', info.label);
    set('wingDistance', info.metres ? info.metres + ' м' : '');
    const energy = clamp(c.energy * 0.25);
    $('powerLevel').style.transform = 'scaleX(' + energy.toFixed(3) + ')';
    set('boostLabel', c.boost > 0.1 ? 'Буст' : c.overtake ? 'Обгон' : 'ERS');
    set('powerLabel', Math.round(energy * 100) + '%');
    $('hybrid').classList.toggle('deploying', c.boost > 0.1);
  };
}

export function instruments(r) {
  const c = r.me;
  const standings = tower(r),
    map = minimap(r),
    panel = pitDisplay(r),
    energy = hybrid(r);
  const lights = document.querySelector('.lights'),
    bulbs = lights.querySelectorAll('i');
  const now = $('timer'),
    speed = $('speed'),
    gear = $('gear'),
    pos = $('place');
  const revs = $('revLevel'),
    brake = $('gpBrake'),
    gas = $('gpGas');
  const dial = $('speedometer');
  const ghost = $('gpGhost');
  ghost.replaceChildren();
  if (r.ghost) {
    const name = document.createElement('bdi');
    name.textContent = r.ghost.name;
    ghost.append(name, ' ', document.createElement('span'));
  }
  let update = -1,
    led = -1,
    prompt = -1;
  return (waiting = 0) => {
    const n = waiting > 0 ? clamp(1 + Math.floor((4.25 - waiting) / 0.67), 1, 5) : 0;
    if (n !== led) {
      lights.hidden = !n;
      bulbs.forEach((lamp, i) => lamp.classList.toggle('lit', i < n));
      led = n;
    }
    const rpm = clamp(
      c.single ? c.rpm / 12600 : motorRPM(motors[c.vehicle], c.rpm / 8300) / motors[c.vehicle].redline,
    );
    write(now, clock(Math.max(0, r.time - c.lastLap)));
    write(speed, Math.round(Math.abs(c.v) * 3.6));
    write(gear, c.v < -0.2 ? 'R' : c.gear);
    write(pos, c.order);
    revs.style.transform = 'scaleX(' + rpm.toFixed(3) + ')';
    brake.style.transform = 'scaleY(' + clamp(c.brake).toFixed(2) + ')';
    gas.style.transform = 'scaleY(' + clamp(c.gas).toFixed(2) + ')';
    dial.classList.toggle('redline', rpm > 0.926);
    if (r.formula) panel(waiting);
    if (c.single && (r.time >= prompt || c.drs !== ($('gpWing').dataset.state === 'open'))) {
      energy();
      prompt = r.time + 0.041;
    }
    if (r.time < update) return;
    update = r.time + 0.083;
    standings(waiting);
    map();
    const msg = r.news?.until > r.time ? r.news : null;
    const flag = r.sc
      ? r.sc.phase === 'restart'
        ? 'SC · Скоро рестарт'
        : 'SC · Без обгонов'
      : r.yellow > r.time
        ? 'Жёлтый флаг'
        : '';
    set('raceControl', flag);
    const stop = c.pitting;
    const radio =
      stop || msg?.text.startsWith('Машина безопасности') || !$('pitApproach').hidden
        ? ''
        : r.time < 0.79 && !waiting
          ? 'Старт!'
          : msg?.text || '';
    set('raceRadio', radio);
    attr($('raceRadio'), 'data-flag', msg?.flag || 'normal');
    const damage = Math.max(c.front, c.rear, c.suspension);
    const warn =
      damage > 0.2
        ? (c.front === damage && c.single
            ? 'Переднее крыло'
            : c.rear === damage && c.single
              ? 'Заднее крыло'
              : damage === c.suspension
                ? 'Подвеска'
                : 'Урон') +
          ' ' +
          Math.round(damage * 100) +
          '%'
        : '';
    set('gpHealth', [warn, c.pen ? '+' + c.pen + '\u00a0с' : ''].filter(Boolean).join(' · '));
    if (r.ghost) {
      const d = Math.round(r.ghost.at(r.time).s - c.s);
      write(ghost.lastElementChild, (d > 0 ? '+' : '') + d + ' м');
    }
  };
}
