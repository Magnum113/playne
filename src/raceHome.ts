import { initMetrika, RACE_HOME_GOALS, reachGoalOnce } from "./analytics";
import { HOME_UUID, homeViewport, markLink, validVisit, type HomeVisit } from "./homeCard";

const MARK = "#race-home-";
const SWITCH = "#race-track-";
const RETURN = "playne:race-return";
type Run = { id?: string; home?: boolean };
type Stage = "ready" | "start" | "finish";

function capture(): HomeVisit | undefined {
  const url = new URL(location.href);
  const query = url.searchParams;
  const fresh = url.hash.startsWith(MARK);
  const switching = url.hash.startsWith(SWITCH);
  let visit: HomeVisit | undefined;
  if (url.pathname === "/race/" && !["challenge", "claim", "retry"].some(k => query.has(k))) {
    if (fresh && !url.search) {
      const id = url.hash.slice(MARK.length);
      if (HOME_UUID.test(id)) visit = { id, at: Date.now(), viewport: homeViewport() };
    } else if (switching && !query.has("auth")) {
      // Only an explicit switch of the track carries this visit across pages.
      const [id, at, viewport, extra] = url.hash.slice(SWITCH.length).split(".");
      const previous = { id, at: Number(at), viewport } as HomeVisit;
      if (extra === undefined && validVisit(previous)) visit = previous;
    } else if (!fresh && !switching && validVisit(history.state?.raceHome)) {
      visit = history.state.raceHome;
    } else if (query.has("auth")) {
      try {
        const previous = JSON.parse(sessionStorage.getItem(RETURN) ?? "null");
        if (validVisit(previous)) visit = previous;
      } catch { /* Optional, including during sign-in. */ }
    }
  }
  try { sessionStorage.removeItem(RETURN); } catch { /* Storage is optional. */ }
  if (fresh || switching || visit) {
    history.replaceState({ ...history.state, raceHome: visit }, "",
      url.pathname + url.search + (fresh || switching ? "" : url.hash));
  }
  return visit;
}

function progress(id: string, step: Stage, run?: string) {
  try {
    void fetch("/api/retention/race-progress", {
      method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, step, run }),
    }).catch(() => {});
  } catch { /* Tracking must never block the render loop. */ }
}

// Only imported by the integrated build. Replays, invitations, direct links
// and standalone copies of the game do not create a home visit.
export function raceHome(city: boolean) {
  let visit: HomeVisit | undefined;
  try { visit = capture(); } catch { return; }
  if (!visit) return;
  const { id, at, viewport } = visit;
  const params = {
    source: "home_card", viewport, track: city ? "city" : "snow",
    race_mode: new URL(location.href).searchParams.get("battle") === "1" ? "battle" : "classic",
  };
  try { initMetrika("race"); } catch { /* The server can count without the tag. */ }
  reachGoalOnce(RACE_HOME_GOALS.open, id, params);
  const active = () => validVisit(visit);
  const trackHash = () => active() ? SWITCH + id + "." + at + "." + viewport : "";
  const handoff = (e: MouseEvent) => {
    if (e.defaultPrevented || (e.type === "auxclick" ? e.button !== 1 : e.button !== 0) || !active()) return;
    const link = e.currentTarget as HTMLAnchorElement;
    if (link.id === "asphalt" || link.id === "snow" || link.id === "battleSwitch") {
      markLink(link, trackHash());
    } else if (link.pathname === "/api/auth/yandex/start") {
      try { sessionStorage.setItem(RETURN, JSON.stringify(visit)); } catch { /* Optional. */ }
    }
  };
  for (const name of ["asphalt", "snow", "battleSwitch", "profile", "boardAccount"]) {
    const link = document.getElementById(name);
    link?.addEventListener("click", handoff);
    link?.addEventListener("auxclick", handoff);
  }

  return {
    trackHash,
    headers: { "X-Playne-Race-Home": id + "." + viewport },
    ready(initial: Promise<unknown>) {
      if (!active()) return;
      reachGoalOnce(RACE_HOME_GOALS.ready, id, params);
      // The first leaderboard response establishes the guest cookie.
      void initial.then(() => progress(id, "ready"));
    },
    attempt() {
      if (!active()) return;
      let started = false, finished = false;
      function signal(step: "start" | "finish", attempt: Run) {
        reachGoalOnce(RACE_HOME_GOALS[step], id, params);
        // Keep the run that actually crossed the line, even on a quick restart.
        if (attempt.home && attempt.id) progress(id, step, attempt.id);
      }
      return {
        id,
        start(attempt: Run) {
          if (started) return;
          started = true;
          signal("start", attempt);
        },
        finish(attempt: Run) {
          if (!started || finished) return;
          finished = true;
          signal("finish", attempt);
        },
      };
    },
  };
}
