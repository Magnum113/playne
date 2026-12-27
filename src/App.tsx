import GameSearchAbout from "./GameSearchAbout";
import { useGameViewport } from "./useGameViewport";
import GameResultLayout from "./GameResultLayout";
import { SaveResult } from "./GameResult";
import { RulesDialog } from "./RulesDialog";
import { useGuestTrial } from "./account";
import { GameIntro, GameStartAction } from "./GameIntro";
import { RoundDots } from "./ui";
import { useRankedRun } from "./account";
import FooterLinks from "./FooterLinks";
import { useCallback, useEffect, useRef, useState } from "react";
import Board from "./Board";
import Silhouette from "./Silhouette";
import { GameHeader, PlayneBrand } from "./SiteHeader";
import { METRIKA_GOALS, reachGoal } from "./analytics";
import { objects, pairs } from "./data";
import type { Pair } from "./data";
import {
  clamp,
  errorLabel,
  MAX_RATIO,
  meters,
  MIN_RATIO,
  readBest,
  ROUND_COUNT,
  saveBest,
  score,
} from "./game";
import type { Result } from "./game";

function Arrow() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 12h15m-6-6 6 6-6 6"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Hero() {
  return (
    <div className="hero-art" aria-hidden="true">
      <svg viewBox="0 0 540 290">
        <defs>
          <pattern
            id="hero-grid"
            width="30"
            height="30"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M30 0H0V30"
              fill="none"
              stroke="var(--grid)"
              strokeWidth=".65"
            />
          </pattern>
        </defs>
        <rect width="540" height="290" fill="url(#hero-grid)" />
        <path d="M30 254H510" stroke="var(--line)" />
        <g color="var(--mint)">
          <Silhouette
            object={objects.eiffel}
            x={125}
            y={30}
            scale={224 / 330}
          />
        </g>
        <g color="var(--purple)">
          <Silhouette object={objects.rocket} x={357} y={114} scale={2} />
        </g>
        <path
          d="M341 103h44v158h-44Z"
          stroke="var(--purple)"
          strokeOpacity=".35"
          fill="none"
          strokeDasharray="4 5"
        />
        <rect x="375" y="94" width="20" height="20" rx="5" fill="#bea5f7" />
        <path
          d="m381 108 8-8m-6 0h6v6"
          fill="none"
          stroke="#151719"
          strokeWidth="1.5"
        />
        <text
          x="169"
          y="279"
          textAnchor="middle"
          fill="var(--mint)"
          fontSize="10"
          letterSpacing="2"
        >
          ОРИЕНТИР
        </text>
        <text
          x="366"
          y="279"
          textAnchor="middle"
          fill="var(--purple)"
          fontSize="10"
          letterSpacing="2"
        >
          ИЗМЕНИ РАЗМЕР
        </text>
      </svg>
    </div>
  );
}
export default function App() {
  const access = useGuestTrial("naglaz");
  const ranked = useRankedRun("naglaz");
  const playRegion = useRef<HTMLElement>(null);
  const [screen, setScreen] = useState<"start" | "game" | "summary">("start");
  const [rounds, setRounds] = useState<Pair[]>([]);
  const [index, setIndex] = useState(0);
  const [ratio, setRatio] = useState(0.7);
  const [results, setResults] = useState<Result[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [revealReady, setRevealReady] = useState(false);
  const finishReveal = useCallback(() => setRevealReady(true), []);
  const [best, setBest] = useState(readBest);
  const [oldBest, setOldBest] = useState(0);
  const [help, setHelp] = useState(false);
  const [touched, setTouched] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = useRef(false);
  const total = results.reduce((sum, r) => sum + r.points, 0);
  useEffect(() => {
    // The title art is inline. Warm just the upcoming pair once the server
    // has chosen it, with the same CORS mode as RasterSilhouette.
    const upcoming = rounds[index + 1];
    if (screen !== "game" || !upcoming) return;
    for (const id of [upcoming.reference, upcoming.target]) {
      const src = objects[id].illustration?.src;
      if (!src) continue;
      const image = new Image();
      image.decoding = "async";
      image.crossOrigin = "anonymous";
      image.fetchPriority = "low";
      image.src = `${import.meta.env.BASE_URL}${src}`;
    }
  }, [screen, rounds, index]);
  useEffect(() => {
    if (help) dialog.current?.showModal();
    else dialog.current?.close();
  }, [help]);
  useEffect(() => {
    if (screen !== "start") heading.current?.focus({ preventScroll: true });
  }, [screen, index]);
  useGameViewport(
    playRegion,
    screen === "start" ? null : `${screen}:${index}:${revealed}`,
    ".controls, .result-actions",
  );
  function openHelp() {
    reachGoal(METRIKA_GOALS.rulesOpen, { screen });
    setHelp(true);
  }
  async function start(source: "initial" | "restart") {
    if (source === "restart") {
      reachGoal(METRIKA_GOALS.gameRestart, { previous_score: total });
    }
    reachGoal(METRIKA_GOALS.gameStart, {
      source,
      round_count: ROUND_COUNT,
      previous_best: best,
    });
    if (ranked.state.status === "loading") return;
    const online = await ranked.begin();
    if (!online) return;
    const nextRounds: Pair[] = online.challenge.pairIds.map(
      (id: string) => pairs.find((p) => p.id === id)!,
    );
    setRounds(nextRounds);
    const recovered: Result[] = (online.answers ?? []).map((a, i) => ({
      pairId: nextRounds[i].id,
      guess: a.guess,
      points: a.score,
    }));
    setIndex(recovered.length);
    setResults(recovered);
    setRatio(0.45 + Math.random() * 0.55);
    setRevealed(false);
    setRevealReady(false);
    locked.current = false;
    setOldBest(best);
    setTouched(false);
    setScreen("game");
  }
  function change(value: number) {
    if (!locked.current) {
      setRatio(clamp(value));
      setTouched(true);
    }
  }
  function submit() {
    if (locked.current) return;
    locked.current = true;
    const pair = rounds[index];
    const guess = objects[pair.reference].size * ratio;
    const target = objects[pair.target];
    const points = score(guess, target.size);
    ranked.submit(index, { guess });
    setResults((prev) => [
      ...prev,
      {
        pairId: pair.id,
        guess,
        points,
      },
    ]);
    const roundParams = {
      round_number: index + 1,
      pair_id: pair.id,
      measurement: target.axis === "x" ? "length" : "height",
      points,
      guess_meters: Math.round(guess * 100) / 100,
      actual_meters: target.size,
    };
    reachGoal(METRIKA_GOALS.roundComplete, roundParams);
    if (points === 100) reachGoal(METRIKA_GOALS.perfectRound, roundParams);
    setRevealed(true);
  }
  function next() {
    if (!revealReady) return;
    if (index === ROUND_COUNT - 1) {
      const newBest = Math.max(best, total);
      reachGoal(METRIKA_GOALS.gameComplete, {
        score: total,
        previous_best: oldBest,
        new_record: total > oldBest,
        round_count: ROUND_COUNT,
      });
      setBest(newBest);
      saveBest(newBest);
      setScreen("summary");
    } else {
      setIndex((i) => i + 1);
      setRatio(0.45 + Math.random() * 0.55);
      setRevealed(false);
      setRevealReady(false);
      locked.current = false;
    }
  }
  const pair = rounds[index];
  const reference = pair ? objects[pair.reference] : null;
  const target = pair ? objects[pair.target] : null;
  const last = results[index];
  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        Перейти к игре
      </a>
      <GameHeader />
      <main
        id="main-content"
        className={screen === "start" ? "game-start-main" : undefined}
      >
        {screen === "start" && ranked.state.status === "error" && (
          <p role="status">{ranked.state.message}</p>
        )}
        {screen === "start" && (
          <>
            <GameIntro
              title="На глаз"
              eyebrow="ИГРА В РАЗМЕРЫ"
              description="Игра в духе Size It Up: сравни размеры предметов."
              record={{ game: "naglaz", value: best, max: 500 }}
              onRules={openHelp}
            />
            <section className="game-welcome naglaz-welcome">
              <div className="game-welcome-copy">
                <p className="eyebrow">ПЯТЬ РАУНДОВ · 500 ОЧКОВ</p>
                <h2>
                  А насколько
                  <br />
                  <span>это большое?</span>
                </h2>
                <p>
                  Сравни предметы. Размер ориентира уже известен — осталось
                  подобрать второй.
                </p>
                <GameStartAction
                  game="naglaz"
                  onStart={() => start("initial")}
                  loading={ranked.state.status === "loading"}
                  caption="Без таймера. Пять сравнений за партию."
                />
              </div>
              <div className="game-welcome-art">
                <Hero />
              </div>
              <ol className="steps game-welcome-steps">
                <li>
                  <span>01</span>
                  <p>
                    Сравни предметы.<small>Размер ориентира указан.</small>
                  </p>
                </li>
                <li>
                  <span>02</span>
                  <p>
                    Измени размер.
                    <small>Потяни за угол или двигай ползунок.</small>
                  </p>
                </li>
                <li>
                  <span>03</span>
                  <p>
                    Проверь себя.<small>Чем точнее, тем больше очков.</small>
                  </p>
                </li>
              </ol>
            </section>
            <GameSearchAbout game="naglaz" />
          </>
        )}
        {screen === "game" && reference && target && (
          <section className="game-screen" ref={playRegion}>
            <div className="game-top">
              <div className="round-status">
                <span className="eyebrow">РАУНД {index + 1} ИЗ 5</span>
                <RoundDots
                  current={index}
                  completed={index}
                  className="progress-dots"
                />
              </div>
              <span className="score-total">
                Очки <strong>{total}</strong>
                <span>/ 500</span>
              </span>
            </div>
            <div className="naglaz-round-heading">
              <h1 ref={heading} tabIndex={-1} className="round-title">
                {pair.title}
              </h1>
              <button className="help-button" onClick={openHelp} aria-label="Как играть">
                <span className="help-button-label">Как играть</span>{" "}
                <span className="question" aria-hidden="true">
                  ?
                </span>
              </button>
            </div>
            <Board
              key={pair.id}
              reference={reference}
              target={target}
              ratio={ratio}
              onChange={change}
              revealed={revealed}
              onRevealComplete={finishReveal}
            />
            <div className="object-labels">
              <div>
                <span className="object-role ref">
                  ● Ориентир <b>{meters(reference.size)}</b>
                </span>
                <h2>{reference.name}</h2>
                <p>{reference.label}</p>
              </div>
              <div>
                <span className="object-role target">
                  {revealed
                    ? "● Результат"
                    : `● Подбери ${target.axis === "x" ? "длину" : "высоту"}`}
                </span>
                <h2>{target.name}</h2>
                <p>{target.label}</p>
              </div>
            </div>
            {!revealed ? (
              <div className="controls">
                <div className="slider-block">
                  <div className="slider-label">
                    <label htmlFor="size">Размер</label>
                    <span>
                      {!touched
                        ? "Потяни за угол или используй ползунок"
                        : "Сравни с ориентиром"}
                    </span>
                  </div>
                  <div className="range-row">
                    <button
                      className="step-button"
                      aria-label="Уменьшить размер"
                      disabled={ratio <= MIN_RATIO}
                      onClick={() => change(ratio - 0.025)}
                    >
                      −
                    </button>
                    <input
                      id="size"
                      type="range"
                      min={MIN_RATIO}
                      max={MAX_RATIO}
                      step="0.002"
                      value={ratio}
                      onChange={(e) => change(+e.target.value)}
                      aria-valuetext={`${Math.round(((ratio - MIN_RATIO) / (MAX_RATIO - MIN_RATIO)) * 100)}% диапазона`}
                      style={
                        {
                          "--fill": `${((ratio - MIN_RATIO) / (MAX_RATIO - MIN_RATIO)) * 100}%`,
                        } as React.CSSProperties
                      }
                    />
                    <button
                      className="step-button"
                      aria-label="Увеличить размер"
                      disabled={ratio >= MAX_RATIO}
                      onClick={() => change(ratio + 0.025)}
                    >
                      +
                    </button>
                  </div>
                </div>
                <button className="primary check" onClick={submit}>
                  Проверить <Arrow />
                </button>
              </div>
            ) : (
              <div className="answer" aria-live="polite">
                <p className="sr-only">
                  {revealReady
                    ? `${last.points} из 100. Твой размер: ${meters(last.guess)}. Правильный размер: ${meters(target.size)}. ${errorLabel(last.guess, target.size)}.`
                    : "Показываем правильный размер"}
                </p>
                <div className="result-actions">
                  <div className="result-legend">
                    <span>
                      <i className="guess-dot" />
                      Твой размер
                    </span>
                    <span>
                      <i className="actual-dot" />
                      Правильный размер
                    </span>
                  </div>
                  <button
                    className="primary"
                    onClick={next}
                    disabled={!revealReady}
                  >
                    {index === 4 ? "Посмотреть результат" : "Следующий раунд"}{" "}
                    <Arrow />
                  </button>
                </div>
                <div className="fact">
                  <p>{target.note}</p>
                  <a href={target.source} target="_blank" rel="noreferrer">
                    Источник размера ↗
                  </a>
                </div>
              </div>
            )}
          </section>
        )}
        {screen === "summary" && (
          <GameResultLayout
            game="naglaz"
            refreshKey={ranked.state.status === "saved" ? ranked.state.id : ""}
          >
            <section className="summary" ref={playRegion}>
              <p className="eyebrow">ПЯТЬ СРАВНЕНИЙ ПОЗАДИ</p>
              <h1 ref={heading} tabIndex={-1}>
                Результат
              </h1>
              <div className="final-score">
                {total}
                <span> / 500</span>
              </div>
              {oldBest > 0 && total > oldBest ? (
                <p className="record">Новый рекорд</p>
              ) : (
                <p className="best">
                  Лучший результат на этом устройстве: {best}
                </p>
              )}
              <details className="game-result-details">
                <summary>Результаты пяти сравнений</summary>
                <div className="result-list">
                  {results.map((r, i) => {
                    const p = rounds[i],
                      o = objects[p.target];
                    return (
                      <div className="result-row" key={r.pairId}>
                        <span className="result-number">0{i + 1}</span>
                        <svg
                          viewBox={`0 0 ${o.width} ${o.height}`}
                          className="result-icon"
                          aria-hidden="true"
                        >
                          <Silhouette object={o} />
                        </svg>
                        <div className="result-description">
                          <h2>{o.name}</h2>
                          <p>{errorLabel(r.guess, o.size)}</p>
                        </div>
                        <strong>
                          {r.points}
                          <small> / 100</small>
                        </strong>
                      </div>
                    );
                  })}
                </div>
              </details>
              {access.user && (
                <button className="primary" onClick={() => start("restart")}>
                  Играть ещё <Arrow />
                </button>
              )}
              <SaveResult run={ranked} game="naglaz" />
              <button
                className="text-button result-rules-link"
                onClick={() => {
                  setScreen("start");
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
              >
                К правилам игры
              </button>
            </section>
          </GameResultLayout>
        )}
      </main>
      <footer>
        <PlayneBrand />
        <span>Разные предметы. Один глазомер.</span>
        <span className="footer-detail">Размеры — из открытых источников</span>
        <FooterLinks />
      </footer>
      <RulesDialog
        dialogRef={dialog}
        title="Как играть"
        titleId="help-title"
        onClose={() => setHelp(false)}
        onCancel={() => setHelp(false)}
        actionLabel={screen === "game" ? "Вернуться к игре" : "Закрыть правила"}
      >
        <p>Подбери размер предмета рядом с ориентиром.</p>
        <ol>
          <li>Посмотри на бирюзовый предмет. Его размер указан под полем.</li>
          <li>
            Измени размер сиреневого предмета: потяни за угол или используй
            ползунок. Сам предмет можно передвинуть.
          </li>
          <li>
            Нажми «Проверить». Чем ближе размер к правильному, тем больше очков.
          </li>
        </ol>
        <p className="help-meta">5 раундов · до 100 очков за каждый</p>
      </RulesDialog>
    </div>
  );
}
