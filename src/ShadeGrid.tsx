import { useEffect, useRef, useState } from "react";
import type { RankedRun } from "./account";
import { reachGoalOnce, SHADE_GOALS, GRID_HOME_GOALS } from "./analytics";
import { gridHomeVisit, leaveGridHome } from "./gridHome";
import { GRID_TIME_MS, ROUND_COUNT } from "./colorfle";
import { SaveResult } from "./GameResult";
import GameResultLayout from "./GameResultLayout";
import { RoundDots } from "./ui";
import { useGameViewport } from "./useGameViewport";
import { ShadeCells } from "./ShadeCells";

export type GridAnswer = {
  cell: number | null;
  correct: number;
  score: number;
  color: string;
  timedOut: boolean;
  elapsedMs: number;
};
export type GridPlay = {
  id: string;
  answers: GridAnswer[];
  replay: boolean;
  best: number;
};

type Board = { cells: string[]; deadline: number };
type Selection = { cell: number } | { expired: true };

export function ShadeGridPreview() {
  return (
    <div className="shade-grid-preview" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export default function ShadeGrid({
  play,
  ranked,
  signed,
  onFinish,
  onReplay,
}: {
  play: GridPlay;
  ranked: RankedRun;
  signed: boolean;
  onFinish: (score: number) => void;
  onReplay: () => void;
}) {
  const region = useRef<HTMLDivElement>(null);
  const boardEl = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLElement>(null);
  const [answers, setAnswers] = useState(play.answers);
  const [index, setIndex] = useState(play.answers.length);
  const [board, setBoard] = useState<Board>();
  const [remaining, setRemaining] = useState(GRID_TIME_MS);
  const [selection, setSelection] = useState<Selection>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [focusBoard, setFocusBoard] = useState(false);
  const busy = useRef(false);
  const result = answers[index];
  const final = index === ROUND_COUNT;
  const side = index + 2;
  const score = answers.reduce((sum, a) => sum + a.score, 0);
  const hits = answers.filter((a) => a.score > 0).length;
  const key = play.id + ":" + index;
  const context = {
    mode: "grid",
    version: "grid_v1",
    signed_in: signed,
    viewport: window.innerWidth <= 760 ? "compact" : "wide",
  };
  const details = { ...context, round_number: index + 1, side };
  const api = useRef(ranked);
  const fromHome = useRef(false);
  api.current = ranked;
  useGameViewport(region, final ? "final" : index);

  useEffect(() => {
    if (!play.answers.length) {
      if (play.replay) reachGoalOnce(SHADE_GOALS.gameRestart, play.id, context);
      reachGoalOnce(SHADE_GOALS.gameStart, play.id, {
        ...context,
        source: play.replay ? "restart" : "initial",
        round_count: ROUND_COUNT,
      });
    }
  }, [play.id]);

  function reportHomeFinish(total: number, found: number) {
    if (fromHome.current)
      reachGoalOnce(GRID_HOME_GOALS.complete, play.id, {
        ...context, source: "home_card", score: total, hits: found,
      });
  }

  useEffect(() => {
    if (final) {
      if (api.current.comparisonToken) {
        api.current.showComparison();
        return;
      }
      summary.current?.focus({ preventScroll: true });
      reportHomeFinish(score, hits);
      reachGoalOnce(SHADE_GOALS.resultView, play.id, { ...context, score, hits });
      return;
    }
    let active = true;
    setError(false);
    const opening = !play.replay && !api.current.comparisonToken && index === play.answers.length;
    const visit = opening && index === 0 ? gridHomeVisit() : undefined;
    void api.current
      .gridReady(index, opening ? visit ?? "resume" : undefined)
      .then((next) => {
        if (!active) return;
        if (next.answers) {
          setAnswers(next.answers);
          setIndex(next.answers.length);
          return;
        }
        if (next.cells.length !== side * side || !Number.isFinite(next.deadline)) throw Error();
        if (opening) {
          fromHome.current = !!next.homeStage;
          if (visit && next.homeStage === "start")
            reachGoalOnce(GRID_HOME_GOALS.start, play.id, { ...context, source: "home_card" });
          leaveGridHome();
        }
        setRemaining(Math.max(0, next.deadline - Date.now()));
        setBoard(next);
        reachGoalOnce(SHADE_GOALS.roundStart, key, details);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        reachGoalOnce(SHADE_GOALS.problem, key + ":ready", { ...details, stage: "ready" });
      });
    return () => {
      active = false;
    };
  }, [index, retry]);

  useEffect(() => {
    if (board && focusBoard) boardEl.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [board]);

  function pick(value: Selection, method: string) {
    if (!board || result || busy.current || error) return;
    busy.current = true;
    setError(false);
    if ("cell" in value && Date.now() >= board.deadline) value = { expired: true };
    if ("cell" in value) {
      setFocusBoard(method === "keyboard");
      reachGoalOnce(SHADE_GOALS.control, key, { ...details, control: "cell", input: method });
    }
    setSelection(value);
  }

  useEffect(() => {
    if (!board || result || selection) return;
    const tick = () => {
      const ms = Math.max(0, board.deadline - Date.now());
      setRemaining(ms);
      if (!ms) pick({ expired: true }, "timeout");
    };
    tick();
    const clock = window.setInterval(tick, 80);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [board, selection, result]);

  // A reconnect may flush the original request before the retry button is used.
  const recovered = selection && !result ? ranked.shadeResults()?.[index]?.answer : undefined;
  // A retry sends exactly the same cell. The server acknowledges the first
  // answer for this round, including when the first response was lost.
  const [resend, setResend] = useState(0);
  useEffect(() => {
    if (!selection || result) return;
    let active = true;
    async function send() {
      try {
        const run = api.current;
        const answer: GridAnswer =
          run.shadeResults()?.[index]?.answer ?? (await run.shadeAnswer(index, selection));
        if (!active) return;
        if (!answer) throw Error();
        setError(false);
        setAnswers((previous) => [...previous, answer]);
        reachGoalOnce(SHADE_GOALS.roundComplete, key, {
          ...details,
          score: answer.score,
          timed_out: answer.timedOut,
          hit: !!answer.score,
          seconds: Math.round(answer.elapsedMs / 100) / 10,
        });
        if (index + 1 === ROUND_COUNT) {
          const total = score + answer.score;
          onFinish(total);
          reportHomeFinish(total, hits + Number(!!answer.score));
          reachGoalOnce(SHADE_GOALS.gameComplete, play.id, {
            ...context,
            score: total,
            hits: hits + Number(!!answer.score),
            previous_best: play.best,
            new_record: total > play.best,
          });
        }
      } catch {
        if (!active) return;
        setError(true);
        reachGoalOnce(SHADE_GOALS.problem, key + ":save", { ...details, stage: "save" });
      }
    }
    void send();
    return () => {
      active = false;
    };
  }, [selection, resend, result, recovered]);

  useEffect(() => {
    if (final) return;
    const phase = result ? "reveal" : selection ? "saving" : board ? "picking" : "waiting";
    const leave = () => reachGoalOnce(SHADE_GOALS.leave, key + ":" + phase, { ...details, phase });
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [index, board, result, selection]);

  useEffect(() => {
    if (!result) return;
    let timeout = 0;
    const schedule = () => {
      window.clearTimeout(timeout);
      if (document.hidden) return;
      timeout = window.setTimeout(
        () => {
          if (document.hidden) return;
          reachGoalOnce(SHADE_GOALS.advance, key, { ...details, automatic: true });
          setSelection(undefined);
          setBoard(undefined);
          setRemaining(GRID_TIME_MS);
          busy.current = false;
          setIndex((i) => i + 1);
        },
        result.score ? 880 : 1750,
      );
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [result]);

  if (final)
    return (
      <div ref={region}>
        <GameResultLayout
          game="colorfle"
          mode="grid"
          refreshKey={ranked.state.status === "saved" ? play.id : ""}
        >
          <div className="shade-play-area is-finished">
            <section className="shade-result" ref={summary} tabIndex={-1} aria-live="polite">
              <p className="eyebrow">Найди лишний · твой результат</p>
              <h2>{score} из 500</h2>
              <p>
                {hits === 5
                  ? "Все пять оттенков найдены!"
                  : hits
                    ? `Найдено оттенков — ${hits} из 5`
                    : "Сравни соседние клетки. Начни с самых светлых."}
              </p>
              <div className="shade-round-scores" aria-label="Очки по раундам">
                {answers.map((answer, i) => (
                  <span key={i} aria-label={`Раунд ${i + 1}, ${answer.score} из 100`}>
                    <i style={{ backgroundColor: answer.color }} />
                    {answer.score}
                  </span>
                ))}
              </div>
              {signed && !ranked.comparisonToken && (
                <button
                  type="button"
                  className="primary"
                  onClick={onReplay}
                  disabled={ranked.state.status === "loading"}
                >
                  Играть ещё <span aria-hidden="true">→</span>
                </button>
              )}
              <SaveResult run={ranked} game="colorfle" />
              <a className="shade-grid-modes" href="/colorfle/?mode=classic">
                Подобрать цвет на палитре
              </a>
            </section>
          </div>
        </GameResultLayout>
      </div>
    );

  const label = result
    ? result.score
      ? `Верно! +${result.score}`
      : result.timedOut
        ? "Время вышло"
        : "Мимо"
    : selection
      ? "Проверяем…"
      : board
        ? "Найди другой оттенок"
        : "Готовим поле…";
  return (
    <div className="shade-grid-round" ref={region}>
      <div className="shade-grid-status">
        <span className="eyebrow">Раунд {index + 1} из 5</span>
        <RoundDots className="shade-dots" total={ROUND_COUNT} current={index} completed={answers.length} />
        <span className="shade-score">
          <strong>{score}</strong> / 500
        </span>
      </div>
      <section className="shade-grid-panel" aria-label="Найди лишний оттенок">
        <div className="shade-grid-heading">
          <h2 role="status" aria-atomic="true">
            {error ? "Нет связи" : label}
          </h2>
          <span
            className={"shade-grid-time" + (remaining <= 3000 && !selection ? " urgent" : "")}
            role="timer"
          >
            {Math.ceil((result ? GRID_TIME_MS - result.elapsedMs : remaining) / 1000)} с
          </span>
        </div>
        <div key={index} className="shade-grid-clock" aria-hidden="true">
          <i style={{ transform: "scaleX(" + remaining / GRID_TIME_MS + ")" }} />
        </div>
        <div
          ref={boardEl}
          className="shade-grid-board"
          role="group"
          aria-label={`Поле ${side} на ${side}`}
          style={{ gridTemplateColumns: `repeat(${side}, minmax(0, 1fr))` }}
        >
          <ShadeCells
            cells={board?.cells}
            side={side}
            locked={!!selection || error}
            correctIndex={result?.correct}
            choice={result ? result.cell : selection && "cell" in selection ? selection.cell : undefined}
            onPick={(cell, method) => pick({ cell }, method)}
          />
          {error && (
            <div className="shade-grid-retry" role="alert">
              <p>{selection ? "Не удалось получить результат." : "Не удалось загрузить поле."}</p>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setError(false);
                  if (selection) setResend((i) => i + 1);
                  else setRetry((i) => i + 1);
                }}
              >
                Повторить
              </button>
            </div>
          )}
        </div>
        <p className="shade-grid-tip">
          {result
            ? result.score
              ? "Чем быстрее, тем больше очков"
              : "Галочка отмечает верную клетку"
            : "Нажми на клетку, которая отличается"}
        </p>
      </section>
    </div>
  );
}
