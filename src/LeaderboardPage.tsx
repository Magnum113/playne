import {
  geoPoints,
  validGeoMode,
  geoCanMove,
  geoIsTimed,
  geoIsLandmarks,
  geoModeFor,
  type GeoMode,
} from "./geo";
import { geoDailyDate, geoDailyLabel, geoDailyTime, validGeoDailyDate } from "./geoDaily";
import { maloktoTime } from "./malokto";
import StreakLeaderboardPage from "./StreakLeaderboard";
import { ACCOUNT_GOALS, reachGoal } from "./analytics";
import { useEffect, useRef, useState } from "react";
import {
  api,
  gameNames,
  resultText,
  type GameId,
  type GameMode,
} from "./account";
import { GameHeader } from "./SiteHeader";
import FooterLinks from "./FooterLinks";
import { shadeModeName, type ShadeMode } from "./colorfle";
import { OverallStandings, OverallRules } from "./OverallLeaderboard";
import { OVERALL_GAMES, OVERALL_MAX_POINTS, overallNumber } from "./overall";
import { BRAIN_GAME_IDS, brainGames, type BrainGameId } from "./brainContent";
type LeaderboardGame = GameId | "overall" | "brain";
const boardNames = {
  overall: "Общий",
  ...gameNames,
  brain: "Разминка для ума",
};
const isBrain = (game: string) => BRAIN_GAME_IDS.includes(game as BrainGameId);

function modeForGame(game: LeaderboardGame, value: unknown): GameMode {
  if (game === "perception" || game === "malokto") return "daily";
  if (game === "geo" && validGeoMode(value)) return value;
  if (game === "colorfle" && value === "timed") return "timed";
  if (game === "line" && value === "practice") return "practice";
  return "classic";
}

export default function LeaderboardPage() {
  const streak =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("game") === "streak";
  return streak ? <StreakLeaderboardPage /> : <ScoreLeaderboardPage />;
}
function ScoreLeaderboardPage() {
  const query =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search);
  const initial = query?.get("game");
  const initialGame: LeaderboardGame =
    initial && Object.hasOwn(boardNames, initial)
      ? (initial as LeaderboardGame)
      : "overall";
  const [game, setGame] = useState<LeaderboardGame>(initialGame);
  const [mode, setMode] = useState<GameMode>(
    modeForGame(initialGame, query?.get("mode")),
  );
  const geoMode: GeoMode = validGeoMode(mode) ? mode : "classic";
  const daily = ["geo", "perception", "malokto"].includes(game) && mode === "daily";
  const dayParam = query?.get("day");
  const today = geoDailyDate();
  const day = daily && validGeoDailyDate(dayParam) && dayParam <= today ? dayParam : today;
  const [period, setPeriod] = useState<"all" | "week">(
      !daily && !(["overall", "brain"] as string[]).includes(initialGame) &&
        query?.get("period") !== "all"
        ? "week"
        : "all",
    ),
    [page, setPage] = useState(1),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0);
  // Selection changes render before useEffect sets loading. Never interpret
  // the previous board's rows using another game's response format.
  const aggregate = game === "overall" || game === "brain";
  const brainSelected = game === "brain" || isBrain(game);
  const currentBoard =
    data?.game === game &&
    data?.page === page &&
    (aggregate || (data?.mode === mode && data?.period === period &&
      (!daily || data?.day === day)));
  const waiting = loading || (!error && !currentBoard);
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pageFocusPending = useRef(false);
  const jumpToMine = useRef(false);
  useEffect(() => {
    if (waiting || !pageFocusPending.current) return;
    pageFocusPending.current = false;
    const own = jumpToMine.current ? document.getElementById("my-rank-row") : null;
    jumpToMine.current = false;
    if (own) { own.focus({ preventScroll: true }); own.scrollIntoView({ block: "center", behavior: "instant" }); }
    else { headingRef.current?.focus({ preventScroll: true }); panelRef.current?.scrollIntoView({ block: "start", behavior: "instant" }); }
  }, [waiting]);
  function changePage(next: number) {
    pageFocusPending.current = true;
    setPage(next);
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void api(
      aggregate
        ? `/leaderboard?game=${game}&page=${page}`
        : `/leaderboard?game=${game}&period=${period}&page=${page}&mode=${mode}${daily ? "&day=" + day : ""}`,
    )
      .then((d) => {
        if (active) {
          setData(d);
          reachGoal(ACCOUNT_GOALS.leaderboardOpen, {
            game,
            period,
            ...(game === "geo" || game === "colorfle" || game === "line"
              ? { mode }
              : {}),
          });
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [game, period, page, mode, retry, daily, day]);
  function change(next: LeaderboardGame) {
    pageFocusPending.current = false;
    const nextPeriod = next === "overall" || next === "brain" || next === "perception" || next === "malokto" ? "all" : period;
    const nextMode = modeForGame(next, mode);
    setPeriod(nextPeriod);
    setGame(next);
    setMode(nextMode);
    setPage(1);
    window.history.replaceState(
      null,
      "",
      "/leaderboard/?game=" +
        next +
        (next !== "overall" && next !== "brain" ? `&mode=${nextMode}` : "") +
        `&period=${nextPeriod}`,
    );
  }
  function chooseMode(next: GameMode) {
    pageFocusPending.current = false;
    const nextPeriod = next === "daily" ? "all" : period;
    setPeriod(nextPeriod);
    setMode(next);
    setPage(1);
    window.history.replaceState(
      null,
      "",
      `/leaderboard/?game=${game}&mode=${next}&period=${nextPeriod}`,
    );
  }
  const entry = (e: any, key: string) => (
    <tr tabIndex={e.isMe ? -1 : undefined} id={e.isMe ? "my-rank-row" : undefined} className={e.isMe ? "my-entry" : ""} key={key}>
      <td className="rank-position">{e.place}</td>
      <td>
        <strong>
          {e.nickname}
          {e.isMe && <span className="you-label">Ты</span>}
        </strong>
        {game !== "circle" && !aggregate && (
          <small className="rank-rounds">
            {e.rounds.map((s: number, i: number) => (
              <span key={i}>{geoPoints(s)}</span>
            ))}
          </small>
        )}
      </td>
      <td className="rank-score">
        {aggregate
          ? overallNumber(e.score)
          : resultText(game as GameId, e.score)}
        {daily && typeof e.elapsedMs === "number" && (
          <small className="rank-route-time">За {game === "malokto" ? maloktoTime(e.elapsedMs) : geoDailyTime(e.elapsedMs)}</small>
        )}
      </td>
    </tr>
  );
  return (
    <div className="app community-app">
      <a className="skip-link" href="#leaderboard-main">
        Перейти к рейтингу
      </a>
      <GameHeader back={false} />
      <main id="leaderboard-main" className="community-main">
        <p className="eyebrow">ИГРОКИ PLAYNE</p>
        <h1>
          Рейтинг<span className="brand-dot">.</span>
        </h1>
        <p className="community-intro">
          Общий зачёт и рекорды по играм. Найди своё место.
        </p>
        <a className="today-streak" href="/leaderboard/?game=streak">
          Ударные серии ↗
        </a>
        <div className="rank-games" role="group" aria-label="Выбор игры">
          {Object.entries(boardNames)
            .filter(([id]) => !isBrain(id))
            .map(([id, name]) => (
              <button
                key={id}
                className={id === "brain" ? "rank-game-brain" : undefined}
                aria-pressed={id === "brain" ? brainSelected : game === id}
                onClick={() => change(id as LeaderboardGame)}
              >
                {name}
              </button>
            ))}
          <a className="rank-race" href="/race/#leaders">Порт Аврора ↗</a>
          <a className="rank-race" href="/race/?mode=snow#leaders">Снежное ралли ↗</a>
        </div>
        {brainSelected && (
          <div
            className="rank-brain-games"
            role="group"
            aria-label="Игра разминки"
          >
            <button
              aria-pressed={game === "brain"}
              onClick={() => change("brain")}
            >
              Все четыре игры
            </button>
            {brainGames.map((option) => (
              <button
                key={option.id}
                aria-pressed={game === option.id}
                onClick={() => change(option.id)}
              >
                {option.name}
              </button>
            ))}
          </div>
        )}
        {["perception", "malokto"].includes(game) && <label className="perception-rank-date">День <input type="date" value={day} max={today} onChange={e => { if (validGeoDailyDate(e.target.value) && e.target.value <= today) window.location.assign(`/leaderboard/?game=${game}&mode=daily&day=${e.target.value}`); }} /></label>}
        {game === "colorfle" && (
          <div
            className="rank-period geo-rank-modes"
            role="group"
            aria-label="Режим Оттенка"
          >
            {(["classic", "timed"] as ShadeMode[]).map((option) => (
              <button
                key={option}
                aria-pressed={mode === option}
                onClick={() => chooseMode(option)}
              >
                {shadeModeName(option)}
              </button>
            ))}
          </div>
        )}
        {game === "line" && (
          <div
            className="rank-period geo-rank-modes"
            role="group"
            aria-label="Режим Одной линией"
          >
            {(["classic", "practice"] as const).map((option) => (
              <button
                key={option}
                aria-pressed={mode === option}
                onClick={() => chooseMode(option)}
              >
                {option === "classic" ? "Задача дня" : "Практика"}
              </button>
            ))}
          </div>
        )}
        {game === "geo" && (
          <div className="geo-ranking-filters">
            <div
              className="rank-period geo-rank-modes"
              role="group"
              aria-label="Места"
            >
              {([false, true] as const).map((landmarks) => (
                <button
                  key={String(landmarks)}
                  aria-pressed={!daily && geoIsLandmarks(geoMode) === landmarks}
                  onClick={() =>
                    chooseMode(
                      geoModeFor(
                        geoCanMove(geoMode),
                        geoIsTimed(geoMode),
                        landmarks,
                      ),
                    )
                  }
                >
                  {landmarks ? "Достопримечательности" : "Весь мир"}
                </button>
              ))}
              <button aria-pressed={daily} onClick={() => chooseMode("daily")}>
                Маршрут дня
              </button>
            </div>
            {!geoIsLandmarks(geoMode) && (
              <div
                className="rank-period geo-rank-modes"
                role="group"
                aria-label="Перемещение"
              >
                {([false, true] as const).map((moving) => (
                  <button
                    key={String(moving)}
                    aria-pressed={geoCanMove(geoMode) === moving}
                    onClick={() =>
                      chooseMode(geoModeFor(moving, geoIsTimed(geoMode)))
                    }
                  >
                    {moving ? "С перемещением" : "Без перемещения"}
                  </button>
                ))}
              </div>
            )}
            {!daily && <div
              className="rank-period geo-rank-modes"
              role="group"
              aria-label="Время"
            >
              {([false, true] as const).map((timed) => (
                <button
                  key={String(timed)}
                  aria-pressed={geoIsTimed(geoMode) === timed}
                  onClick={() =>
                    chooseMode(
                      geoModeFor(
                        geoCanMove(geoMode),
                        timed,
                        geoIsLandmarks(geoMode),
                      ),
                    )
                  }
                >
                  {timed ? "На время" : "Без таймера"}
                </button>
              ))}
            </div>}
          </div>
        )}
        {!waiting && !error && data?.mine && (
          <div className="rank-own-summary" role="status">
            <span>Ты: <strong>№{data.mine.place}</strong> · {aggregate ? overallNumber(data.mine.score) : resultText(game as GameId, data.mine.score)}</span>
            <button className="text-button" onClick={() => {
              const targetPage = Math.floor(((data.mine.position ?? data.mine.place) - 1) / 25) + 1;
              if (page !== targetPage) { jumpToMine.current = true; changePage(targetPage); return; }
              document.getElementById("my-rank-row")?.scrollIntoView({ block: "center", behavior: "smooth" });
            }}>К моему месту ↓</button>
          </div>
        )}
        <div className="rank-toolbar">
          {aggregate ? (
            <span className="overall-period-label">
              За всё время · до{" "}
              {overallNumber(game === "brain" ? 1000 : OVERALL_MAX_POINTS)}{" "}
              баллов
            </span>
          ) : daily ? (
            <span className="overall-period-label">{game === "geo" ? "Маршрут дня" : gameNames[game as GameId]} · {geoDailyLabel(day)}</span>
          ) : (
            <div
              className="rank-period"
              role="group"
              aria-label="Период рейтинга"
            >
              <button
                aria-pressed={period === "week"}
                onClick={() => {
                  pageFocusPending.current = false;
                  setPeriod("week");
                  setPage(1);
                }}
              >
                Неделя
              </button>
              <button
                aria-pressed={period === "all"}
                onClick={() => {
                  pageFocusPending.current = false;
                  setPeriod("all");
                  setPage(1);
                }}
              >
                Всё время
              </button>
            </div>
          )}
          <span>
            {game === "overall"
              ? `${OVERALL_GAMES.length} категорий · один общий счёт`
              : game === "brain"
                ? "Четыре игры · только задачи дня"
                : isBrain(game)
                  ? "Одна попытка дня · до 500 очков"
                  : daily ? "Одна попытка · до 500 очков" : "Один лучший результат на игрока"}
          </span>
        </div>
        <section
          ref={panelRef}
          className={`community-panel ranking-panel${aggregate ? " overall-ranking-panel" : ""}`}
          aria-busy={waiting}
        >
          <h2 ref={headingRef} className="sr-only" tabIndex={-1}>
            {boardNames[game]} — рейтинг
          </h2>
          {waiting ? (
            <p role="status">Загружаем рейтинг…</p>
          ) : error ? (
            <div>
              <p role="status">{error}</p>
              <button
                className="text-button"
                onClick={() => setRetry((r) => r + 1)}
              >
                Попробовать ещё раз
              </button>
            </div>
          ) : data?.entries.length ? (
            <>
              {aggregate ? (
                <OverallStandings
                  entries={data.entries}
                  scope={game === "brain" ? "brain" : "overall"}
                />
              ) : (
                <table className="rank-table">
                  <thead>
                    <tr>
                      <th scope="col">Место</th>
                      <th scope="col">Игрок</th>
                      <th scope="col">Результат</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.entries.map((e: any, i: number) =>
                      entry(e, String(i)),
                    )}
                  </tbody>
                </table>
              )}
              {data.mine && !data.entries.some((e: any) => e.isMe) && (
                <div className="my-rank">
                  <span>
                    Твоё место: <strong>{data.mine.place}</strong>
                  </span>
                  <strong>
                    {aggregate
                      ? overallNumber(data.mine.score)
                      : resultText(game as GameId, data.mine.score)}
                  </strong>
                </div>
              )}
              <div className="rank-pagination">
                <button
                  disabled={page === 1}
                  onClick={() => changePage(page - 1)}
                >
                  ← Назад
                </button>
                <span>
                  Страница {page} · Игроков {data.total}
                </span>
                <button
                  disabled={page * 25 >= data.total}
                  onClick={() => changePage(page + 1)}
                >
                  Дальше →
                </button>
              </div>
            </>
          ) : (
            <div className="rank-empty">
              <h2>Первое место пока свободно.</h2>
              <p>
                {game === "overall"
                  ? "Сыграй в любую игру и сохрани результат — появишься здесь."
                  : period === "week"
                    ? "На этой неделе ещё никто не сохранил результат."
                    : "В этой игре ещё нет опубликованных результатов."}
              </p>
              <a
                className="primary"
                href={
                  game === "overall"
                    ? "/#games"
                    : game === "brain"
                      ? "/brain/"
                      : isBrain(game)
                        ? `/brain/${game}/`
                        : `/${game === "line" ? "one-line" : game === "flow" ? "swarm" : game}/${(game === "geo" || game === "colorfle" || game === "line") && mode !== "classic" ? `?mode=${mode}` : ""}`
                }
              >
                {game === "overall"
                  ? "Выбрать игру →"
                  : game === "brain"
                    ? "Начать разминку →"
                    : `Играть в «${gameNames[game]}» ↗`}
              </a>
            </div>
          )}
        </section>
        {game === "overall" ? (
          <div className="ranking-rules">
            <OverallRules />
            <a className="primary overall-play" href="/#games">
              Подними свой рекорд →
            </a>
          </div>
        ) : game === "brain" ? (
          <div className="ranking-rules">
            <p>
              Каждая игра даёт до 250 баллов: её лучший дневной результат из 500
              делим на 2. Складываем четыре результата и округляем сумму вниз —
              до 1000. Весь раздел входит в общий рейтинг как одна категория
              того же веса, что и остальные игры.
            </p>
            <p>
              Практика остаётся в личной истории. В задачах дня у всех один
              набор на московскую дату и одна зачётная попытка.
            </p>
            <a className="primary overall-play" href="/brain/">
              Выбрать разминку →
            </a>
          </div>
        ) : (
          <div className="ranking-rules">
            <p>
              В таблице — только завершённые и проверенные сервером партии.{" "}
              {daily && currentBoard && (data?.speedScoring || game === "perception" || game === "malokto")
                ? "При равных очках выше тот, кто ответил быстрее."
                : "При равных результатах место одинаковое."}
            </p>
            <p>
              {game === "malokto" ? "Пять общих вопросов. Места определяют очки, при равенстве — суммарное время ответов." : game === "perception" ? "У всех игроков пять одинаковых заданий и одна попытка в день. Очки зависят от точности; при равенстве учитывается время заданий. Новый день начинается в 00:00 по Москве." : daily ? "У всех игроков пять одинаковых мест и одна попытка на этот маршрут."
                : game === "flow" ? "В таблице — лучшие результаты испытаний дня. У сегодняшней конструкции есть отдельный рейтинг на странице игры." : isBrain(game)
                ? "В рейтинге — только задачи дня: одна попытка за московскую дату, одинаковые пять раундов для всех. Практика не публикуется."
                : game === "line"
                  ? mode === "practice"
                    ? "Практика имеет отдельный рейтинг и не входит в общий зачёт."
                    : "В режиме «Задача дня» учитывается первая попытка за каждую московскую дату. Поля дня одинаковы для всех."
                  : "Случайные задания могут различаться по сложности."}{" "}
              {!daily && "Неделя начинается в понедельник по московскому времени. Старые рекорды из браузера в рейтинг не переносятся."}
            </p>
            {daily && currentBoard && data?.speedScoring && (
              <p>Близость к месту определяет очки за раунд. Быстрый ответ сохраняет до 10% этих очков. Время считается от загрузки каждой панорамы до отправки ответа.</p>
            )}
          </div>
        )}
      </main>
      <footer className="community-footer">
        <FooterLinks />
      </footer>
    </div>
  );
}
