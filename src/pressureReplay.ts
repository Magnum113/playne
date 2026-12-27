import { PRESSURE_GOALS, reachGoalOnce } from "./analytics";
import { loginStatus } from "./loginAnalytics";
import { ENDLESS_PRESSURE_FAMILIES, type PressTrace } from "./pressure";

const ticketKey = "playne:pressure-replay:v1";
const ttl = 15 * 60 * 1000;
const mistakes = ["extra", "wait", "timeout", "timing", "other"] as const;
export type ReplayOrigin = {
  id: string;
  score: number;
  family: string;
  mistake: (typeof mistakes)[number];
  player: "guest" | "account";
  viewport: "compact" | "wide";
};

export function replayOrigin(
  id: string,
  score: number,
  family: string,
  reason: string,
  signed: boolean,
): ReplayOrigin {
  return {
    id,
    score,
    family,
    player: signed ? "account" : "guest",
    viewport: window.innerWidth <= 760 ? "compact" : "wide",
    mistake:
      reason === "Одно нажатие оказалось лишним."
        ? "extra"
        : reason === "Здесь нажимать не нужно."
          ? "wait"
          : reason === "Время вышло."
            ? "timeout"
            : /рано|поздно|долго|момент|секунды/.test(reason)
              ? "timing"
              : "other",
  };
}

type Step = "view" | "click" | "login" | "start" | "complete";
const goals = {
  view: PRESSURE_GOALS.resultView,
  click: PRESSURE_GOALS.replayClick,
  login: PRESSURE_GOALS.replayLogin,
  start: PRESSURE_GOALS.replayStart,
  complete: PRESSURE_GOALS.replayComplete,
};

// IDs only link two games on our own server. Never include them in Metrika.
export function trackReplay(
  step: Step,
  origin: ReplayOrigin,
  nextId?: string,
  nextScore?: number,
) {
  const { id, score, family, mistake, player, viewport } = origin;
  reachGoalOnce(goals[step], id, {
    version: "replay_v1",
    player,
    viewport,
    family,
    mistake,
    score_group: score === 0 ? "zero" : "positive",
    score,
    ...(nextScore === undefined
      ? {}
      : { replay_score: nextScore, improved: nextScore > score }),
  });
  // Completion, improvement and saving to the leaderboard come from verified game rows.
  if (step === "complete") return;
  try {
    void fetch(`/api/games/${encodeURIComponent(id)}/pressure-result`, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step, viewport, nextId }),
    }).catch(() => {});
  } catch {
    /* Optional reporting must not block a login or a game. */
  }
}

export function requestReplay(origin: ReplayOrigin, trace: PressTrace) {
  if (origin.player === "guest") {
    try {
      sessionStorage.setItem(
        ticketKey,
        JSON.stringify({ origin, trace, at: Date.now() }),
      );
    } catch {
      /* Manual restart remains available after sign-in. */
    }
  }
  trackReplay("click", origin);
}

// This is a one-tab navigation intent, never a source of scores or authorization.
export function readReplayIntent(): {
  origin: ReplayOrigin;
  trace: PressTrace;
  success: boolean;
} | null {
  try {
    const query = new URLSearchParams(location.search);
    const status = loginStatus();
    const back =
      !status &&
      (
        performance.getEntriesByType?.(
          "navigation",
        )[0] as PerformanceNavigationTiming
      )?.type === "back_forward";
    if ((!status && !back) || query.has("challenge") || query.has("retry"))
      return null;
    const {
      origin: o,
      at,
      trace,
    } = JSON.parse(sessionStorage.getItem(ticketKey) ?? "null") ?? {};
    if (
      !o ||
      (!back && query.get("saved") !== o.id) ||
      !/^[a-f0-9-]{36}$/i.test(o.id) ||
      o.player !== "guest" ||
      !["compact", "wide"].includes(o.viewport) ||
      !Number.isSafeInteger(o.score) ||
      o.score < 0 ||
      !mistakes.includes(o.mistake) ||
      !ENDLESS_PRESSURE_FAMILIES.includes(o.family) ||
      !Number.isFinite(at) ||
      Date.now() < at ||
      Date.now() - at > ttl ||
      !Array.isArray(trace?.events) ||
      trace.events.length > 40 ||
      !Number.isFinite(trace.elapsed)
    )
      return null;
    return { origin: o, trace, success: status === "success" };
  } catch {
    return null;
  }
}

export function consumeReplayIntent(id: string) {
  try {
    const ticket = JSON.parse(sessionStorage.getItem(ticketKey) ?? "null");
    if (ticket?.origin?.id !== id || Date.now() - ticket.at > ttl) return false;
    sessionStorage.removeItem(ticketKey);
    return true;
  } catch {
    return false;
  }
}
