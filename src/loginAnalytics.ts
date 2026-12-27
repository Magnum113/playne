import { ACCOUNT_GOALS, reachGoal } from "./analytics";

const storageKey = "playne:login-context";
const surfaces = [
  "game_entry",
  "game_result",
  "account_login",
  "footer",
  "mode_card",
];
const games = [
  "geo",
  "naglaz",
  "colorfle",
  "circle",
  "malokto",
  "pressure",
  "perception",
  "line",
  "flash",
  "rotate",
  "slide",
  "dispatch",
  "flow",
];
export const loginMessages = {
  cancelled: "Вход отменён. Можно попробовать ещё раз.",
  expired:
    "Ссылка устарела или открыта в другом браузере. Начни вход заново в той же вкладке.",
  failed: "Не удалось завершить вход. Попробуй ещё раз.",
  limited: "Слишком много попыток. Попробуй через минуту.",
  unavailable: "Сейчас не получается открыть Яндекс. Попробуй ещё раз.",
  session:
    "Сессия не открылась. Разреши cookie для Playne и повтори вход в этом браузере.",
  network: "Не удалось проверить вход. Проверь соединение и обнови страницу.",
  missing:
    "Ты вошёл, но публикация этого результата не подтверждена. Проверь личный кабинет.",
};
export type LoginIssue = keyof typeof loginMessages;

export function loginStatus() {
  const value = new URLSearchParams(location.search).get("auth");
  return value &&
    [
      "success",
      "cancelled",
      "failed",
      "expired",
      "limited",
      "unavailable",
    ].includes(value)
    ? (value as "success" | LoginIssue)
    : null;
}
export function loginContext(surface: string, game?: string) {
  return {
    surface: surfaces.includes(surface) ? surface : "unknown",
    viewport:
      typeof window === "undefined"
        ? "unknown"
        : window.innerWidth <= 760
          ? "compact"
          : "wide",
    ...(game && games.includes(game) ? { game } : {}),
  };
}

export function startLogin(
  surface: string,
  game?: string,
  optIn = false,
  mode?: "timed" | "classic",
) {
  const context = loginContext(surface, game);
  const source =
    surface === "account_login"
      ? "account"
      : surface === "mode_card"
        ? "result_mode_card"
        : surface === "footer"
          ? "footer"
          : "guest_party";
  try {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ ...context, at: Date.now() }),
    );
  } catch {
    /* Optional attribution */
  }
  reachGoal(ACCOUNT_GOALS.loginStart, {
    ...context,
    source,
    ...(mode ? { mode } : {}),
    opt_in: optIn,
    flow: "v2",
  });
  return context;
}

export function loginHref(
  path: string,
  context: ReturnType<typeof loginContext>,
) {
  return (
    "/api/auth/yandex/start?" +
    new URLSearchParams({ return: path, ...context })
  );
}

function returnContext() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved && Date.now() - saved.at < 15 * 60_000)
      return loginContext(saved.surface, saved.game);
  } catch {
    /* A return in another tab may have no context. */
  }
  return loginContext("unknown");
}
export function loginProblem(reason: string, context = returnContext()) {
  reachGoal(ACCOUNT_GOALS.loginProblem, { ...context, reason, flow: "v2" });
}
export function reportBrowserBack() {
  const context = returnContext();
  if (context.surface === "unknown") return;
  loginProblem("browser_back", context);
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage is optional */
  }
}
export function reportReturn(status: "success" | LoginIssue) {
  if (status !== "limited" && status !== "unavailable")
    reachGoal(ACCOUNT_GOALS.loginReturn, {
      ...returnContext(),
      status,
      flow: "v2",
    });
  if (status !== "success") loginProblem(status);
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage is optional */
  }
}
export function reportLogin(
  receipt?: {
    surface: string;
    game: string;
    result: string | null;
    new_account: boolean;
  } | null,
) {
  // A repeated callback URL in an existing session gets an explicit null.
  if (receipt === null) return;
  const context = receipt
    ? {
        ...loginContext(receipt.surface, receipt.game),
        flow: "v2",
        new_account: !!receipt.new_account,
      }
    : {};
  reachGoal(ACCOUNT_GOALS.loginSuccess, { provider: "yandex", ...context });
  if (receipt?.result === "published")
    reachGoal(ACCOUNT_GOALS.loginResult, context);
  if (receipt?.result === "missing") loginProblem("missing");
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage is optional */
  }
}
