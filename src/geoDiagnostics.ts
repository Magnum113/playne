// Closed vocabulary shared by the client, the diagnostic endpoint and the owner report.
// No exception text, URLs, credentials, guesses or Google panorama IDs cross this boundary.
export const geoStages = {
  start: "Получение партии", sdk: "Подключение Google Maps", view: "Создание карты",
  search: "Поиск панорамы", replace: "Подбор места", verify: "Проверка на сервере",
  display: "Открытие панорамы", paint: "Загрузка изображения", timer: "Запуск таймера",
  ready: "Панорама открыта", look: "Осмотр панорамы", map: "Работа с картой",
  pin: "Точка выбрана", submit: "Отправка ответа", result: "Разбор раунда",
} as const;
export type GeoStage = keyof typeof geoStages;
export const loadingStages: readonly GeoStage[] = ["sdk", "view", "search", "replace", "verify", "display", "paint", "timer"];
export const geoReasons = {
  offline: "Нет сети", network: "Обрыв соединения", timeout: "Истекло время запроса",
  sdk_timeout: "Google Maps долго не отвечает", sdk_load: "Скрипт Google Maps недоступен",
  sdk_auth: "Google отклонил подключение", sdk_missing: "Google Maps не настроен",
  search_timeout: "Поиск панорамы затянулся", search_error: "Ошибка поиска Street View",
  no_coverage: "Нет подходящей панорамы", outside: "Камера вне зоны",
  no_links: "Нет переходов по улице", no_replacement: "Нет запасных мест",
  metadata_timeout: "Тайм-аут проверки Google", metadata_network: "Сбой связи сервера с Google",
  metadata_unavailable: "Google не ответил на проверку", metadata_quota: "Лимит Google",
  metadata_denied: "Google не разрешил проверку", metadata_invalid: "Некорректный ответ Google",
  metadata_missing: "Камера недоступна", metadata_outside: "Google вернул другую зону",
  display_error: "Ошибка открытия панорамы", display_timeout: "Открытие панорамы затянулось",
  tiles_failed: "Не загрузились части изображения", paint_timeout: "Ожидание изображения",
  render_lost: "Сбой отрисовки", manual_reload: "Перезагрузка через справку",
  api_busy: "Сервер временно недоступен",
  api_limit: "Слишком много запросов", expired: "Партия устарела", conflict: "Раунд уже изменился",
  access: "Нет доступа к партии", rejected: "Запрос отклонён", pending: "Ответ ещё не подтверждён",
  other: "Причина не определена",
} as const;
export type GeoReason = keyof typeof geoReasons;
export const geoFlags = ["failed", "auto", "manual", "replacement", "server_retry", "hidden", "exit", "pending", "recovered", "offline", "advanced", "confirmed"] as const;
export type GeoFlag = typeof geoFlags[number];
export type GeoRetry = "auto" | "manual" | "replacement" | "server_retry";
export type GeoDiagnostic = {
  round: number;
  stage: GeoStage;
  steps: GeoStage[];
  flags: GeoFlag[];
  elapsed: number;
  viewport: "compact" | "wide";
  reason?: GeoReason;
  problem?: GeoStage;
  place?: string;
  load?: number;
  longestStage?: GeoStage;
  longestMs?: number;
};

export class GeoIssue extends Error {
  constructor(public reason: GeoReason, message: string = reason) {
    super(message);
  }
}
export function geoReason(error: unknown): GeoReason {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (error instanceof GeoIssue) return error.reason;
  const e = error as { code?: string; status?: number; name?: string; message?: string } | null;
  if (typeof e?.code === "string" && Object.hasOwn(geoReasons, e.code))
    return e.code as GeoReason;
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "timeout";
  if (e?.status === 404 || e?.status === 410) return "expired";
  if (e?.status === 409) return "conflict";
  if (e?.status === 429) return "api_limit";
  if (e?.status === 401 || e?.status === 403) return "access";
  if (e?.status === 408) return "timeout";
  if (e?.status && e.status >= 500) return "api_busy";
  if (e?.status) return "rejected";
  if (e?.name === "TypeError" && /network|fetch|load failed/i.test(e.message ?? "")) return "network";
  return "other";
}
export const canReplaceCamera = (reason: GeoReason) =>
  ["no_coverage", "no_links", "outside", "metadata_missing", "metadata_outside"].includes(reason);
export const canRetryGeo = (reason: GeoReason) =>
  ["sdk_load", "sdk_timeout", "network", "timeout", "api_busy", "search_timeout",
    "search_error", "display_timeout", "display_error", "tiles_failed", "paint_timeout", "render_lost"].includes(reason);

export function geoProblemText(reason: GeoReason) {
  if (reason === "offline") return "Нет соединения. Когда сеть вернётся, продолжим с этого места.";
  if (reason === "expired" || reason === "conflict" || reason === "access")
    return "Партия изменилась или устарела. Обнови страницу, чтобы проверить прогресс.";
  if (["sdk_missing", "sdk_auth", "metadata_quota", "metadata_denied", "api_limit"].includes(reason))
    return "Сейчас карты недоступны. Попробуй вернуться чуть позже.";
  if (canReplaceCamera(reason) || reason === "no_replacement")
    return "Для этого места пока нет доступной панорамы. Попробуй ещё раз позже.";
  if (reason === "pending") return "Ждём подтверждения прошлого ответа. Проверь соединение и попробуй снова.";
  if (reason === "render_lost")
    return "Браузер прервал отрисовку панорамы. Попробуй открыть её ещё раз.";
  if (reason.startsWith("metadata") || reason === "api_busy")
    return "Сервер не смог проверить место. Попробуй ещё раз.";
  if (reason === "sdk_load" || reason === "sdk_timeout")
    return "Не удалось подключиться к Google Maps. Проверь соединение и доступ к картам.";
  return "Панорама не загрузилась. Проверь соединение и попробуй ещё раз.";
}
