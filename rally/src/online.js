import { recorder } from './recording.js';
import { timeText } from './race.js';
import {
  SNOW_CONTACT,
  CITY_CONTACT,
  SNOW_BATTLE,
  CITY_BATTLE,
  editions,
  MAX_TICKS,
  rivalTrack,
  ghostTrack,
  validSetup,
} from './replay.js';
import { city, modePath, battle, circuit } from './mode.js';
import { vehicles } from './vehicles.js';
import { getModel } from './models.js';
import { setAccountRecord } from './hud.js';
import { challenges } from './challenge.js';

const $ = (id) => document.getElementById(id);
const enabled = import.meta.env.VITE_PLAYNE_RACE === '1' && location.protocol !== 'file:';
// В автономной папке нет модулей сайта. При сборке Playne Vite берёт
// заголовки из того же файла, что и остальные игры.
const [entryHeaders] = Object.values(
  import.meta.glob('../../src/entrySource.ts', {
    import: 'entryHeaders',
    eager: true,
  }),
);
const [raceHome] = Object.values(
  import.meta.glob('../../src/raceHome.ts', { import: 'raceHome', eager: true }),
);
const home = enabled ? raceHome?.(city) : null;
export const homeTrackHash = () => home?.trackHash() ?? '';
const clock = (ms) => timeText(ms / 1000);
const version = circuit?.version ?? (battle ? (city ? CITY_BATTLE : SNOW_BATTLE) : city ? CITY_CONTACT : SNOW_CONTACT);
const ranking = 'leaderboard?version=' + version;
const login = (query = '') =>
  '/api/auth/yandex/start?surface=race&viewport=' +
  (innerWidth <= 760 ? 'compact' : 'wide') +
  '&return=' +
  encodeURIComponent('/race/' + modePath(query));
const board = $('board');
const route = new URL(location.href);
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function node(tag, value) {
  const item = document.createElement(tag);
  item.textContent = value;
  return item;
}

async function request(path, data, visitHeaders) {
  const res = await fetch('/api/race/' + path, {
    ...(path === ranking ? { headers: { ...entryHeaders?.(), ...visitHeaders } } : {}),
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    ...(data
      ? {
          method: 'POST',
          keepalive: path.endsWith('/finish') && data.recording.length < 64000,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version, ...data }),
        }
      : {}),
  });
  const result = await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error), { status: res.status });
  if (
    result.version !== undefined &&
    result.version !== version &&
    !(
      (path.endsWith('/ghost') || path.endsWith('/challenge') || path.startsWith('challenges/')) &&
      editions(version).includes(result.version)
    )
  )
    throw Object.assign(new Error('Трасса обновилась. Перезагрузите игру.'), { status: 409 });
  return result;
}

function unpack(encoded) {
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(encoded)
    : Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}
async function getGhost(id, challenge = false) {
  const path = challenge ? 'challenges/' + id : id + '/ghost';
  const { frames, ms, nickname, vehicle = 0, version: format } = await request(path);
  if (!editions(version).includes(format) || !validSetup(format, vehicle)) throw Error('Соперник с другой трассы');
  const model = vehicle ? await getModel(vehicle) : null;
  return { id, challenge, nickname, ms, model, at: ghostTrack(unpack(frames), ms, format) };
}

export function createOnline(menu) {
  if (!enabled) return { start: () => ({}), green() {}, finish() {}, ready() {}, record() {} };
  const share = challenges(request);
  const challenge = $('challenge');
  const profile = $('profile'),
    account = $('boardAccount'),
    notice = $('boardNotice');
  const list = $('leaderList'),
    mine = $('myRank'),
    pages = $('pages');
  let selected = null,
    signedIn = false,
    page = 1,
    historyMode = false,
    change = 0,
    lastRun,
    guestResult;
  document.body.classList.add('online');
  $('brand').href = '/';
  $('brand').setAttribute('aria-label', 'Playne · Все игры');
  $('leaders').hidden = $('saved').hidden = profile.hidden = false;
  board.querySelector('.tabs').hidden = false;
  function accountLinks() {
    const query = guestResult
      ? '?claim=' + guestResult
      : selected
        ? (selected.challenge ? '?challenge=' : '?ghost=') + selected.id
        : '';
    profile.href = signedIn ? '/account/' : login(query);
    account.href = !signedIn && historyMode && !guestResult ? login('?view=history') : profile.href;
  }
  function accountView(nickname, best) {
    signedIn = !!nickname;
    accountLinks();
    profile.title = nickname ? 'Кабинет Playne · ' + nickname : 'Войти в Playne через Яндекс ID';
    profile.setAttribute('aria-label', profile.title);
    profile.querySelector('span').textContent = nickname || 'Войти';
    profile.classList.toggle('signed', !!nickname);
    profile.dataset.initials =
      nickname
        ?.trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => Array.from(w)[0])
        .join('')
        .toUpperCase() || '';
    account.textContent = nickname
      ? nickname + ' · Playne ↗'
      : guestResult
        ? 'Войти и сохранить заезд'
        : 'Войти через Яндекс ID';
    if (best !== undefined) setAccountRecord(nickname, best?.ms);
  }
  accountView(null);
  const initial = request(ranking, undefined, home?.headers)
    .then((data) => {
      accountView(data.nickname, data.best);
      return data;
    })
    .catch(() => null);

  function choose(ghost) {
    if (!ghost?.challenge && new URL(location.href).searchParams.has('challenge'))
      history.replaceState(null, '', location.pathname + modePath());
    selected = ghost;
    $('start').querySelector('span').textContent = ghost?.challenge
      ? 'Принять вызов'
      : battle
        ? 'Начать бой'
        : 'Начать гонку';
    $('removeOpponent').setAttribute('aria-label', 'Убрать призрака');
    $('inviteError').hidden = true;
    accountLinks();
    $('picked').hidden = $('noGhost').hidden = !ghost;
    document.querySelector('.facts').hidden = !!ghost;
    $('opponent').textContent = ghost?.nickname || '';
    $('targetTime').textContent = ghost ? clock(ghost.ms) : '';
    if (board.open) board.close();
    if (document.body.dataset.state === 'finished') menu();
  }
  $('removeOpponent').onclick = $('noGhost').onclick = () => choose(null);

  function problem(message, retry) {
    const button = node('button', 'Повторить');
    button.onclick = retry;
    notice.replaceChildren(node('span', message), button);
  }
  async function pick(entry, button) {
    const turn = ++change;
    const label = button.textContent;
    button.textContent = 'Загрузка…';
    button.disabled = true;
    try {
      const ghost = await getGhost(entry.id);
      if (turn !== change || !board.open) return;
      choose(ghost);
    } catch (error) {
      if (turn !== change) return;
      problem(
        error.status === 404 ? 'Рекорд обновился. Выберите новый заезд.' : 'Не удалось загрузить повтор.',
        () => load(),
      );
      $('entries').scrollTop = 0;
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  function row(entry, ordinal) {
    const el = document.createElement('li');
    el.className = 'driver' + (entry.mine ? ' own' : '');
    const name = node('span', historyMode ? shortDate.format(new Date(entry.date)) : entry.nickname);
    name.title = name.textContent;
    const details = node('div', '');
    const vehicle = vehicles[entry.vehicle ?? 0];
    const car =
      (entry.version && entry.version !== version ? 'Архив · ' : '') + (vehicle?.id ? vehicle.name : 'Ралли');
    const detailLine =
      (historyMode ? entry.place + ' место · ' : entry.mine ? 'Вы · ' : '') +
      car +
      ' · ' +
      entry.peak +
      ' км/ч';
    details.title = detailLine;
    details.append(name, node('small', detailLine));
    const button = node('button', entry.id === selected?.id ? 'Выбран' : 'Выбрать');
    button.setAttribute('aria-label', 'Выбрать призрака · ' + name.textContent + ' · ' + clock(entry.ms));
    button.onclick = () => pick(entry, button);
    el.append(node('b', historyMode ? ordinal : entry.rank), details, node('time', clock(entry.ms)), button);
    if (entry.mine) {
      const invite = node('button', '');
      invite.className = 'invite';
      invite.title = 'Бросить вызов другу';
      invite.setAttribute('aria-label', invite.title + ' · ' + clock(entry.ms));
      invite.setAttribute('aria-haspopup', 'dialog');
      invite.append(challenge.querySelector('svg').cloneNode(true), node('span', 'Вызов'));
      invite.onclick = () => share(entry);
      el.append(invite);
    }
    return el;
  }

  async function load(nextPage = page, personal = historyMode) {
    const turn = ++change;
    page = nextPage;
    historyMode = personal;
    accountLinks();
    $('publicBoard').setAttribute('aria-pressed', String(!personal));
    $('myBoard').setAttribute('aria-pressed', String(personal));
    list.replaceChildren();
    mine.replaceChildren();
    pages.hidden = true;
    notice.textContent = 'Загрузка…';
    $('boardHint').textContent = personal
      ? 'Чтобы бросить вызов другу, нажмите на значок отправки рядом с нужным заездом.'
      : 'Выберите соперника. Его призрак повторит лучший заезд, не мешая вам на трассе.';
    if (personal && !signedIn) {
      notice.replaceChildren(
        node('b', 'Войдите в Playne'),
        node(
          'span',
          guestResult
            ? 'Сохраните последний заезд, чтобы проехать против своего призрака.'
            : 'Здесь будут ваши результаты и повторы. История доступна только вам.',
        ),
      );
      return;
    }
    try {
      const data = await request(ranking + '&page=' + page + (personal ? '&mine=1' : ''));
      if (turn !== change || !board.open) return;
      accountView(data.nickname, data.best);
      if (data.items.length === 0 && page > 1) return load(1);
      const n = Math.ceil(data.total / data.pageSize);
      if (n > 1) {
        pages.hidden = false;
        $('pageNumber').textContent = page + ' / ' + n;
        $('prev').disabled = page <= 1;
        $('next').disabled = page >= n;
      }
      notice.textContent = '';
      data.items.forEach((entry, index) =>
        list.append(row(entry, data.total - (page - 1) * data.pageSize - index)),
      );
      if (!data.items.length) {
        const title = personal ? 'Ваших заездов пока нет' : 'Первое место свободно';
        const explanation = data.nickname
          ? 'Завершите гонку, и ваше время появится здесь.'
          : 'Войдите в Playne и пройдите трассу, чтобы записать первый результат.';
        notice.replaceChildren(node('b', title), node('span', explanation));
      }
      if (!personal && data.best && !data.items.some((e) => e.mine)) {
        mine.append(node('small', 'Ваш рекорд'), row(data.best));
      }
      $('entries').scrollTop = 0;
    } catch (error) {
      if (turn !== change) return;
      if (error.status === 401 && personal) {
        accountView(null, null);
        return load(1, true);
      }
      problem(error.status === 409 ? error.message : 'Таблица не загрузилась. Проверьте подключение.', () =>
        load(),
      );
    }
  }
  function open(personal = false) {
    if (!['menu', 'finished'].includes(document.body.dataset.state)) return;
    if (!board.open) board.showModal();
    load(1, personal);
  }
  $('leaders').onclick = $('afterLeaders').onclick = () => open();
  $('prev').onclick = () => load(page - 1);
  $('next').onclick = () => load(page + 1);
  $('publicBoard').onclick = () => load(1, false);
  $('myBoard').onclick = () => load(1, true);
  $('closeBoard').onclick = () => board.close();
  board.addEventListener('close', () => {
    change++;
  });
  board.addEventListener('click', (e) => {
    if (e.target !== board) return;
    const { left, right, top, bottom } = board.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) board.close();
  });

  const ghostId = route.searchParams.get('ghost');
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const token = route.searchParams.get('challenge');
  // Загружаем запись параллельно с трассой. Кнопки запуска и клавиши газа
  // становятся доступны только после выбора соперника.
  const prepare =
    token === null
      ? null
      : (async () => {
          try {
            if (!uuid.test(token)) throw Object.assign(new Error(), { status: 404 });
            choose(await getGhost(token, true));
          } catch (error) {
            document.querySelector('.facts').hidden = true;
            $('picked').hidden = $('inviteError').hidden = false;
            $('removeOpponent').setAttribute('aria-label', 'Закрыть сообщение');
            $('inviteError').textContent =
              error.status === 404
                ? 'Вызов недоступен или истёк'
                : 'Не удалось загрузить вызов. Обновите страницу.';
          }
        })();
  const restored =
    token === null && route.searchParams.has('auth') && uuid.test(ghostId)
      ? getGhost(ghostId).catch(() => null)
      : null;

  function visitTab() {
    if (!['#history', '#leaders'].includes(location.hash)) return false;
    const personal = location.hash === '#history';
    history.replaceState(history.state, '', location.pathname + modePath());
    open(personal);
    return true;
  }
  async function ready() {
    home?.ready(initial);
    const data = await initial;
    const claim = route.searchParams.get('claim');
    const auth = route.searchParams.get('auth');
    if (auth === 'success' && data?.nickname) {
      void fetch('/api/me', { headers: { 'X-Playne-Login': 'return' }, credentials: 'same-origin' }).catch(
        () => {},
      );
    }
    const incomplete = auth && (auth !== 'success' || !data?.nickname);
    if (incomplete && claim) {
      guestResult = claim;
      accountView(null);
    }
    window.addEventListener('hashchange', visitTab);
    if (visitTab() || !auth) return;
    history.replaceState(
      history.state,
      '',
      route.pathname + modePath(selected?.challenge ? '?challenge=' + selected.id : ''),
    );
    if (route.searchParams.get('view') === 'history' || (auth === 'success' && claim && data?.nickname)) {
      open(true);
    } else if (claim && incomplete) {
      open();
    } else if (restored) {
      const ghost = await restored;
      if (lastRun || change || board.open) return;
      if (ghost) choose(ghost);
      else open();
    }
  }

  async function start(vehicle, manual, kit) {
    challenge.hidden = true;
    challenge.onclick = null;
    const run = {
      log: recorder(manual, kit),
      attempt: null,
      home: selected?.challenge ? null : home?.attempt(),
    };
    lastRun = run;
    const ghost = selected;
    try {
      // Первый запрос устанавливает гостевую cookie, используем её же на старте.
      await initial;
      const selection = !ghost ? {} : ghost.challenge ? { invite: ghost.id } : { ghost: ghost.id };
      const attempt = await request('start', { vehicle, grid: true, ...selection, homeVisit: run.home?.id });
      if (!Array.isArray(attempt.rivals) || attempt.rivals.length > 3) throw Error('Некорректный старт');
      const rivals = attempt.rivals.map(({ vehicle, ms, nickname, line }) => {
        if (!validSetup(version, vehicle)) throw Error('Машина недоступна');
        return { vehicle, ms, nickname, at: rivalTrack(unpack(line), ms, version) };
      });
      run.attempt = { id: attempt.id, home: attempt.home };
      return { rivals, ghost };
    } catch (error) {
      run.attempt = { error };
      return { ghost };
    }
  }
  function green() {
    lastRun.home?.start(lastRun.attempt);
  }
  function record(input, recover) {
    lastRun.log.add(input, recover);
  }

  async function finish(race) {
    const run = lastRun;
    // The player can finish even if the replay exceeds the leaderboard's time limit.
    run.home?.finish(run.attempt);
    const status = $('saveStatus');
    status.textContent = 'Проверяем заезд…';
    if (run.log.ticks > MAX_TICKS) {
      status.textContent = 'В рейтинг попадают заезды до 5 минут.';
      return;
    }
    const attempt = await run.attempt;
    if (!attempt.id) {
      if (run !== lastRun) return;
      status.textContent =
        attempt.error?.status === 409 ? attempt.error.message : 'Нет связи на старте. Заезд вне зачёта.';
      return;
    }
    try {
      const result = await request(attempt.id + '/finish', { recording: run.log.value() });
      if (run !== lastRun) return;
      challenge.hidden = false;
      challenge.onclick = () => share(result);
      if (result.saved) {
        guestResult = null;
        accountView(result.best.nickname, result.best);
        status.textContent = 'Сохранено · ' + result.best.rank + ' место в Playne';
      } else {
        guestResult = result.id;
        accountView(null);
        const save = node('a', 'Войти и сохранить заезд');
        save.href = login('?claim=' + guestResult);
        status.replaceChildren(save);
      }
    } catch (error) {
      if (run !== lastRun) return;
      if (error.status === 404) {
        status.textContent = 'Сессия изменилась. Этот заезд вне зачёта.';
        return;
      }
      if (error.status === 422 || error.status === 409 || error.status === 410) {
        status.textContent = error.message;
        return;
      }
      const retry = node('button', 'Повторить сохранение');
      retry.onclick = () => finish(race);
      status.replaceChildren(node('span', 'Заезд не сохранён. '), retry);
    }
  }
  return { start, green, record, finish, ready, prepare };
}
