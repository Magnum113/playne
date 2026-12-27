import { defaultKit, validKit, weapons } from './armory.js';
import { HZ } from './race.js';

const $ = (id) => document.getElementById(id);
const storage = 'playne.race.battle.kit';
const actions = ['fire', 'heavy'];
const keyMap = { KeyJ: 0, KeyK: 1 };
let kit = defaultKit;
export function selectedKit() {
  return kit;
}
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const styleNames = ['Они', 'Мегалодон', 'Богомол'];
function say(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

// Поворот применяется только к выставочной модели. У физики и камеры
// в заезде один ориентир — направление кузова, без поправок от мыши.
export let previewYaw = 0;
function inspect(redraw) {
  const menu = $('menu'),
    button = $('inspect');
  const instant = matchMedia('(prefers-reduced-motion: reduce)');
  let start, drag, frame;
  const draw = () => {
    if (document.body.dataset.state === 'menu') redraw();
  };
  function step(angle) {
    cancelAnimationFrame(frame);
    const at = performance.now(),
      from = previewYaw;
    function next(now) {
      if (document.body.dataset.state !== 'menu') return;
      const t = instant.matches ? 1 : Math.max(0, Math.min(1, (now - at) / 370));
      previewYaw = from + angle * (1 - (1 - t) ** 3);
      draw();
      if (t < 1) frame = requestAnimationFrame(next);
    }
    frame = requestAnimationFrame(next);
  }
  // При выборе призрака под машиной появляется дополнительная строка.
  new ResizeObserver(draw).observe(menu.querySelector('.setup'));
  button.onclick = () => step(Math.PI / 2);
  button.onkeydown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) step(e.key === 'ArrowRight' ? Math.PI / 4 : -Math.PI / 4);
    }
  };
  menu.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button,a')) return;
    if (document.body.dataset.state !== 'menu') return;
    cancelAnimationFrame(frame);
    start = { x: e.clientX, from: previewYaw };
    drag = e.pointerId;
    menu.setPointerCapture(drag);
    menu.classList.add('rotating');
  });
  menu.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag) return;
    previewYaw = start.from + ((e.clientX - start.x) * Math.PI * 2) / Math.min(790, innerWidth * 0.92);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  });
  const stop = () => {
    drag = null;
    menu.classList.remove('rotating');
  };
  menu.addEventListener('lostpointercapture', stop);
  return () => {
    stop();
    cancelAnimationFrame(frame);
    previewYaw = 0;
  };
}

function armory(redraw) {
  try {
    const saved = JSON.parse(localStorage.getItem(storage));
    if (validKit(saved)) kit = saved;
  } catch {}
  const dialog = $('arsenal'),
    open = $('openArmory');
  let draft;
  const choose = (id) => {
    draft[id < 3 ? 0 : 1] = id;
    choices.forEach((c, n) => c.setAttribute('aria-pressed', String(draft.includes(n))));
  };
  const choices = weapons.map((item, id) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'weapon';
    card.innerHTML =
      '<i class="gunPhoto" data-gun="' +
      id +
      '"></i><b>' +
      item.name +
      '</b>' +
      '<span>' +
      item.text +
      '</span><small>' +
      icon(id < 3 ? 'rounds' : 'missile') +
      item.size +
      '</small>' +
      '<i class="selectedMark">' +
      icon('check') +
      '</i>';
    card.title = item.type + (id < 3 ? ' · Обвес «' + styleNames[id] + '»' : '');
    card.onclick = () => choose(id);
    $(id < 3 ? 'primaries' : 'specials').append(card);
    return card;
  });
  const apply = () => {
    $('kitStyle').textContent = 'Оружие · ' + styleNames[kit[0]];
    $('kitNames').textContent = kit.map((i) => weapons[i].name).join(' + ');
    open.querySelectorAll('.kitPair i').forEach((n, i) => (n.dataset.gun = kit[i]));
    actions.forEach((action, slot) => {
      const trigger = $(action);
      const gun = weapons[kit[slot]];
      trigger.querySelector('small').textContent = gun.name;
      trigger.title = gun.name + ' · ' + (slot ? 'K / правая кнопка мыши' : 'J / левая кнопка мыши');
      trigger.setAttribute('aria-label', 'Огонь · ' + gun.name);
    });
  };
  apply();
  open.onclick = () => {
    draft = kit.slice();
    choose(draft[0]);
    dialog.showModal();
    dialog.querySelector('.arsenalContent').scrollTop = 0;
  };
  $('equip').onclick = () => {
    kit = draft;
    try {
      localStorage.setItem(storage, JSON.stringify(kit));
    } catch {}
    apply();
    dialog.close();
    redraw();
  };
  $('leaveArmory').onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom)
      dialog.close();
  });
}

export function battleControls(active, redraw) {
  armory(redraw);
  const resetPreview = inspect(redraw);
  const triggers = actions.map($),
    held = [new Set(), new Set()],
    tap = [false, false];
  // Короткое касание между кадрами должно попасть ровно в один шаг симуляции.
  function press(slot, code) {
    if (!active()) return;
    held[slot].add(code);
    tap[slot] = true;
    triggers[slot].classList.add('firing');
  }
  function release(code) {
    held.forEach((set, slot) => {
      set.delete(code);
      if (!set.size) triggers[slot].classList.remove('firing');
    });
  }
  addEventListener('keydown', (e) => {
    if (!active() || e.ctrlKey || e.metaKey || e.altKey || !(e.code in keyMap)) return;
    e.preventDefault();
    if (!e.repeat) press(keyMap[e.code], e.code);
  });
  addEventListener('keyup', (e) => {
    if (e.code in keyMap) release(e.code);
  });
  triggers.forEach((button, slot) => {
    button.addEventListener('pointerdown', (e) => {
      if (!active()) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press(slot, e.pointerId);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, (e) => release(e.pointerId));
    button.onclick = (e) => {
      if (e.detail === 0 && active()) tap[slot] = true;
    };
    button.oncontextmenu = (e) => e.preventDefault();
  });
  // События мыши в отличие от PointerEvent приходят для каждой клавиши при зажатой соседней.
  const canvas = $('stage');
  canvas.addEventListener('contextmenu', (e) => {
    if (active()) e.preventDefault();
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 || e.button === 2) press(e.button === 2 ? 1 : 0, 'm' + e.button);
  });
  addEventListener('mouseup', (e) => release('m' + e.button));
  return {
    clear() {
      resetPreview();
      held.forEach((set, slot) => {
        set.clear();
        tap[slot] = false;
        triggers[slot].classList.remove('firing');
      });
    },
    read(input) {
      actions.forEach((action, k) => {
        input[action] = tap[k] || held[k].size > 0;
        tap[k] = false;
      });
    },
  };
}

export function updateBattle(race, countdown, touch) {
  const b = race.battle;
  if (!b) return;
  const u = b.units[0],
    frame = race.frame;
  const armor = $('armor');
  say($('armorValue'), u.hp);
  say($('kills'), u.kills);
  armor.classList.toggle('protected', u.shield > 0);
  armor.classList.toggle('low', u.hp < 35);
  armor.style.setProperty('--health', u.hp / 100);
  actions.forEach((action, k) => {
    const el = $(action);
    say(el.querySelector('b'), u.ammo[k]);
    el.classList.toggle('empty', !u.ammo[k]);
    const remaining = Math.max(0, u.ready[k] - frame);
    el.style.setProperty('--ready', u.ammo[k] ? 1 - remaining / weapons[u.kit[k]].interval : 0);
    el.classList.toggle('waiting', !!remaining);
  });
  $('reboot').hidden = !u.down;
  if (u.down)
    say(
      $('reboot').querySelector('b'),
      'Возврат через ' + (Math.ceil((10 * u.down) / HZ) / 10).toFixed(1).replace('.', ',') + ' с',
    );
  $('hurtFrame').style.opacity = Math.max(0, 1 - (frame - u.hitAt) / 28);
  const incoming = u.alert > frame;
  say($('battleAlert'), u.down || countdown || !incoming ? '' : 'Входящий снаряд!');
  let notice = '';
  if (!u.down) {
    if (countdown) notice = touch ? 'Направьте машину и жмите на оружие' : 'J  ·  Основное     K  ·  Тяжёлое';
    else if (frame < b.noticeUntil) notice = b.notice;
    else if (u.shield) notice = 'Защита · ' + Math.ceil(u.shield / HZ) + ' с';
    else if (!u.ammo[0] && !u.ammo[1]) notice = 'Патроны в жёлтых ящиках';
    else if (frame < 4 * HZ) notice = 'Жёлтый — патроны   ·   Зелёный — ремонт';
  }
  say($('battleStatus'), notice);
}

export function battleStats(race) {
  if (!race.battle) return;
  const u = race.battle.units[0];
  $('battleStats').hidden = false;
  say($('killsTotal'), u.kills);
  say($('lossTotal'), u.lost);
  say($('boxesTotal'), u.boxes);
}
