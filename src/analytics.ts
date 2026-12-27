export const METRIKA_COUNTER_ID = 112711950;

export const METRIKA_GOALS = {
  rulesOpen: "naglaz_rules_open",
  gameStart: "naglaz_game_start",
  roundComplete: "naglaz_round_complete",
  perfectRound: "naglaz_perfect_round",
  gameComplete: "naglaz_game_complete",
  gameRestart: "naglaz_game_restart",
} as const;

export const MALOKTO_GOALS = {
  gameStart: "malokto_game_start",
  roundStart: "malokto_round_start",
  roundComplete: "malokto_round_complete",
  gameComplete: "malokto_game_complete",
  resultView: "malokto_result_view",
  problem: "malokto_problem",
} as const;

export const ROUTE_TEST_GOALS = {
  result: "route_return_result",
  view: "route_return_view",
  click: "route_return_click",
} as const;

export const PERCEPTION_GOALS = {
  rulesOpen: "perception_rules_open",
  gameStart: "perception_game_start",
  roundStart: "perception_round_start",
  roundComplete: "perception_round_complete",
  gameComplete: "perception_game_complete",
  resultView: "perception_result_view",
  leaderboardOpen: "perception_leaderboard_open",
} as const;

export const CIRCLE_GOALS = {
  rulesOpen: "circle_rules_open",
  attemptStart: "circle_attempt_start",
  attemptComplete: "circle_attempt_complete",
  newRecord: "circle_new_record",
  retry: "circle_retry",
} as const;

export const RACE_HOME_GOALS = {
  click: "race_home_click",
  open: "race_home_open",
  ready: "race_home_ready",
  start: "race_home_start",
  finish: "race_home_finish",
} as const;

export const GRID_HOME_GOALS = {
  click: "ottenok_grid_home_click",
  open: "ottenok_grid_home_open",
  start: "ottenok_grid_home_start",
  complete: "ottenok_grid_home_complete",
} as const;

export const SHADE_GOALS = {
  rulesOpen: "ottenok_rules_open",
  gameStart: "ottenok_game_start",
  roundStart: "ottenok_round_start",
  control: "ottenok_control_use",
  advance: "ottenok_round_next",
  leave: "ottenok_round_exit",
  problem: "ottenok_problem",
  resultView: "ottenok_result_view",
  roundComplete: "ottenok_round_complete",
  gameComplete: "ottenok_game_complete",
  gameRestart: "ottenok_game_restart",
} as const;

export const GEO_GOALS = {
  rulesOpen: "geo_rules_open",
  gameStart: "geo_game_start",
  roundComplete: "geo_round_complete",
  perfectRound: "geo_perfect_round",
  gameComplete: "geo_game_complete",
  gameRestart: "geo_game_restart",
  loadError: "geo_load_error",
  startClick: "geo_start_click",
  panoramaReady: "geo_panorama_ready",
  panoramaInteract: "geo_panorama_interact",
  mapUse: "geo_map_use",
  pinPlaced: "geo_pin_placed",
  answerSubmit: "geo_answer_submit",
  loadRetry: "geo_load_retry",
  roundExit: "geo_round_exit",
  dailyView: "geo_daily_view",
  dailyAction: "geo_daily_action",
  resultView: "geo_result_view",
  resultRankView: "geo_result_rank_view",
  resultAction: "geo_result_action",
  resultSavedAfterLogin: "geo_result_saved_after_login",
} as const;

export const PRESSURE_GOALS = {
  rulesOpen: "pressure_rules_open",
  gameStart: "pressure_game_start",
  levelComplete: "pressure_level_complete",
  gameComplete: "pressure_game_complete",
  gameRestart: "pressure_game_restart",
  resultView: "pressure_result_view",
  replayClick: "pressure_replay_click",
  replayLogin: "pressure_replay_login",
  replayStart: "pressure_replay_start",
  replayComplete: "pressure_replay_complete",
} as const;

export const LINE_GOALS = {
  rulesOpen: "line_rules_open",
  gameStart: "line_game_start",
  roundComplete: "line_round_complete",
  gameComplete: "line_game_complete",
  gameRestart: "line_game_restart",
  hintUsed: "line_hint_used",
  hintShown: "line_hint_shown",
} as const;

export const BRAIN_GOALS = {
  rulesOpen: "brain_rules_open",
  gameStart: "brain_game_start",
  roundComplete: "brain_round_complete",
  gameComplete: "brain_game_complete",
  gameRestart: "brain_game_restart",
  hintUsed: "brain_hint_used",
  practiceLevel: "brain_practice_level",
} as const;

export const FLOW_GOALS = {
  view: "playne_flow_view",
  rulesOpen: "playne_flow_rules_open",
  gameStart: "playne_flow_start",
  resume: "playne_flow_resume",
  engaged: "playne_flow_engaged",
  halfway: "playne_flow_halfway",
  gameComplete: "playne_flow_complete",
  stuck: "playne_flow_stuck",
  undo: "playne_flow_undo",
  restart: "playne_flow_restart",
  nextLevel: "playne_flow_next_level",
  dailyStart: "playne_flow_daily_start",
  dailyComplete: "playne_flow_daily_complete",
  returned: "playne_flow_return",
  share: "playne_flow_share",
} as const;

export const SHARE_GOALS = {
  opened: "playne_challenge_dialog_open",
  created: "playne_challenge_created",
  copied: "playne_challenge_copied",
  sent: "playne_challenge_shared",
  cancelled: "playne_challenge_share_cancelled",
  error: "playne_challenge_error",
  revoked: "playne_challenge_revoked",
  landing: "playne_challenge_landing",
  accepted: "playne_challenge_accept",
  started: "playne_challenge_start",
  completed: "playne_challenge_complete",
  resultViewed: "playne_challenge_result_view",
  retryClicked: "playne_challenge_retry_click",
  retryStarted: "playne_challenge_retry_start",
  retryCompleted: "playne_challenge_retry_complete",
} as const;

export const PLAY_GOALS = {
  todayGame: "playne_today_game",
  nextGame: "playne_next_game",
  nextGameShown: "playne_result_next_shown",
  nextGameStarted: "playne_result_next_start",
  nextGameCompleted: "playne_result_next_complete",
  weekOpen: "playne_week_open",
} as const;

export const THEME_GOALS = {
  darkEnabled: "playne_dark_theme_enabled",
} as const;

export const EMAIL_GOALS = {
  requested: "playne_email_signup_request",
  activated: "playne_email_signup_active",
} as const;

export const ACCOUNT_GOALS = {
  loginStart: "account_yandex_login_start",
  loginSuccess: "account_yandex_login_success",
  loginReturn: "account_yandex_return",
  loginProblem: "account_yandex_problem",
  loginResult: "account_yandex_result",
  nicknameSaved: "account_nickname_saved",
  resultPublished: "leaderboard_result_saved",
  leaderboardOpen: "leaderboard_open",
  logout: "account_logout",
} as const;

export const BRAIN_GAME_GOALS = {
  flashStart: "flash_game_start",
  flashComplete: "flash_game_complete",
  rotateStart: "rotate_game_start",
  rotateComplete: "rotate_game_complete",
  slideStart: "slide_game_start",
  slideComplete: "slide_game_complete",
  dispatchStart: "dispatch_game_start",
  dispatchComplete: "dispatch_game_complete",
} as const;

type Values<T> = T[keyof T];
export type MetrikaGoal =
  | Values<typeof MALOKTO_GOALS>
  | Values<typeof ROUTE_TEST_GOALS>
  | Values<typeof PERCEPTION_GOALS>
  | Values<typeof METRIKA_GOALS>
  | Values<typeof CIRCLE_GOALS>
  | Values<typeof SHADE_GOALS>
  | Values<typeof GRID_HOME_GOALS>
  | Values<typeof RACE_HOME_GOALS>
  | Values<typeof GEO_GOALS>
  | Values<typeof ACCOUNT_GOALS>
  | Values<typeof EMAIL_GOALS>
  | Values<typeof PRESSURE_GOALS>
  | Values<typeof LINE_GOALS>
  | Values<typeof BRAIN_GOALS>
  | Values<typeof PLAY_GOALS>
  | Values<typeof THEME_GOALS>
  | Values<typeof FLOW_GOALS>
  | Values<typeof SHARE_GOALS>
  | Values<typeof BRAIN_GAME_GOALS>;
export type MetrikaParams = Record<string, string | number | boolean>;

type MetrikaFunction = {
  (...args: unknown[]): void;
  a?: unknown[][];
  l?: number;
};

declare global {
  interface Window {
    ym?: MetrikaFunction;
  }
}

const TAG_URL = `https://mc.yandex.ru/metrika/tag.js?id=${METRIKA_COUNTER_ID}`;

/** Local play and QA must never reach the production counter. */
export function isLocalAnalyticsHost() {
  if (typeof window === "undefined") return false;
  const hostname = window.location?.hostname?.toLowerCase();
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function initMetrika(mode: "site" | "race" = "site") {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    isLocalAnalyticsHost()
  )
    return;

  if (!window.ym) {
    const queued: MetrikaFunction = (...args: unknown[]) => {
      (queued.a ??= []).push(args);
    };
    queued.l = Date.now();
    window.ym = queued;
  }

  if (![...document.scripts].some((script) => script.src === TAG_URL)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = TAG_URL;
    document.scripts[0]?.parentNode?.insertBefore(script, document.scripts[0]);
  }

  // Do not record the 3D canvas, account links or replay identifiers.
  const interactive = mode === "site" && !new URLSearchParams(window.location.search).has("challenge");
  window.ym(METRIKA_COUNTER_ID, "init", {
    ssr: true,
    webvisor: interactive,
    clickmap: mode === "site",
    ecommerce: "dataLayer",
    referrer: analyticsUrl(document.referrer),
    url: analyticsUrl(window.location.href),
    accurateTrackBounce: true,
    trackLinks: interactive,
  });
}

export function reachGoal(goal: MetrikaGoal, params?: MetrikaParams) {
  if (typeof window === "undefined" || isLocalAnalyticsHost()) return;
  try {
    window.ym?.(METRIKA_COUNTER_ID, "reachGoal", goal, params);
    if (
      (goal === BRAIN_GOALS.gameStart || goal === BRAIN_GOALS.gameComplete) &&
      ["flash", "rotate", "slide", "dispatch"].includes(String(params?.game))
    ) {
      const event = `${params!.game}_game_${goal === BRAIN_GOALS.gameStart ? "start" : "complete"}`;
      window.ym?.(METRIKA_COUNTER_ID, "reachGoal", event, params);
    }
  } catch {
    // Analytics must never interrupt a player's action.
  }
}

// Keep campaign attribution while dropping private runs, invitations and login links.
export const ANALYTICS_CAMPAIGN_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "yclid",
  "gclid",
] as const;
export function analyticsUrl(value: string): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    const path = /^\/(c|challenge)\//.test(url.pathname)
      ? "/challenge/"
      : url.pathname;
    const query = new URLSearchParams();
    for (const key of ANALYTICS_CAMPAIGN_KEYS) {
      const value = url.searchParams.get(key);
      if (value) query.set(key, value);
    }
    return url.origin + path + (query.size ? "?" + query : "");
  } catch {
    return "";
  }
}

const once = new Set<string>();
export function reachGoalOnce(
  goal: MetrikaGoal,
  key: string,
  params?: MetrikaParams,
) {
  if (typeof window === "undefined" || !window.ym || isLocalAnalyticsHost())
    return;
  const storageKey = `playne:analytics:${goal}:${key}`;
  if (once.has(storageKey)) return;
  try {
    if (window.sessionStorage.getItem(storageKey)) return;
  } catch {
    /* storage may be blocked */
  }
  once.add(storageKey);
  try {
    window.sessionStorage.setItem(storageKey, "1");
  } catch {
    /* best effort */
  }
  reachGoal(goal, params);
}

const activeChallenges = new Map<string, MetrikaParams>();
export function trackChallengeStart(
  run: {
    id: string;
    game: string;
    mode?: string;
    completed?: boolean;
    invitation?: "fresh" | "resumed" | "ignored";
    challenge: { retryOf?: string; day?: string };
  },
  auth: boolean,
) {
  if (run.completed || run.invitation === "ignored") return;
  let retry =
    !!run.challenge.retryOf ||
    activeChallenges.get(run.id)?.attempt_kind === "retry";
  if (!retry) {
    try {
      retry =
        JSON.parse(
          window.sessionStorage.getItem(
            `playne:challenge-analytics:${run.id}`,
          ) ?? "null",
        )?.attempt_kind === "retry";
    } catch {
      /* A resumed game can still be tracked with blocked storage. */
    }
  }
  const params = {
    game: run.game,
    mode: run.mode ?? "classic",
    attempt_kind: retry ? "retry" : "first",
    ...(run.invitation ? { daily_entry: run.invitation } : {}),
    player: auth ? "account" : "guest",
  };
  activeChallenges.set(run.id, params);
  try {
    window.sessionStorage.setItem(
      `playne:challenge-analytics:${run.id}`,
      JSON.stringify(params),
    );
  } catch {
    /* best effort */
  }
  reachGoalOnce(SHARE_GOALS.started, run.id, params);
  if (retry) reachGoalOnce(SHARE_GOALS.retryStarted, run.id, params);
}
export function trackChallengeComplete(run: { id: string }, score: number) {
  let params = activeChallenges.get(run.id);
  try {
    params ??=
      JSON.parse(
        window.sessionStorage.getItem(`playne:challenge-analytics:${run.id}`) ??
          "null",
      ) ?? undefined;
  } catch {
    /* best effort */
  }
  if (!params) return;
  reachGoalOnce(SHARE_GOALS.completed, run.id, { ...params, score });
  if (params.attempt_kind === "retry")
    reachGoalOnce(SHARE_GOALS.retryCompleted, run.id, { ...params, score });
}
export function trackChallengeResult(
  runId: string,
  game: string,
  score: number,
  referenceScore: number,
) {
  reachGoalOnce(SHARE_GOALS.resultViewed, runId, {
    game,
    score,
    reference_score: referenceScore,
    outcome:
      score > referenceScore
        ? "win"
        : score === referenceScore
          ? "tie"
          : "behind",
  });
}
