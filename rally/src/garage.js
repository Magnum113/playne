import { battleUrl } from './battle-routes.js';
import { city, courseName, preference, modePath, battle, circuit, trackKey } from './mode.js';
import { vehicles } from './vehicles.js';
import { motors } from './motors.js';
import { previewEngine, stopPreview } from './audio.js';
import { A } from './world.js';
import garageCredits from './assets/garage-LICENSE.txt?raw';
import harborCredits from './assets/harbor-LICENSE.txt?raw';
import motorCredits from './assets/engines-LICENSE.txt?raw';
import simulationCredits from './assets/simulation-LICENSE.txt?raw';

const $ = (id) => document.getElementById(id);
const dialog = $('garage'),
  note = $('garageNote');
const choices = vehicles.slice(city ? 1 : 0);
const suggestion = city ? 'Выберите машину для заезда' : 'У всех машин раллийная настройка';
let chosen = choices[0];
try {
  const saved = localStorage.getItem(preference);
  const requested = city ? new URLSearchParams(location.search).get('gt') : null;
  chosen = choices.find((v) => v.key === (requested || saved)) ?? chosen;
  if (requested === chosen.key) localStorage.setItem(preference, requested);
} catch {}
export const vehicle = () => chosen.id;
const transmission = $('gearbox');
const transmissionKey = 'playne.race.transmission';
export const manual = () => document.body.hasAttribute('data-manual');
function gearbox(enabled) {
  document.body.toggleAttribute('data-manual', enabled);
  transmission.setAttribute('aria-pressed', String(enabled));
  transmission.querySelector('b').textContent = enabled ? 'Ручная' : 'Авто';
  transmission.title = enabled
    ? 'Ручная коробка · Q — ниже, E — выше. Включить автомат'
    : 'Включить ручную коробку передач';
}
try {
  gearbox(localStorage.getItem(transmissionKey) === 'manual');
} catch {
  gearbox(false);
}
transmission.onclick = () => {
  gearbox(!manual());
  try {
    localStorage.setItem(transmissionKey, manual() ? 'manual' : 'auto');
  } catch {}
};

function circuitTitle(name) {
  const title = $('titleFirst');
  title.textContent = name;
  // «Шанхай» при той же длине гораздо шире «Сузуки» в Unbounded.
  // Один замер на загрузке, дальше ширину пересчитывает сам контейнер.
  const text = name.toUpperCase();
  const font = '900 100px Unbounded';
  title.style.setProperty('--track-size', Math.min(17, 86 / text.length) + 'cqw');
  document.fonts.load(font, text).then(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = font;
    const width = ctx.measureText(text).width - 5 * text.length;
    title.style.setProperty('--track-size', Math.min(17, 9200 / width) + 'cqw');
  }).catch(() => {});
}

export function createGarage(swap, trackHash) {
  $(city ? 'asphalt' : 'snow').setAttribute('aria-current', 'page');
  $('asphalt').href = location.pathname + modePath('', true);
  $('snow').href = location.pathname + modePath('', false);
  $('battleSwitch').href = location.pathname + modePath('', city, !battle);
  $('battleSwitch').setAttribute(
    'aria-label',
    battle ? 'Вернуться в обычную гонку' : 'Включить боевую гонку',
  );
  $('battleSwitch').title = $('battleSwitch').getAttribute('aria-label');
  if (city && !battle) {
    $('circuits').hidden = false;
    $('distance').parentElement.hidden = true;
    $('circuits').onclick = async () => {
      const { trackPicker, navigate } = await import('./gp/pickers.js');
      trackPicker('asphalt', 'port', track=>navigate({mode:'asphalt',track,vehicle:chosen.id}));
    };
    const bolids = document.createElement('button');
    bolids.id = 'bolids';
    bolids.textContent = 'Болиды 2026';
    bolids.onclick = async () => {
      const { carPicker, navigate } = await import('./gp/pickers.js');
      dialog.close();
      carPicker('asphalt',11,vehicle=>navigate({mode:'asphalt',track:'port',vehicle}));
    };
    $('closeGarage').before(bolids);
  }
  if (!city) {
    $('titleFirst').textContent = 'Северный';
    $('titleLast').textContent = 'Перевал';
    $('discipline').textContent = 'Спринт';
    $('distance').textContent = '2,4 км';
    $('format').textContent = 'Снег и лёд';
    $('courseName').textContent = courseName + ' · 2,4 км';
    $('loading').querySelector('h2').textContent = 'Снежное ралли';
    document.title = 'Снежное ралли — Северный перевал | Playne';
  }
  document.body.dataset.mode = city ? 'city' : 'snow';
  $('stage').setAttribute('aria-label', 'Гонка · ' + courseName);
  $('garageCourse').textContent = courseName;
  for (const label of document.querySelectorAll('.raceCourse')) label.textContent = courseName;
  if (battle) {
    document.body.dataset.battle = 'on';
    const switcher = $('circuits');
    const tools = document.createElement('div');
    tools.className = 'battleTools';
    tools.append(switcher, $('inspect'));
    const portrait = matchMedia('(aspect-ratio < 108/100)');
    const placeTools = () => {
      if (portrait.matches) document.querySelector('.headline').append(tools);
      else document.querySelector('.intro').before(tools);
    };
    placeTools();
    portrait.addEventListener('change', placeTools);
    switcher.hidden = false;
    switcher.onclick = async () => {
      const { trackPicker } = await import('./gp/pickers.js');
      trackPicker('battle', trackKey, key => {
        if (key === trackKey) return;
        const carry = key === 'snow' || !city ? '' : '&gt=' + chosen.key;
        location.href = location.pathname + battleUrl(key) + carry + trackHash();
      });
    };
    if (circuit) {
      document.body.dataset.circuit = trackKey;
      circuitTitle(courseName);
      $('titleLast').textContent = '1 круг';
      $('loading').querySelector('h2').textContent = courseName;
    }
    $('discipline').textContent = 'Боевая гонка';
    $('start').querySelector('span').textContent = 'Начать бой';
    $('courseName').textContent = 'Бой · ' + courseName;
    for (const label of document.querySelectorAll('.raceCourse')) label.textContent = 'Бой · ' + courseName;
    document.title = 'Боевая гонка · ' + courseName + ' | Playne';
  }
  note.textContent = suggestion;
  const tiles = [];
  function reflect() {
    if (circuit) $('battleSwitch').href = location.pathname + '?mode=asphalt&circuit=' + trackKey + '&car=' + chosen.id;
    $('chosen').textContent = chosen.name;
    $('carPreview').src = A('show-' + chosen.key + '.webp');
    for (const [button, v] of tiles) button.setAttribute('aria-pressed', String(v === chosen));
  }
  function loadTiles() {
    for (const v of choices) {
      const tile = document.createElement('div');
      tile.className = 'vehicleTile';
      const b = document.createElement('button');
      b.className = 'selectCar';
      b.dataset.vehicle = v.key;
      const pic = document.createElement('img');
      pic.src = A('show-' + v.key + '.webp');
      pic.alt = '';
      b.append(pic);
      const mark = document.createElement('span');
      mark.className = 'selectedMark';
      mark.innerHTML = '<svg aria-hidden="true"><use href="#check" /></svg>';
      b.append(mark);
      const title = document.createElement('strong');
      title.textContent = v.name;
      b.append(title);
      const stat = document.createElement('small');
      const description = motors[v.id].name + (city ? ' · ' + v.speed + ' км/ч' : '');
      stat.textContent = description;
      b.append(stat);
      const sound = document.createElement('button');
      sound.className = 'listenEngine';
      const caption = (playing) => {
        sound.setAttribute('aria-pressed', String(playing));
        sound.title = (playing ? 'Остановить звук ' : 'Послушать двигатель ') + v.name;
        sound.setAttribute('aria-label', sound.title);
        sound.innerHTML =
          '<svg aria-hidden="true"><use href="#' + (playing ? 'pauseIcon' : 'sound') + '"/></svg>';
      };
      caption(false);
      sound.onclick = () => {
        if (sound.getAttribute('aria-pressed') === 'true') return stopPreview();
        stopPreview();
        caption(true);
        tile.classList.add('listening');
        let last = 0;
        previewEngine(
          v.id,
          () => {
            caption(false);
            tile.classList.remove('listening');
            stat.textContent = description;
          },
          (rpm) => {
            tile.style.setProperty('--revs', String(rpm / motors[v.id].redline));
            const value = Math.round(rpm / 10) * 10;
            if (last !== value) stat.textContent = value.toLocaleString('ru-RU') + ' об/мин';
            last = value;
          },
        );
      };
      b.onclick = async () => {
        stopPreview();
        if (v === chosen) return dialog.close();
        note.textContent = 'Загружаем ' + v.name + '…';
        dialog.setAttribute('aria-busy', 'true');
        tiles.forEach(([btn, , listen]) => {
          btn.disabled = listen.disabled = true;
        });
        $('closeGarage').disabled = true;
        try {
          await swap(v.id);
          chosen = v;
          try {
            localStorage.setItem(preference, v.key);
          } catch {}
          reflect();
          note.textContent = suggestion;
          dialog.close();
        } catch (error) {
          console.error(error);
          note.textContent = 'Не удалось загрузить модель. Повторите выбор.';
        } finally {
          dialog.removeAttribute('aria-busy');
          tiles.forEach(([btn, , listen]) => {
            btn.disabled = listen.disabled = false;
          });
          $('closeGarage').disabled = false;
        }
      };
      tiles.push([b, v, sound]);
      tile.append(b, sound);
      $('fleet').append(tile);
    }
    reflect();
  }
  reflect();
  $('openGarage').onclick = () => {
    if (!tiles.length) loadTiles();
    dialog.showModal();
    $('fleet').querySelector('.selectCar[aria-pressed=true]').scrollIntoView({ block: 'nearest' });
  };
  dialog.addEventListener('close', stopPreview);
  dialog.oncancel = (e) => {
    if (dialog.hasAttribute('aria-busy')) e.preventDefault();
  };
  $('closeGarage').onclick = () => dialog.close();
  $('closeCredits').onclick = () => $('credits').close();
  $('openCredits').onclick = () => {
    $('creditsText').textContent =
      motorCredits + '\n' + garageCredits + '\n' + harborCredits + '\n' + simulationCredits;
    $('credits').showModal();
  };
  for (const modal of [dialog, $('credits')])
    modal.onclick = (e) => {
      if (e.target !== modal || modal.hasAttribute('aria-busy')) return;
      const rect = modal.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        modal.close();
    };
}
