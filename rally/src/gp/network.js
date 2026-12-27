import { $, svg, locationFor, selection } from './pickers.js';
import { labelCar, clock, lapLabel, circuits, surfaces, weatherNames, sameClass } from './spec.js';
import { recordedCar, boardKey, GP_VERSION } from './replay.js';

const enabled = import.meta.env.VITE_PLAYNE_RACE === '1' && location.protocol !== 'file:';
const [entryHeaders] = Object.values(
  import.meta.glob('../../../src/entrySource.ts', { import: 'entryHeaders', eager: true }),
);
async function request(path, data, headers, timeout = 10000) {
  const res = await fetch('/api/race/gp/' + path, {
    method: data ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
    headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'Не удалось получить результат');
  return result;
}
function login(config, extra = '') {
  return (
    '/api/auth/yandex/start?surface=race&viewport=' +
    (innerWidth <= 760 ? 'compact' : 'wide') +
    '&return=' +
    encodeURIComponent('/race/' + locationFor(config) + extra)
  );
}
const button = (node, content, action) => {
  const b = document.createElement('button');
  b.textContent = content;
  b.onclick = action;
  node.append(b);
  return b;
};
const caption = (node, content) => {
  const p = document.createElement('p');
  p.textContent = content;
  node.append(p);
  return p;
};
const champion = (id, isDuel = false) => request((isDuel ? 'duel/' : 'replay/') + encodeURIComponent(id));
function levelTitle(c) {
  return [
    circuits.find((t) => t.key === c.track).name,
    lapLabel(c.laps),
    c.mode === 'formula' ? weatherNames[surfaces.indexOf(c.weather)] : c.vehicle >= 11 ? 'Болиды' : 'GT',
    c.pro ? 'Без помощи' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
export function online(onchange) {
  if (!enabled)
    return { open: () => null, start: () => ({}), finish() {}, clear() {}, refresh() {}, suffix: () => '' };
  let current,
    ghost,
    ghostId,
    duel,
    ranking,
    issue,
    sequence = 0,
    latest;
  document.body.classList.add('online');
  $('brand').href = '/';
  $('leaders').hidden = false;
  const account = $('profile');
  account.hidden = false;
  function suffix() {
    return ghost ? '&' + (duel ? 'duel' : 'ghost') + '=' + ghostId : '';
  }
  function link(name) {
    account.href = name ? '/account/' : login(current, suffix());
    account.querySelector('span').textContent = name || 'Войти';
    account.title = name ? 'Кабинет Playne · ' + name : 'Войти в Playne через Яндекс ID';
    account.setAttribute('aria-label', account.title);
    account.classList.toggle('signed', !!name);
    account.dataset.initials = name?.slice(0, 2).toUpperCase() || '';
  }
  function clear() {
    ghost = ghostId = issue = null;
    duel = false;
    $('inviteError').hidden = true;
  }
  async function open(cfg) {
    current = cfg;
    link(null);
    const route = new URLSearchParams(location.search);
    duel = route.has('duel');
    ghostId = route.get(duel ? 'duel' : 'ghost');
    if (!ghostId) return;
    try {
      const run = await champion(ghostId, duel);
      ghost = recordedCar(run);
      return { ...run.setup, vehicle: sameClass(cfg.vehicle, run.vehicle) ? cfg.vehicle : run.vehicle };
    } catch {
      issue = 'Повтор больше недоступен';
    }
  }
  async function refresh(cfg) {
    current = cfg;
    if (issue) {
      $('picked').hidden = false;
      $('inviteError').hidden = false;
      $('inviteError').textContent = issue;
    }
    const id = ++sequence;
    ranking = null;
    try {
      const list = await request('leaders?key=' + encodeURIComponent(boardKey(cfg)), null, entryHeaders?.());
      if (id !== sequence) return;
      link(list.nickname);
      ranking = list;
      if (list.best && list.nickname) {
        $('record').textContent = clock(list.best / 1000);
        $('recordLabel').textContent = 'Рекорд Playne';
        $('record').classList.remove('empty');
      }
    } catch {
      if (id === sequence) ranking = { error: 'Рейтинг пока недоступен. Можно играть без сети.' };
    }
  }
  async function leaders() {
    const root = selection(levelTitle(current), 'Лидеры', 'gpBoard');
    caption(root, 'Загрузка…');
    if (!ranking) await refresh(current);
    if (!ranking || !$('selection').open) return;
    root.replaceChildren();
    if (ranking.error) return caption(root, ranking.error);
    if (!ranking.rows.length)
      return caption(root, 'Здесь пока нет заездов. Войдите в Playne и пройдите дистанцию первым.');
    const notice = caption(root, 'Выберите время, чтобы добавить призрака в заезд.');
    for (const row of ranking.rows) {
      const b = button(root, '', async () => {
        b.disabled = true;
        try {
          const next = recordedCar(await champion(row.id));
          clear();
          ghost = next;
          ghostId = row.id;
          $('selection').close();
          if (document.body.dataset.state === 'finished') $('home').click();
          else onchange();
        } catch {
          b.disabled = false;
          notice.textContent = 'Не удалось загрузить повтор.';
        }
      });
      b.innerHTML = '<i></i><div><b></b><small></small></div><time></time>' + svg('ghostIcon');
      b.children[0].textContent = row.rank;
      b.querySelector('b').textContent = row.name;
      b.querySelector('small').textContent = labelCar(row.vehicle);
      b.querySelector('time').textContent = clock(row.ms / 1000);
    }
  }
  $('leaders').onclick = $('afterLeaders').onclick = leaders;
  async function share() {
    const run = latest;
    if (!run) return;
    const content = selection(levelTitle(run.cfg), 'Вызов', 'gpInvite');
    caption(content, 'Готовим ссылку…');
    try {
      const data = await request(run.id + '/challenge', {});
      if (!content.isConnected || !$('selection').classList.contains('gpInvite')) return;
      content.replaceChildren();
      const image = document.createElement('img');
      image.alt = 'Карточка заезда';
      image.src = data.imageUrl;
      content.append(image);
      caption(
        content,
        'Друг выйдет на ту же трассу с вашим призраком.' +
          (data.expiresAt ? ' Гостевая ссылка действует сутки.' : ''),
      );
      const input = document.createElement('input');
      input.readOnly = true;
      input.value = data.url;
      input.setAttribute('aria-label', 'Ссылка на вызов');
      content.append(input);
      const copy = button(content, 'Скопировать ссылку', async () => {
        try {
          await navigator.clipboard.writeText(data.url);
          copy.textContent = 'Скопировано';
        } catch {
          input.select();
          copy.textContent = 'Скопируйте выделенную ссылку';
        }
      });
      copy.className = 'primary';
      if (navigator.share)
        button(content, 'Поделиться', () =>
          navigator.share({ title: 'Гонки Playne', url: data.url }).catch(() => {}),
        );
    } catch {
      content.replaceChildren();
      caption(content, 'Не удалось подготовить ссылку. Повторите попытку.');
    }
  }
  $('challenge').onclick = share;
  async function start(cfg) {
    latest = null;
    try {
      const data = await request(
        'start',
        { setup: cfg, version: GP_VERSION, ghost: ghost?.id },
        null,
        cfg.laps > 5 ? 26000 : 6500,
      );
      return { id: data.id, rivals: data.rivals.map(recordedCar) };
    } catch {
      return {};
    }
  }
  async function finish(id, r, recorder) {
    const status = $('saveStatus'),
      notice = { id, cfg: r.config };
    latest = notice;
    $('saved').hidden = false;
    $('challenge').hidden = true;
    if (r.me.dnf) {
      status.textContent = 'Заезд вне зачёта';
      return;
    }
    if (!id) {
      status.textContent = 'Результат сохранён на устройстве';
      return;
    }
    status.textContent = 'Проверяем заезд…';
    try {
      const body = await recorder.upload();
      if (!body) {
        if (notice === latest)
          status.textContent = 'Для рейтинга повтор слишком длинный. Время осталось на устройстве.';
        return;
      }
      const result = await request(id + '/finish', { ...body, version: GP_VERSION }, null, 80000);
      if (notice !== latest) return;
      status.textContent = '';
      $('challenge').hidden = false;
      if (result.signedIn) status.textContent = 'Сохранено в Playne';
      else {
        const a = document.createElement('a');
        a.href = login(r.config, '&gpclaim=' + id);
        a.textContent = 'Войти и сохранить';
        status.append(a);
      }
      ranking = null;
    } catch {
      if (notice !== latest) return;
      status.textContent = 'Время сохранено на устройстве. ';
      button(status, 'Повторить отправку', () => finish(id, r, recorder));
    }
  }
  return {
    get ghost() {
      return ghost;
    },
    start,
    open,
    clear,
    finish,
    refresh,
    suffix,
  };
}
