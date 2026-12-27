import { GEO_GOALS, reachGoal, type MetrikaParams } from "./analytics";
import type { GeoMode } from "./geo";
import { loadingStages, type GeoDiagnostic, type GeoFlag, type GeoReason, type GeoRetry, type GeoStage } from "./geoDiagnostics";

type Player = "guest" | "account";
export const geoViewport = (): GeoDiagnostic["viewport"] =>
  window.matchMedia("(max-width: 750px), (max-width: 1000px) and (max-height: 520px)").matches ? "compact" : "wide";

function lengthBucket(ms: number) {
  return ms < 1000 ? "lt1" : ms < 3000 ? "1-3" : ms < 5000 ? "3-5" :
    ms < 10000 ? "5-10" : ms < 20000 ? "10-20" : ms < 60000 ? "20-60" : "60+";
}

export function startContext(mode: GeoMode, player: Player) {
  return { mode, player, viewport: geoViewport(), challenge: new URLSearchParams(location.search).has("challenge"), flow: "pano_v2" };
}

// One bounded snapshot per round, batched while playing. Every later snapshot
// contains the preceding milestones, so a dropped request need not break the funnel.
export function geoFunnel(id: string, index: number, mode: GeoMode, player: Player, resumed: boolean) {
  const started = performance.now();
  const elapsed = () => Math.min(86_400_000, Math.max(0, Math.round(performance.now() - started)));
  const steps = new Set<GeoStage>();
  const flags = new Set<GeoFlag>();
  const durations = new Map<GeoStage, number>();
  let entered = 0, longestStage: GeoStage | undefined, longestMs: number | undefined;
  const base = { ...startContext(mode, player), round: index + 1, resumed };
  const path = "/api/games/" + encodeURIComponent(id) + "/geo-steps";
  let stage: GeoStage = "sdk", problem: GeoStage | undefined, reason: GeoReason | undefined;
  let place: string | undefined;
  let load: number | undefined, tries = 0, closed = false, exited = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const params = () => ({ ...base, stage, attempt: Math.min(tries + 1, 6), wait: lengthBucket(elapsed()) });
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (closed) return;
    try {
      const row: GeoDiagnostic = { round: base.round, stage, steps: [...steps], flags: [...flags],
        reason, problem, place, load, longestStage, longestMs, viewport: base.viewport, elapsed: elapsed() };
      void fetch(path, { method: "POST", credentials: "same-origin", keepalive: true,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(row) }).catch(() => {});
    } catch { /* No effect on loading, scoring, or saving. */ }
  }
  function queue() {
    if (!closed && timer === undefined) timer = setTimeout(flush, 420);
  }
  const goals = {
    ready: GEO_GOALS.panoramaReady, look: GEO_GOALS.panoramaInteract,
    map: GEO_GOALS.mapUse, pin: GEO_GOALS.pinPlaced, submit: GEO_GOALS.answerSubmit,
  };
  function step(next: GeoStage, extra: MetrikaParams = {}) {
    if (closed) return;
    const fresh = !steps.has(next);
    if (!fresh && (next === "map" || next === "look" || next === "pin")) return;
    if (load === undefined && next !== stage) {
      const now = elapsed();
      if (loadingStages.includes(stage)) {
        const total = (durations.get(stage) ?? 0) + now - entered;
        durations.set(stage, total);
        if (total > (longestMs ?? -1)) {
          longestStage = stage;
          longestMs = total;
        }
      }
      entered = now;
    }
    stage = next;
    steps.add(next);
    if (next === "ready") {
      load ??= elapsed();
      if (tries > 0) flags.add("recovered");
    }
    if (fresh && Object.hasOwn(goals, next)) {
      reachGoal(goals[next as keyof typeof goals], {
        ...params(), ...extra,
        ...(next === "ready" ? {
          recovered: tries > 0, ...(reason ? { reason } : {}),
          ...(longestStage ? { longest_stage: longestStage, longest_wait: lengthBucket(longestMs!) } : {}),
        } : {}),
      });
    }
    queue();
  }
  function issue(kind: GeoRetry | "failed" | "pending", why: GeoReason, where = stage, placeId?: string) {
    if (closed) return;
    problem = where;
    reason = why;
    place = placeId;
    flags.add(kind);
    if (why === "offline") flags.add("offline");
    if (kind === "failed") {
      reachGoal(GEO_GOALS.loadError, { ...params(), stage: where, reason: why, hidden: document.hidden });
    } else if (kind !== "pending") {
      tries++;
      reachGoal(GEO_GOALS.loadRetry, { ...params(), stage: where, reason: why, kind });
    }
    flush();
  }
  function offline() { flags.add("offline"); queue(); }
  function visibility() {
    if (document.hidden) { flags.add("hidden"); flush(); }
    else if (!closed) queue();
  }
  function leave(e: PageTransitionEvent) {
    if (closed || exited || e.persisted) return;
    exited = true;
    flags.add("exit");
    reachGoal(GEO_GOALS.roundExit, { ...params(), failed: flags.has("failed"), offline: !navigator.onLine,
      ...(reason ? { reason } : {}) });
    flush();
  }
  function finish(advanced = false) {
    if (closed) return;
    if (advanced) flags.add("advanced");
    flush();
    closed = true;
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("offline", offline);
    document.removeEventListener("visibilitychange", visibility);
  }
  window.addEventListener("pagehide", leave);
  window.addEventListener("offline", offline);
  document.addEventListener("visibilitychange", visibility);
  step("sdk");
  return {
    step, issue, finish,
    manual() { issue("manual", reason ?? "other", problem); },
    get stage() { return stage; },
  };
}
export type GeoFunnel = ReturnType<typeof geoFunnel>;
