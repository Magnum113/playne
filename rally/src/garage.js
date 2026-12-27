import { city, courseName, preference } from './mode.js';
import { vehicles } from './vehicles.js';
import { A } from './world.js';
import garageCredits from './assets/garage-LICENSE.txt?raw';
import harborCredits from './assets/harbor-LICENSE.txt?raw';

const $ = (id) => document.getElementById(id);
const dialog = $('garage'),
  note = $('garageNote');
const choices = vehicles.slice(city ? 1 : 0);
const suggestion = city ? 'Выберите машину для заезда' : 'У всех машин раллийная настройка';
let chosen = choices[0];
try {
  const saved = localStorage.getItem(preference);
  chosen = choices.find((v) => v.key === saved) ?? chosen;
} catch {}
export const vehicle = () => chosen.id;

export function createGarage(swap) {
  $(city ? 'asphalt' : 'snow').setAttribute('aria-current', 'page');
  $('asphalt').href = location.pathname;
  if (!city) {
    document.querySelector('#menu h1').innerHTML = 'Северный<span>Перевал<i class="checks"></i></span>';
    $('distance').textContent = '2,4 км';
    $('format').textContent = 'Снег и лёд';
    $('courseName').textContent = courseName + ' · 2,4 км';
    $('loading').querySelector('h2').textContent = 'Снежное ралли';
    document.title = 'Снежное ралли — Северный перевал | Playne';
  }
  document.body.dataset.mode = city ? 'city' : 'snow';
  $('stage').setAttribute('aria-label', 'Гонка · ' + courseName);
  $('garageCourse').textContent = courseName;
  note.textContent = suggestion;
  const tiles = [];
  function reflect() {
    $('chosen').textContent = chosen.name;
    for (const [button, v] of tiles) button.setAttribute('aria-pressed', String(v === chosen));
  }
  function loadTiles() {
    for (const v of choices) {
      const b = document.createElement('button');
      const pic = document.createElement('img');
      pic.src = A('show-' + v.key + '.webp');
      pic.alt = '';
      b.append(pic);
      const title = document.createElement('strong');
      title.textContent = v.name;
      b.append(title);
      if (city) {
        const stat = document.createElement('small');
        stat.textContent = v.speed + ' км/ч';
        b.append(stat);
      }
      b.onclick = async () => {
        if (v === chosen) return dialog.close();
        note.textContent = 'Загружаем ' + v.name + '…';
        dialog.setAttribute('aria-busy', 'true');
        tiles.forEach(([btn]) => (btn.disabled = true));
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
          tiles.forEach(([btn]) => (btn.disabled = false));
          $('closeGarage').disabled = false;
        }
      };
      tiles.push([b, v]);
      $('fleet').append(b);
    }
    reflect();
  }
  reflect();
  $('openGarage').onclick = () => {
    if (!tiles.length) loadTiles();
    dialog.showModal();
    $('fleet').querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest' });
  };
  dialog.oncancel = (e) => {
    if (dialog.hasAttribute('aria-busy')) e.preventDefault();
  };
  $('closeGarage').onclick = () => dialog.close();
  $('closeCredits').onclick = () => $('credits').close();
  $('openCredits').onclick = () => {
    $('creditsText').textContent = garageCredits + '\n' + harborCredits;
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
