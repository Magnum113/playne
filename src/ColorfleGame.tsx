import GameSearchAbout from "./GameSearchAbout";
import { useGameViewport } from "./useGameViewport";
import GameResultLayout from "./GameResultLayout";
import { SaveResult } from "./GameResult";
import { ResultRecommendationCard } from "./NextGame";
import { RulesDialog } from "./RulesDialog";
import { useGuestTrial } from "./account";
import { GameIntro, GameStartAction } from "./GameIntro";
import { ModeChoice, RoundDots } from "./ui";
import { useRankedRun } from "./account";
import {
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import FooterLinks from "./FooterLinks";
import { loginContext, loginHref, startLogin } from "./loginAnalytics";
import { SHADE_GOALS, reachGoal } from "./analytics";
import { leaveGridHome } from "./gridHome";
import { shadeTransitionGoals } from "./gameAnalytics";
import { GameHeader } from "./SiteHeader";
import {
  hsvToHex,
  loadShadeSession,
  newShadeSession,
  ROUND_COUNT,
  saveShadeSession,
  shadePhase,
  shadeReducer,
  shadeTotal,
  shadeModeName,
  alternateShadeMode,
  validShadeMode,
  SHADE_TIME_LIMIT_MS,
  type ShadeMode,
  type HSV,
  type ShadeAction,
} from "./colorfle";
import ShadeGrid, { ShadeGridPreview, type GridPlay } from "./ShadeGrid";
import { ShadeFeedback } from "./ShadeFeedback";
import { controlKind, useShadeFunnel, type ShadeControl, type ShadeInput } from "./shadeFunnel";
import "./colorfle.css";

const colorText = (color: HSV) => hsvToHex(color).toUpperCase();
export function Swatch({
  label,
  color,
  hint,
  showHex = true,
  empty = false,
  waiting = false,
}: {
  label: string;
  color: HSV;
  hint?: string;
  showHex?: boolean;
  empty?: boolean;
  waiting?: boolean;
}) {
  return (
    <div className="shade-swatch-card">
      <span className="shade-label">{label}</span>
      <div
        className={`shade-swatch${empty || waiting ? " shade-swatch-empty" : ""}${waiting ? " is-waiting" : ""}`}
        style={{ backgroundColor: empty || waiting ? "var(--hover)" : hsvToHex(color) }}
        role="img"
        aria-label={
          empty || waiting
            ? "Цвет не выбран"
            : showHex
              ? `${label}: ${colorText(color)}`
              : label
        }
      >
        {waiting ? "Выбери цвет" : empty ? "Нет ответа" : null}
      </div>
      <div className="shade-value">
        {empty || waiting ? "—" : showHex ? colorText(color) : "Подбери на глаз"}
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}
export function Palette({
  value,
  onChange,
  headingLevel = 2,
}: {
  value: HSV;
  onChange: (c: HSV, control: ShadeControl, input: ShadeInput) => void;
  headingLevel?: 2 | 3 | 4;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const hueId = useId();
  const square = useRef<HTMLDivElement>(null);
  const hueInput = useRef<ShadeInput>("other");
  const tappedHue = useRef(false);
  const setPosition = (clientX: number, clientY: number, input: ShadeInput) => {
    const box = square.current?.getBoundingClientRect();
    if (!box) return;
    onChange({
      h: value.h,
      s: Math.round(
        Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * 100,
      ),
      v: Math.round(
        (1 - Math.max(0, Math.min(1, (clientY - box.top) / box.height))) * 100,
      ),
    }, "field", input);
  };
  const pointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || (event.type === "pointerdown" && event.button !== 0)) return;
    if (event.type === "pointerdown")
      event.currentTarget.setPointerCapture(event.pointerId);
    if (
      event.type === "pointerdown" ||
      event.currentTarget.hasPointerCapture(event.pointerId)
    )
      setPosition(event.clientX, event.clientY, controlKind(event.pointerType));
  };
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.shiftKey ? 10 : 1;
    const next = { ...value };
    if (event.key === "ArrowLeft") next.s = Math.max(0, next.s - delta);
    else if (event.key === "ArrowRight") next.s = Math.min(100, next.s + delta);
    else if (event.key === "ArrowUp") next.v = Math.min(100, next.v + delta);
    else if (event.key === "ArrowDown") next.v = Math.max(0, next.v - delta);
    else return;
    event.preventDefault();
    onChange(next, "field", "keyboard");
  };
  return (
    <div className="shade-picker">
      <Heading className="sr-only">Подбери оттенок</Heading>
      <label className="shade-step" htmlFor={hueId}><span>1</span>Выбери тон</label>
      <input id={hueId} className="shade-hue" type="range" min="0" max="359" value={value.h}
        aria-label="Цветовой тон" aria-valuetext={value.h + "°"}
        onKeyDown={(event) => {
          hueInput.current = "keyboard";
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onChange(value, "hue", "keyboard");
          }
        }}
        onPointerDown={(event) => {
          hueInput.current = controlKind(event.pointerType);
          tappedHue.current = event.isPrimary && event.button === 0;
        }}
        onPointerCancel={() => { tappedHue.current = false; }}
        onPointerUp={event => {
          // A tap on the initial thumb is a valid choice too. A native range
          // does not fire change when its numeric value stays the same.
          if (tappedHue.current && event.isPrimary) onChange(value, "hue", hueInput.current);
          tappedHue.current = false;
        }}
        onChange={(event) => {
          tappedHue.current = false;
          onChange({ ...value, h: Number(event.target.value) }, "hue", hueInput.current);
        }}
      />
      <div className="shade-step"><span>2</span>Уточни оттенок</div>
      <div
        ref={square}
        className="shade-square"
        style={{ backgroundColor: `hsl(${value.h} 100% 50%)` }}
        onPointerDown={pointer}
        onPointerMove={pointer}
        onKeyDown={keyboard}
        role="slider"
        tabIndex={0}
        aria-label="Насыщенность и яркость, стрелки для настройки"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value.s}
        aria-valuetext={`Насыщенность ${value.s} процентов, яркость ${value.v} процентов`}
      >
        <div className="shade-square-white" />
        <div className="shade-square-black" />
        <span
          className="shade-cursor"
          style={{
            left: `${value.s}%`,
            top: `${100 - value.v}%`,
            backgroundColor: hsvToHex(value),
          }}
        />
      </div>
      <p className="shade-picker-tip"><span>Ярче ↑</span><span>Насыщеннее →</span></p>
    </div>
  );
}
function Rules({ grid }: { grid: boolean }) {
  if (grid) return (
    <div className="shade-rules-copy">
      <p>Одна клетка чуть светлее или темнее остальных. Нажми на неё за 10 секунд.</p>
      <p>За пять раундов поле вырастет с 2×2 до 6×6, а разница между оттенками станет меньше.</p>
      <p>Верный ответ даёт 70 очков и до 30 за скорость. За промах или пропущенный раунд — 0. Максимум за игру — 500.</p>
      <p>С клавиатуры выбирай клетку стрелками, подтверждай пробелом или Enter.</p>
    </div>
  );
  return (
    <div className="shade-rules-copy">
      <p>
        На экране показан цвет. Твоя задача — подобрать такой же оттенок на
        палитре.
      </p>
      <ol>
        <li>Выбери цветовой тон на радужной полосе.</li>
        <li>На поле двигай точку вверх для яркости и вправо для насыщенности. С клавиатуры работают стрелки. Shift увеличивает шаг.</li>
        <li>
          Нажми «Проверить». Увидишь оба цвета рядом и получишь от 0 до 100
          очков. 100 — точное совпадение, 95–99 — почти одинаковые цвета.
        </li>
      </ol>
      <p>
        Всего пять раундов. Максимум — 500 очков. Можно играть без таймера или с
        лимитом 30 секунд на цвет. Когда время истечёт, засчитывается последний
        выбранный оттенок. Если ничего не выбрано — 0 очков. У каждого режима
        свой рекорд и рейтинг.
      </p>
    </div>
  );
}
function savedGrid(key: string) {
  try {
    const id = sessionStorage.getItem(key);
    if (id && /^[0-9a-f-]{36}$/.test(id)) return id;
  } catch { /* Storage is optional. */ }
}

export default function ColorfleGame() {
  const playRegion = useRef<HTMLDivElement>(null);
  const access = useGuestTrial("colorfle");
  const ranked = useRankedRun("colorfle");
  const [state, update] = useReducer(shadeReducer, undefined, () => {
    const initial = loadShadeSession();
    const mode =
      typeof window === "undefined"
        ? null
        : new URLSearchParams(window.location.search).get("mode");
    return validShadeMode(mode)
      ? shadeReducer(initial, { type: "mode", mode })
      : initial;
  });
  const current = useRef(state);
  const rules = useRef<HTMLDialogElement>(null);
  const result = useRef<HTMLElement>(null);
  const [remaining, setRemaining] = useState(SHADE_TIME_LIMIT_MS / 1000);
  const [gridPlay, setGridPlay] = useState<GridPlay>();
  const invite = typeof window !== "undefined" && new URLSearchParams(location.search).has("challenge");
  const [showFinal, setShowFinal] = useState(false);
  const lastChoiceSent = useRef(0);
  const lastDraftSent = useRef<HSV | null>(null);
  const pendingChoice = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryGeneration = useRef(0);
  const [timerError, setTimerError] = useState("");
  const [timerRetry, setTimerRetry] = useState(0);
  useEffect(() => {
    if (
      access.resume &&
      !invite && validShadeMode(access.trial?.mode)
    )
      dispatch({ type: "mode", mode: access.trial.mode });
  }, [access.resume, access.trial?.mode]);
  const mode = state.mode ?? "classic";
  const timed = mode === "timed";
  const grid = mode === "grid";
  const resumeKey = "playne:shade-grid:" + access.user?.id;
  const unfinishedGrid = access.user && grid && !invite && !gridPlay ? savedGrid(resumeKey) : undefined;
  const sessionPhase = shadePhase(state);
  const round = state.round;
  // The fifth answer completes the saved game while its colors are still on screen.
  const phase =
    sessionPhase === "finished" && round === ROUND_COUNT - 1 && !showFinal
      ? "reveal"
      : sessionPhase;
  const answer = state.answers[round];
  const total = shadeTotal(state);
  const funnel = useShadeFunnel(state, phase, !!access.user, ranked.state.status, !!timerError);
  function syncChoice() {
    const latest = current.current;
    if (
      latest.mode !== "timed" ||
      shadePhase(latest) !== "picking" ||
      !latest.touched ||
      !latest.deadline ||
      latest.draft === lastDraftSent.current ||
      Date.now() >= latest.deadline
    )
      return;
    lastChoiceSent.current = Date.now();
    lastDraftSent.current = latest.draft;
    ranked.shadeChoice(latest.round, latest.draft);
  }
  useEffect(
    () => () => {
      if (pendingChoice.current) clearTimeout(pendingChoice.current);
    },
    [],
  );
  function dispatch(action: ShadeAction) {
    const before = current.current,
      after = shadeReducer(before, action);
    if (before === after) return;
    current.current = after;
    update(action);
    if (
      action.type === "submit" &&
      after.answers.length > before.answers.length
    ) {
      if (pendingChoice.current) clearTimeout(pendingChoice.current);
      pendingChoice.current = null;
      lastChoiceSent.current = 0;
      // The server intentionally rejects pins at/after the deadline. Flush a
      // pending choice only on manual submission, never on a timer tick.
      if (before.mode === "timed" && !action.expired && before.touched &&
        before.draft !== lastDraftSent.current && before.deadline && Date.now() < before.deadline)
        ranked.shadeChoice(before.round, before.draft);
      lastDraftSent.current = null;
      void ranked
        .shadeAnswer(before.round, {
          choice: before.touched ? before.draft : null,
          expired: action.expired,
        })
        .then((answer) => {
          if (answer && before.rankedId)
            dispatch({
              type: "verified",
              index: before.round,
              answer,
              id: before.rankedId,
            });
        });
    }
    shadeTransitionGoals(before, after, action).forEach(({ goal, params }) => {
      const context = goal === SHADE_GOALS.roundComplete
        ? { ...funnel.complete(), no_choice: !!after.answers.at(-1)?.noChoice }
        : funnel.context();
      reachGoal(goal, { ...params, ...context });
    });
  }
  async function beginOnline(replay = false, nextMode = mode) {
    if (ranked.state.status === "loading") return;
    const generation = entryGeneration.current;
    // Returning to this tab resumes the server clock. A shared board is
    // resolved by the invitation itself and must never reuse an ordinary game.
    const online = unfinishedGrid && nextMode === "grid" && !replay
      ? await ranked.resume(unfinishedGrid, () => {
          try { sessionStorage.removeItem(resumeKey); } catch { /* optional */ }
        })
      : await ranked.begin(nextMode);
    if (!online || generation !== entryGeneration.current) return;
    if (online.mode !== "grid" || replay || invite) leaveGridHome();
    setShowFinal(false);
    if (online.mode === "grid") {
      if (access.user && !invite) {
        try {
          if (online.completed) sessionStorage.removeItem(resumeKey);
          else sessionStorage.setItem(resumeKey, online.id);
        } catch { /* optional */ }
      }
      if (!grid) dispatch({ type: "mode", mode: "grid" });
      setGridPlay({ id: online.id, answers: online.answers ?? [], replay, best: current.current.stats.best });
      return;
    }
    if (online.answers?.length || online.mode !== nextMode) {
      const session = newShadeSession(
        current.current,
        Math.random,
        online.mode === "timed" ? "timed" : "classic",
      );
      dispatch({
        type: "restore",
        session: {
          ...session,
          targets: online.challenge.targets,
          rankedId: online.id,
          started: true,
          answers: (online.answers ?? []).map((a) => ({
            choice: a.choice ?? { h: 180, s: 50, v: 75 },
            score: a.score,
            timedOut: !!a.timedOut,
            noChoice: a.choice === null,
          })),
          round: online.answers?.length ?? 0,
        },
      });
      return;
    }
    if (replay)
      dispatch({
        type: "new",
        session: newShadeSession(current.current, Math.random, nextMode),
      });
    if (online)
      dispatch({
        type: "ranked",
        targets: online.challenge.targets,
        id: online.id,
      });
    if (!replay) dispatch({ type: "start" });
  }
  useEffect(() => {
    const reopen = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      entryGeneration.current += 1;
      if (pendingChoice.current) clearTimeout(pendingChoice.current);
      pendingChoice.current = null;
      lastDraftSent.current = null;
      lastChoiceSent.current = 0;
      setGridPlay(undefined);
      dispatch({ type: "reopen" });
    };
    window.addEventListener("pageshow", reopen);
    return () => window.removeEventListener("pageshow", reopen);
  }, []);
  useEffect(() => {
    if (state.started)
      void ranked.resumeColor(state.rankedId, state.targets, state.answers);
  }, [state.started, state.rankedId, state.targets]);
  useEffect(() => {
    const results = ranked.shadeResults();
    if (!state.rankedId || !results) return;
    for (const [index, checked] of Object.entries(results)) {
      const local = state.answers[Number(index)],
        answer = checked.answer;
      if (
        local &&
        (local.score !== answer.score ||
          local.timedOut !== answer.timedOut ||
          !!local.noChoice !== (answer.choice === null) ||
          (answer.choice &&
            colorText(local.choice) !== colorText(answer.choice)))
      )
        dispatch({
          type: "verified",
          index: Number(index),
          answer,
          id: state.rankedId,
        });
    }
  }, [ranked.state, state.rankedId]);
  useEffect(() => {
    if (!timed || phase !== "picking") { setTimerError(""); return; }
    let active = true;
    setTimerError("");
    setRemaining(SHADE_TIME_LIMIT_MS / 1000);
    void ranked
      .shadeReady(round)
      .then((deadline) => {
        if (active) dispatch({ type: "deadline", deadline });
      })
      .catch((e) => {
        if (active) setTimerError(e.message);
      });
    return () => {
      active = false;
    };
  }, [timed, phase, round, timerRetry, state.rankedId]);
  useEffect(() => {
    if (!timed || phase !== "picking" || !state.deadline) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((state.deadline! - Date.now()) / 1000),
      );
      setRemaining(left);
      if (!left) dispatch({ type: "submit", expired: true });
    };
    tick();
    const interval = setInterval(tick, 100);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [timed, phase, state.deadline, round]);
  useEffect(() => saveShadeSession(state), [state]);
  useEffect(() => {
    if (phase === "reveal" || phase === "finished")
      result.current?.focus({ preventScroll: true });
    else if (phase === "picking" && document.activeElement === document.body && round > 0 &&
      window.matchMedia("(pointer: fine)").matches)
      playRegion.current?.querySelector<HTMLInputElement>(".shade-hue")?.focus({ preventScroll: true });
  }, [phase, round]);
  useGameViewport(
    playRegion,
    phase === "welcome" ? null : phase === "finished" ? phase : round,
  );

  const otherMode = alternateShadeMode(mode);
  const modePath = `/colorfle/?mode=${otherMode}`;
  const modeRunId = state.rankedId ?? ranked.state.id;
  const canOfferMode =
    !!access.user ||
    (modeRunId && ["complete", "saved", "save-error"].includes(ranked.state.status));

  return (
    <div className="app color-app">
      <a className="skip-link" href="#color-main">
        Перейти к игре
      </a>
      <GameHeader />
      <main
        id="color-main"
        className={`color-main${gridPlay ? " shade-grid-main" : phase === "welcome" ? " game-start-main" : ""}`}
      >
        {gridPlay ? (
          <h1 className="sr-only">Оттенок · Найди лишний</h1>
        ) : phase === "welcome" ? (
          <GameIntro
            title="Оттенок"
            eyebrow="ПОПАДИ В ЦВЕТ"
            description={grid ? "Заметь разницу между оттенками." : "Подбери цвет как можно точнее."}
            record={{
              game: "colorfle", mode,
              value: state.stats.best,
              max: 500,
              modeLabel: shadeModeName(mode),
            }}
            onRules={() => {
              rules.current?.showModal();
              reachGoal(SHADE_GOALS.rulesOpen, { mode });
            }}
          />
        ) : (
          <div className="color-heading">
            <div>
              <p className="eyebrow">ПОПАДИ В ЦВЕТ</p>
              <h1>
                Оттенок<span className="brand-dot">.</span>
              </h1>
              <p>Подбери цвет как можно точнее.</p>
            </div>
            <button
              className="help-button color-help"
              onClick={() => {
                rules.current?.showModal();
                reachGoal(SHADE_GOALS.rulesOpen);
              }}
            >
              Как играть{" "}
              <span className="question" aria-hidden="true">
                ?
              </span>
            </button>
          </div>
        )}
        {gridPlay ? (
          <ShadeGrid key={gridPlay.id} play={gridPlay} ranked={ranked} signed={!!access.user}
            onReplay={() => void beginOnline(true, "grid")}
            onFinish={score => {
              if (access.user && !invite) {
                try { sessionStorage.removeItem(resumeKey); } catch { /* optional */ }
              }
              if (invite) return;
              const saved = current.current;
              const stats = { played: saved.stats.played + 1, best: Math.max(score, saved.stats.best) };
              dispatch({ type: "restore", session: { ...saved, stats, modeStats: { ...saved.modeStats, grid: stats } } });
            }}
          />
        ) : phase === "welcome" ? (
          <section className="shade-welcome game-welcome">
            <div className="shade-welcome-copy game-welcome-copy">
              <p className="eyebrow">ПЯТЬ РАУНДОВ · 500 ОЧКОВ</p>
              <h2>{grid ? "Какой оттенок лишний?" : "Сможешь попасть в цвет?"}</h2>
              <p>{grid
                ? "За 10 секунд найди клетку другого оттенка. С каждым раундом разница всё меньше."
                : "Смотри на образец и выбирай такой же оттенок на палитре. Чем ближе твой цвет, тем больше очков."}</p>
              {!invite && (
                <ModeChoice
                  value={mode}
                  onChange={(mode) => dispatch({ type: "mode", mode })}
                  disabled={
                    ranked.state.status === "loading" ||
                    access.resume
                  }
                  options={[
                    {
                      value: "classic",
                      label: shadeModeName("classic"),
                      description: "В своём темпе",
                    },
                    {
                      value: "timed",
                      label: shadeModeName("timed"),
                      description: "30 секунд на цвет",
                    },
                    {
                      value: "grid",
                      label: shadeModeName("grid"),
                      description: "10 секунд на поле",
                    },
                  ]}
                />
              )}
              <GameStartAction
                game="colorfle"
                loginMode={mode}
                continuing={!!unfinishedGrid}
                onStart={() => void beginOnline()}
                loading={ranked.state.status === "loading"}
                error={
                  ranked.state.status === "error"
                    ? ranked.state.message
                    : undefined
                }
                caption={grid ? "За точность — 70 очков, за скорость — ещё до 30." : "150 оттенков в случайном порядке."}
              />
            </div>
            <div
              className="shade-welcome-art game-welcome-art"
              aria-hidden="true"
            >
              {grid ? <ShadeGridPreview /> : <><span /><span /><span /></>}
            </div>
          </section>
        ) : (
          <div className="shade-game-region" ref={playRegion}>
            <div className="shade-status">
              <div>
                <span className="eyebrow">
                  {phase === "finished"
                    ? "ИГРА ЗАВЕРШЕНА"
                    : `РАУНД ${round + 1} ИЗ ${ROUND_COUNT}`}
                </span>
                <RoundDots
                  current={round}
                  completed={state.answers.length}
                  total={ROUND_COUNT}
                  className="shade-dots"
                />
              </div>
              <div className="shade-status-right">
                {timed && phase !== "finished" && (
                  <span
                    className={`shade-timer${remaining <= 5 ? " urgent" : ""}`}
                    role="timer"
                    aria-hidden={phase === "reveal"}
                    aria-label={
                      state.deadline ? "Осталось времени" : "Запускаем таймер"
                    }
                  >
                    {state.deadline
                      ? `0:${String(remaining).padStart(2, "0")}`
                      : "—:—"}
                  </span>
                )}
                <div className="shade-score">
                  Очки <strong>{total}</strong>{" "}
                  <span>/ {ROUND_COUNT * 100}</span>
                </div>
              </div>
            </div>
            <p className="shade-active-mode">
              {shadeModeName(mode)}
              {timed ? " · 30 секунд на цвет" : ""}
            </p>
            {timerError && (
              <div className="shade-timer-error" role="status">
                <p>{timerError}</p>
                <button
                  className="text-button"
                  onClick={() => setTimerRetry((n) => n + 1)}
                >
                  Повторить запуск таймера
                </button>
              </div>
            )}
            <GameResultLayout
              game="colorfle"
              mode={mode}
              enabled={phase === "finished"}
              refreshKey={
                ranked.state.status === "saved" ? ranked.state.id : ""
              }
            >
              {phase === "finished" ? (
                <div className="shade-play-area is-finished">
                  <section
                    className="shade-result"
                    ref={result}
                    tabIndex={-1}
                    aria-live="polite"
                  >
                    <p className="eyebrow">ТВОЙ РЕЗУЛЬТАТ</p>
                    <h2>{total} из {ROUND_COUNT * 100}</h2>
                    <div className="shade-round-scores" aria-label="Очки по раундам">
                      {state.answers.map((item, i) => (
                        <span key={i} aria-label={`Раунд ${i + 1}, ${item.score} из 100`}>
                          <i style={{ backgroundColor: hsvToHex(state.targets[i]) }} />
                          {item.score}
                        </span>
                      ))}
                    </div>
                    <div className="shade-final-stats">
                      <span>Рекорд <strong>{state.stats.best} / {ROUND_COUNT * 100}</strong></span>
                      <span>Партий <strong>{state.stats.played}</strong></span>
                    </div>
                    {access.user && (
                      <button
                        className="primary"
                        onClick={() => {
                          void beginOnline(true);
                        }}
                      >
                        Играть ещё →
                      </button>
                    )}
                    <SaveResult run={ranked} game="colorfle">
                      {canOfferMode && (
                        <ResultRecommendationCard
                          offer={{ from: "colorfle", fromMode: mode }}
                          runId={modeRunId}
                          href={
                            access.user
                              ? modePath
                              : loginHref(modePath, loginContext("mode_card","colorfle"))
                          }
                          variant="shade-mode"
                          label={access.user ? "Другой режим" : "После входа"}
                          title={otherMode === "timed" ? "На время · 30 с" : "Без таймера"}
                          onFollow={(event) => {
                            if (!access.user) {
                              startLogin("mode_card","colorfle",false,otherMode);
                            } else if (!ranked.comparisonToken) {
                              event.preventDefault();
                              void beginOnline(true, otherMode);
                            }
                          }}
                          art={
                            <svg
                              viewBox="0 0 36 36"
                              width="32"
                              height="32"
                              fill="none"
                              stroke="var(--purple)"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                            >
                              <circle cx="18" cy="20" r="11" />
                              <path d="M15 5h6m-3 0v4m7.5 2.5 2-2" />
                              <path className="shade-mode-clock-hand" d="M18 20v-7" />
                              <circle cx="18" cy="20" r="1.6" fill="var(--purple)" stroke="none" />
                            </svg>
                          }
                        />
                      )}
                    </SaveResult>
                  </section>
                </div>
              ) : (
                <>
                  <div className="shade-play-area">
                    <section className="shade-board" aria-label="Сравнение цветов">
                      <Swatch label="Образец" color={state.targets[round]} showHex={phase === "reveal"} />
                      <Swatch
                        label={phase === "reveal" ? "Твой ответ" : "Твой выбор"}
                        color={phase === "reveal" ? answer.choice : state.draft}
                        waiting={phase === "picking" && !state.touched}
                        empty={phase === "reveal" && !!answer.noChoice}
                      />
                    </section>
                    <div className="shade-round-stage">
                      <div inert={phase === "reveal" || (timed && !state.deadline)}>
                      <Palette
                        value={state.draft}
                        onChange={(color, control, input) => {
                          if (
                            timed &&
                            (!state.deadline || Date.now() >= state.deadline)
                          )
                            return;
                          funnel.select(control, input);
                          dispatch({ type: "pick", color });
                          if (timed) {
                            const now = Date.now();
                            const left = state.deadline! - now;
                            const interval = left <= 800 ? 100 : 500;
                            // Coalesce pointermove events even in the final 140 ms.
                            const delay = Math.min(interval, Math.max(left - 140, 80)) - (now - lastChoiceSent.current);
                            if (pendingChoice.current) clearTimeout(pendingChoice.current);
                            pendingChoice.current = null;
                            if (delay <= 0) syncChoice();
                            else pendingChoice.current = setTimeout(() => {
                              pendingChoice.current = null;
                              syncChoice();
                            }, delay);
                          }
                        }}
                      />
                      </div>
                      {phase === "reveal" && (
                        <section className="shade-result shade-round-result" ref={result} tabIndex={-1} aria-live="polite">
                          <ShadeFeedback target={state.targets[round]} answer={answer} />
                        </section>
                      )}
                    </div>
                  </div>
                  <div className="shade-actions">
                    <button
                      key={phase}
                      className="primary"
                      disabled={
                        phase === "picking" &&
                        (!state.touched || (timed && !state.deadline))
                      }
                      onClick={() => {
                        if (phase === "picking") dispatch({ type: "submit" });
                        else {
                          funnel.advance();
                          if (round === ROUND_COUNT - 1) setShowFinal(true);
                          else dispatch({ type: "next" });
                        }
                      }}
                    >
                      {phase === "picking"
                        ? "Проверить"
                        : round === ROUND_COUNT - 1
                          ? "Итоги игры"
                          : "Следующий цвет"}
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </>
              )}
            </GameResultLayout>
          </div>
        )}
        {!gridPlay && phase === "welcome" && <GameSearchAbout game="colorfle" />}
      </main>
      <footer className="color-footer">
        <span>Проверь своё чувство цвета.</span>
        <a href="/">Все игры Playne ↗</a>
        <FooterLinks />
      </footer>
      <RulesDialog
        dialogRef={rules}
        className="color-rules-dialog"
        title="Как играть в «Оттенок»"
        titleId="color-rules-title"
      >
        <Rules grid={grid} />
      </RulesDialog>
    </div>
  );
}
