// Only enumerated categories cross the network. The first request with a valid
// entry wins on the server, including after a change of tab or Yandex sign-in.
export const entryChannels = {
  search: "Поиск",
  paid: "Реклама",
  direct: "Без реферера",
  social: "Соцсети",
  referral: "Ссылки",
  challenge: "Вызовы",
  email: "Письма",
  unknown: "Не определён",
};
export const entryPages = {
  home: "Главная",
  naglaz: "На глаз",
  circle: "Круг",
  colorfle: "Оттенок",
  pressure: "Жми",
  geo: "Где я?",
  route: "Маршрут дня",
  line: "Одной линией",
  flow: "Рой",
  malokto: "Мало кто",
  perception: "Приметь",
  race: "Гонки",
  brain: "Разминки",
  flash: "Вспышка",
  rotate: "Поворот",
  slide: "Передвинь",
  dispatch: "Диспетчер",
  guides: "Правила игр",
  leaderboard: "Рейтинг",
  account: "Кабинет",
  other: "Другое",
};
export type Channel = keyof typeof entryChannels;
export type Landing = keyof typeof entryPages;

export function parseEntry(value: unknown) {
  if (typeof value !== "string" || value.length > 50) return;
  const [channel, landing, viewport, engine, guide, extra] = value.split(".");
  if (
    extra !== undefined ||
    (engine !== undefined && (channel !== "search" || !["yandex", "google", "other", "unknown"].includes(engine))) ||
    (guide !== undefined && (landing !== "guides" || !["colorfle", "malokto", "naglaz"].includes(guide))) ||
    !Object.hasOwn(entryChannels, channel) ||
    !Object.hasOwn(entryPages, landing) ||
    !["compact", "wide"].includes(viewport)
  )
    return;
  return { channel: channel as Channel, landing: landing as Landing, viewport,
    ...(engine ? {engine} : {}), ...(guide ? {guide} : {}),
  };
}

function pageCode(url: URL): Landing {
  const path = url.pathname.replace(/\/index\.html$/, "/").replace(/^\/|\/$/g, "");
  if (!path) return "home";
  if (path === "geo" && url.searchParams.get("mode") === "daily") return "route";
  if (path === "swarm") return "flow";
  if (path === "one-line") return "line";
  if (path.startsWith("guides/")) return "guides";
  const game = path.replace(/^brain\//, "");
  return Object.hasOwn(entryPages, game) ? (game as Landing) : "other";
}

export function classifyEntry(href: string, referrer: string, nav = "navigate") {
  const url = new URL(href);
  const params = url.searchParams;
  const landing = pageCode(url);
  const medium = params.get("utm_medium")?.trim().toLowerCase();
  const source = params.get("utm_source")?.trim().toLowerCase();
  let channel: Channel = "unknown";
  // Internal transitions, restored tabs and redirects are not new acquisitions.
  if (
    nav !== "navigate" ||
    params.has("auth") ||
    params.has("saved") ||
    params.has("claim") ||
    params.has("mail") ||
    params.has("result")
  )
    return;
  let host = "";
  if (referrer) {
    try {
      host = new URL(referrer).hostname.toLowerCase();
    } catch {
      /* No usable referral host. */
    }
    if (host === url.hostname || /(^|\.)playne\.ru$/.test(host)) {
      // The public invitation is rendered outside the game app. This is the
      // first request capable of saving its channel, even on our own domain.
      if (!params.has("retry") && /^[A-Za-z0-9_-]{43}$/.test(params.get("challenge") ?? ""))
        return { channel: "challenge" as const, landing };
      return;
    }
  }
  if (
    params.get("yclid") ||
    params.get("gclid") ||
    /^(cpc|ppc|cpm|display|paid|paid_social|paid_search|cpa|context)$/.test(medium ?? "")
  )
    channel = "paid";
  else if (params.has("from_email") || medium === "email") channel = "email";
  else if (params.has("challenge") || /^(challenge|invite)$/.test(medium ?? "")) channel = "challenge";
  else if (/^(organic|search|seo)$/.test(medium ?? "")) channel = "search";
  else if (medium === "social" || /^(vk|telegram|tg|instagram|tiktok)$/.test(source ?? ""))
    channel = "social";
  else if (medium === "referral") channel = "referral";
  else if ([...params.keys()].some((k) => k.toLowerCase().startsWith("utm_")) || (referrer && !host))
    channel = "unknown";
  else if (
    /^((www|m|search|images)\.)?(yandex\.(ru|com|kz|by|uz|com\.tr)|ya\.ru|google\.(com|ru|kz|by|de|co\.uk)|bing\.com|duckduckgo\.com|go\.mail\.ru)$/.test(
      host,
    )
  )
    channel = "search";
  else if (
    /(^|\.)(vk\.(com|ru)|t\.me|telegram\.org|instagram\.com|ok\.ru|youtube\.com|tiktok\.com|facebook\.com)$/.test(
      host,
    )
  )
    channel = "social";
  else channel = host ? "referral" : "direct";
  return { channel, landing };
}

// Classify a search without forwarding a query, referrer or arbitrary path.
function searchCodes(href: string, referrer: string) {
  let engine = "unknown";
  try {
    const host = new URL(referrer).hostname.replace(/^(www|m|search|images)\./, "");
    if (/^(?:yandex\.(?:ru|com|kz|by|uz|com\.tr)|ya\.ru)$/.test(host)) engine = "yandex";
    else if (/^google\.(?:com|ru|kz|by|de|co\.uk)$/.test(host)) engine = "google";
    else if (["bing.com", "duckduckgo.com", "go.mail.ru"].includes(host)) engine = "other";
  } catch { /* an explicit organic medium can have no referrer */ }
  const guide = /^\/guides\/(colorfle|malokto|naglaz)\/(?:index\.html)?$/.exec(new URL(href).pathname)?.[1];
  return guide ? [engine, guide] : [engine];
}

export function entryHeaders(): Record<string, string> {
  try {
    const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    // Login and sharing code can clean location.search before React mounts.
    const entry = classifyEntry(nav?.name || location.href, document.referrer, nav?.type);
    if (entry)
      return {
        "X-Playne-Entry": [
          entry.channel,
          entry.landing,
          window.innerWidth <= 760 ? "compact" : "wide",
          ...(entry.channel === "search" ? searchCodes(nav?.name || location.href, document.referrer) : []),
        ].join("."),
      };
  } catch {
    /* Optional, including browsers with restricted performance APIs. */
  }
  return {};
}
