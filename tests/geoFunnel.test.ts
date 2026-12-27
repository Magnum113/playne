// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/geo/?challenge=hidden-challenge"}
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { geoFunnel } from "../src/geoFunnel";
import { geoReason } from "../src/geoDiagnostics";
import { GEO_GOALS } from "../src/analytics";

const send = vi.fn(async (_url: string, _args: RequestInit) => new Response(null, { status: 204 }));
const goal = vi.fn();
const row = () => JSON.parse(send.mock.calls.at(-1)![1].body as string);
let trace: ReturnType<typeof geoFunnel>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", send);
  window.ym = goal;
  trace = geoFunnel("private-run", 1, "timed", "guest", false);
});
afterEach(() => {
  trace.finish();
  delete window.ym;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("deduplicates first interactions per round, batches milestones and leaves IDs out of Metrika", async () => {
  trace.step("search");
  trace.step("verify");
  trace.step("display");
  trace.step("paint");
  trace.step("ready");
  trace.step("look");
  trace.step("look");
  trace.step("map");
  trace.step("pin");
  trace.step("map");
  trace.step("pin");
  trace.step("submit", { timed_out: false });
  expect(send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(500);
  expect(send).toHaveBeenCalledTimes(1);
  expect(row()).toMatchObject({ stage: "submit", round: 2, steps: [
    "sdk","search","verify","display","paint","ready","look","map","pin","submit",
  ] });
  expect(goal.mock.calls.map(args => args[2])).toEqual([
    GEO_GOALS.panoramaReady, GEO_GOALS.panoramaInteract, GEO_GOALS.mapUse,
    GEO_GOALS.pinPlaced, GEO_GOALS.answerSubmit,
  ]);
  expect(goal.mock.calls[0][3]).toMatchObject({ flow: "pano_v2", round: 2, player: "guest", mode: "timed" });
  expect(JSON.stringify(goal.mock.calls)).not.toMatch(/hidden-challenge|private-run/);
  trace.finish(true);
  expect(row().flags).toEqual(["advanced"]);
});

it("separates a hidden page, a cached page and an exit, without duplicate events", () => {
  const hide = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted }));
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(row().flags).toEqual(["hidden"]);
  hide(true);
  expect(goal).not.toHaveBeenCalled();
  hide(false);
  hide(false);
  expect(goal).toHaveBeenCalledTimes(1);
  expect(goal.mock.calls[0][2]).toBe(GEO_GOALS.roundExit);
  expect(row().flags).toEqual(["hidden", "exit"]);
  expect(send.mock.calls.at(-1)?.[1].keepalive).toBe(true);
});

it("marks a separate error, automatic recovery and first readiness even if analytics was offline", () => {
  send.mockRejectedValueOnce(new Error("network"));
  trace.issue("failed", "offline");
  trace.issue("auto", "offline");
  trace.step("ready");
  trace.finish();
  expect(row().flags).toEqual(["failed", "offline", "auto", "recovered"]);
  expect(goal.mock.calls.map(call => call[2])).toEqual(["geo_load_error","geo_load_retry","geo_panorama_ready"]);
  expect(goal.mock.calls[2][3]).toMatchObject({ recovered: true, reason: "offline", attempt: 2 });
});

it("retains the longest load stage across retries without including time spent guessing", async () => {
  const clock = vi.spyOn(performance, "now");
  const start = performance.now();
  clock.mockReturnValue(start + 300);
  trace.step("search");
  clock.mockReturnValue(start + 3400);
  trace.step("verify");
  clock.mockReturnValue(start + 3700);
  trace.step("paint");
  clock.mockReturnValue(start + 5800);
  trace.issue("auto", "tiles_failed");
  trace.step("search");
  clock.mockReturnValue(start + 6200);
  trace.step("paint");
  clock.mockReturnValue(start + 8400);
  trace.step("ready");
  clock.mockReturnValue(start + 60900);
  trace.step("pin");
  trace.finish();
  expect(row()).toMatchObject({ longestStage: "paint", longestMs: 4300 });
  expect(goal.mock.calls.find(args => args[2] === "geo_panorama_ready")?.[3])
    .toMatchObject({ longest_stage: "paint", longest_wait: "3-5" });
});

it("never sends raw exceptions, a place key or an answer to Metrika", () => {
  trace.issue("replacement", "no_coverage", "search", "catalog-key");
  trace.issue("failed", geoReason(new Error("private-error")));
  expect(JSON.stringify(goal.mock.calls)).not.toMatch(/catalog-key|private-error/);
  expect(row().reason).toBe("other");
});

it("does not report a successful recovery for a reload that never finished", () => {
  trace.step("ready");
  trace.issue("manual", "render_lost", "paint");
  trace.issue("failed", "tiles_failed", "paint");
  trace.finish();
  expect(row().flags).not.toContain("recovered");
  expect(row()).toMatchObject({ reason: "tiles_failed", problem: "paint" });
});
