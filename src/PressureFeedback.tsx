import type { PressLevel, PressEvent } from "./pressure";
import { formatPressScore } from "./pressure";
import "./pressure-feedback.css";

export type PressureReview = {
  score: number;
  best: number;
  level: PressLevel;
  events: PressEvent[];
  reason: string;
};

const times = (n: number) =>
  n === 1 ? "один раз" : n >= 2 && n <= 4 ? `${n} раза` : `${n} раз`;
const seconds = (ms: number) =>
  (Math.floor(ms / 100) / 10).toLocaleString("ru-RU") + " с";

function WaitReview({
  level,
  events,
}: Pick<PressureReview, "level" | "events">) {
  const at = events.find((e) => e.type === "down")?.at;
  return (
    <>
      <p>Не нажимай, пока не закончится время.</p>
      {at !== undefined && (
        <>
          <div className="press-wait-track" aria-hidden="true">
            <span
              style={{
                width: `${Math.min(100, (at / level.duration) * 100)}%`,
              }}
            />
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d="M5 22V3M5 4c5-5 9 4 15 0v10c-6 4-10-5-15 0" />
            </svg>
          </div>
          <div className="press-wait-labels">
            <span>
              Нажатие <b>{at < 100 ? "< 0,1 с" : seconds(at)}</b>
            </span>
            <span>
              Цель <b>{seconds(level.duration)}</b>
            </span>
          </div>
        </>
      )}
    </>
  );
}

function TapReview({
  level,
  events,
}: Pick<PressureReview, "level" | "events">) {
  // A losing extra press ends on pointerdown, before the final release.
  const inputs = events.filter((e) => e.at < level.duration);
  const hits = inputs.filter((e) => e.type === "up").length;
  const extra = inputs.at(-1)?.type === "down" && hits >= level.count;
  const held = inputs.at(-1)?.type === "down" && !extra;
  const target = level.count;
  const sum =
    level.family === "sum" ? level.prompt.match(/\d+\s*\+\s*\d+/)?.[0] : null;
  return (
    <>
      <p>
        {sum && (
          <b>
            {sum} = {target}.{" "}
          </b>
        )}
        Нужно было нажать {times(target)}.
      </p>
      <div className="press-taps" aria-hidden="true">
        {Array.from({ length: target + Number(extra) }, (_, i) => {
          const kind = i >= target ? "extra" : i < hits ? "hit" : "miss";
          return (
            <span
              key={i}
              className={kind}
              style={{ animationDelay: `${i * 48}ms` }}
            >
              {kind !== "miss" && (
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    d={
                      kind === "extra"
                        ? "M5 5l10 10M5 15 15 5"
                        : "M4 10l4 4 8-8"
                    }
                  />
                </svg>
              )}
            </span>
          );
        })}
      </div>
      <div className="press-tap-caption">
        {extra ? (
          <>
            Ты нажал <b>{times(hits + 1)}</b>
          </>
        ) : held ? (
          "Каждый раз отпускай кнопку до конца."
        ) : hits === 0 ? (
          "Кнопку нужно нажать и отпустить."
        ) : (
          <>
            Успел нажать{" "}
            <b>
              {hits} из {target}
            </b>
          </>
        )}
      </div>
    </>
  );
}

export default function PressureFeedback({
  review,
}: {
  review: PressureReview;
}) {
  const { score, best, reason, level, events } = review;
  const first = score === 0;
  const wait = level.kind === "wait" && level.family === "restraint";
  const taps =
    (level.family === "tap" || level.family === "sum") && level.count <= 8;
  const title = wait
    ? "Нужно было подождать"
    : reason === "Одно нажатие оказалось лишним."
      ? "Одно лишнее нажатие"
      : reason.replace(/\.$/, "");
  return (
    <div className="press-feedback">
      <div className="press-scoreline">
        <span className="eyebrow">УРОВЕНЬ {score + 1}</span>
        {first ? (
          <span className="press-score-pill">0 очков</span>
        ) : (
          <span>
            Лучший на устройстве <b>{best}</b>
          </span>
        )}
      </div>
      <h2 id="press-outcome-title">
        {first ? title : formatPressScore(score)}
      </h2>
      <div className="press-recap">
        {!first && <h3>{title}</h3>}
        {wait ? (
          <WaitReview level={level} events={events} />
        ) : taps ? (
          <TapReview level={level} events={events} />
        ) : (
          <p>{level.explanation}</p>
        )}
      </div>
    </div>
  );
}
