import type { MouseEvent } from "react";
import { GRID_HOME_GOALS, reachGoal, reachGoalOnce } from "./analytics";

const LOGIN = "playne:grid-home-login";
const MARK = "#grid-home-";
const MAX_AGE = 30 * 60 * 1000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Visit = { id: string; at: number; viewport: "compact" | "wide" };
let current: Visit | undefined;
let fresh = false;

function valid(v?: Visit): v is Visit {
  return !!v && UUID.test(v.id) && ["compact", "wide"].includes(v.viewport) &&
    Number.isFinite(v.at) && v.at <= Date.now() && Date.now() - v.at < MAX_AGE;
}

const screenSize = () => window.innerWidth <= 760 ? "compact" : "wide";
const details = (viewport: string) => ({ mode: "grid", source: "home_card", viewport });

// Keep the canonical href for bookmarks and crawlers. A transient fragment
// travels with the actual activation, including opening a new tab. It contains
// only a random per-click nonce, removed before the page initializes Metrika.
export function clickGridCard(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || (event.type === "auxclick" ? event.button !== 1 : event.button !== 0)) return;
  const viewport = screenSize();
  reachGoal(GRID_HOME_GOALS.click, details(viewport));
  try {
    const link = event.currentTarget;
    const original = link.getAttribute("href") ?? link.href;
    const id = crypto.randomUUID();
    link.hash = MARK + id;
    window.setTimeout(() => {
      if (link.hash === MARK + id) link.setAttribute("href", original);
    }, 0);
    // Never hold the navigation for analytics. A successful landing can also
    // register the click if the browser drops or delays this request.
    void fetch("/api/retention/grid-home", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, viewport }),
    }).catch(() => {});
  } catch { /* The original link still works without analytics. */ }
}

function remember(visit?: Visit) {
  current = visit;
  try {
    const hash = location.hash.startsWith(MARK) ? "" : location.hash;
    history.replaceState({ ...history.state, gridHome: visit }, "", location.pathname + location.search + hash);
  } catch { /* In-memory attribution is enough to start the game. */ }
}

// Called once before the counter is initialized. Reloading the page may
// continue this visit but cannot produce a second open.
export function captureGridHome() {
  current = undefined;
  fresh = false;
  const url = new URL(location.href);
  const marker = url.hash.startsWith(MARK);
  const grid = url.pathname === "/colorfle/" && url.searchParams.get("mode") === "grid" &&
    !url.searchParams.has("challenge") && !url.searchParams.has("retry");
  try {
    if (marker) {
      const id = url.hash.slice(MARK.length);
      fresh = grid && UUID.test(id) && !url.searchParams.has("auth") && !url.searchParams.has("saved");
      remember(fresh ? { id, at: Date.now(), viewport: screenSize() } : undefined);
    } else if (grid && valid(history.state?.gridHome)) {
      current = history.state.gridHome;
    } else if (grid && url.searchParams.has("auth")) {
      const saved = JSON.parse(sessionStorage.getItem(LOGIN) ?? "null");
      if (valid(saved)) remember(saved);
    }
    sessionStorage.removeItem(LOGIN);
  } catch { /* Storage is optional, including on the way back from login. */ }
}

export function reportGridOpen() {
  if (fresh && current) reachGoalOnce(GRID_HOME_GOALS.open, current.id, details(current.viewport));
}

export function gridHomeHeaders(): Record<string, string> | undefined {
  if (valid(current)) return { "X-Playne-Grid-Home": current.id + "." + current.viewport };
}

export function saveGridLogin() {
  try {
    if (valid(current)) sessionStorage.setItem(LOGIN, JSON.stringify(current));
  } catch { /* Login must work in private browsing too. */ }
}

export function gridHomeVisit() {
  return valid(current) ? current.id : undefined;
}

export function leaveGridHome() {
  if (current) remember();
}
