import { GRID_HOME_GOALS, reachGoalOnce } from "./analytics";
import { HOME_UUID as UUID, homeViewport as screenSize, validVisit as valid, type HomeVisit as Visit } from "./homeCard";
export { clickGridCard } from "./homeCard";

const LOGIN = "playne:grid-home-login";
const MARK = "#grid-home-";
let current: Visit | undefined;
let fresh = false;
const details = (viewport: string) => ({ mode: "grid", source: "home_card", viewport });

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
