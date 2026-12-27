// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/"}
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chooseResultTarget, isFlowMilestone } from "../src/resultTargets";
import { PLAY_GOALS } from "../src/analytics";
import {
  bindRecommendationRun,
  trackRecommendationClick,
  trackRecommendationCompletion,
  trackRecommendationShown,
} from "../src/resultRecommendation";

const ym = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  ym.mockClear();
  window.ym = ym;
});
afterEach(() => {
  delete window.ym;
  vi.useRealTimers();
});

it("attributes only the accepted destination run, and counts each step once", () => {
  trackRecommendationShown({ from: "geo" }, "private-geo-run");
  trackRecommendationShown({ from: "geo" }, "private-geo-run");
  trackRecommendationClick({ from: "geo" }, "private-geo-run", true);
  bindRecommendationRun("colorfle", "unrelated-color-run");
  bindRecommendationRun("naglaz", "private-first-size-run");
  bindRecommendationRun("naglaz", "private-second-size-run");
  trackRecommendationCompletion("naglaz", "private-second-size-run");
  expect(ym.mock.calls.map((call) => call[2])).toEqual([
    PLAY_GOALS.nextGameShown,
    PLAY_GOALS.nextGame,
    PLAY_GOALS.nextGameStarted,
  ]);
  trackRecommendationCompletion("naglaz", "private-first-size-run");
  trackRecommendationCompletion("naglaz", "private-first-size-run");
  expect(ym).toHaveBeenCalledTimes(4);
  expect(ym.mock.calls[3].slice(2)).toEqual([
    PLAY_GOALS.nextGameCompleted,
    { source: "result_card", from_game: "geo", game: "naglaz" },
  ]);
  expect(JSON.stringify(ym.mock.calls)).not.toContain("private-");
});

it("does not attribute a new-tab click or a completion outside the 24-hour window", () => {
  vi.useFakeTimers();
  trackRecommendationClick({ from: "naglaz" }, "new-tab", false);
  bindRecommendationRun("colorfle", "new-tab-color");
  trackRecommendationCompletion("colorfle", "new-tab-color");
  trackRecommendationClick({ from: "naglaz" }, "old-result", true);
  bindRecommendationRun("colorfle", "old-color");
  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  trackRecommendationCompletion("colorfle", "old-color");
  expect(ym.mock.calls.map((call) => call[2])).not.toContain(
    PLAY_GOALS.nextGameCompleted,
  );
});

it("measures both Colorfle cards separately and attributes the selected mode only", () => {
  const mode = { from: "colorfle", fromMode: "classic" } as const;
  const game = { from: "colorfle" } as const;
  trackRecommendationShown(mode, "shade-result");
  trackRecommendationShown(game, "shade-result");
  trackRecommendationShown(mode, "shade-result");
  trackRecommendationClick(mode, "shade-result", true);
  bindRecommendationRun("colorfle", "classic-replay", "classic");
  trackRecommendationCompletion("colorfle", "classic-replay", "classic");
  bindRecommendationRun("colorfle", "timed-run", "timed");
  trackRecommendationCompletion("colorfle", "timed-run", "timed");
  trackRecommendationClick(game, "shade-result", true);
  bindRecommendationRun("circle", "circle-result");
  trackRecommendationCompletion("circle", "circle-result");
  expect(ym.mock.calls.map((call) => call.slice(2))).toEqual([
    [PLAY_GOALS.nextGameShown, { source: "result_mode_card", presentation: "button", from_game: "colorfle", game: "colorfle", from_mode: "classic", mode: "timed" }],
    [PLAY_GOALS.nextGameShown, { source: "result_card", from_game: "colorfle", game: "circle" }],
    [PLAY_GOALS.nextGame, { source: "result_mode_card", presentation: "button", from_game: "colorfle", game: "colorfle", from_mode: "classic", mode: "timed" }],
    [PLAY_GOALS.nextGameStarted, { source: "result_mode_card", presentation: "button", from_game: "colorfle", game: "colorfle", from_mode: "classic", mode: "timed" }],
    [PLAY_GOALS.nextGameCompleted, { source: "result_mode_card", presentation: "button", from_game: "colorfle", game: "colorfle", from_mode: "classic", mode: "timed" }],
    [PLAY_GOALS.nextGame, { source: "result_card", from_game: "colorfle", game: "circle" }],
    [PLAY_GOALS.nextGameStarted, { source: "result_card", from_game: "colorfle", game: "circle" }],
    [PLAY_GOALS.nextGameCompleted, { source: "result_card", from_game: "colorfle", game: "circle" }],
  ]);
});

it.each([
  ["flow", "line"],
  ["circle", "pressure"],
] as const)("attributes a %s recommendation to the accepted %s result", (from, game) => {
  const offer = { from };
  const sourceRun = `${from}-result`;
  const nextRun = `${game}-run`;
  trackRecommendationShown(offer, sourceRun);
  trackRecommendationClick(offer, sourceRun, true);
  bindRecommendationRun(game, nextRun, "classic");
  trackRecommendationCompletion(game, nextRun, "classic");
  expect(ym.mock.calls.map((call) => call.slice(2))).toEqual(
    [PLAY_GOALS.nextGameShown, PLAY_GOALS.nextGame, PLAY_GOALS.nextGameStarted, PLAY_GOALS.nextGameCompleted]
      .map((goal) => [goal, { source: "result_card", from_game: from, game }]),
  );
});

it("keeps the replay separate from a personalised recommendation after zero", () => {
  const offer = { from: "pressure", target: "circle", scoreGroup: "zero", signed: false } as const;
  trackRecommendationClick(offer, "pressure-zero", true);
  bindRecommendationRun("pressure", "retry");
  trackRecommendationCompletion("pressure", "retry");
  bindRecommendationRun("naglaz", "old-target");
  bindRecommendationRun("circle", "first-circle");
  bindRecommendationRun("circle", "first-circle");
  trackRecommendationCompletion("circle", "first-circle");
  const events = [PLAY_GOALS.nextGameShown, PLAY_GOALS.nextGame, PLAY_GOALS.nextGameStarted, PLAY_GOALS.nextGameCompleted];
  expect(ym.mock.calls.map(call => call.slice(2))).toEqual(events.map(goal => [goal, {
    source: "result_card", from_game: "pressure", game: "circle", presentation: "card_v2",
    alternate: true, score_group: "zero", signed_in: false,
  }]));
});

it("avoids a second guest lock and never suggests the current game", () => {
  expect(chooseResultTarget("pressure", [], false)).toBe("naglaz");
  expect(chooseResultTarget("pressure", ["naglaz"], true)).toBe("colorfle");
  expect(chooseResultTarget("pressure", ["naglaz", "colorfle"], false)).toBe("circle");
  expect(chooseResultTarget("colorfle", [], true)).toBe("circle");
  expect(chooseResultTarget("naglaz", [], false)).toBe("colorfle");
  expect(chooseResultTarget("line", [], false)).toBe("flash");
  expect(chooseResultTarget("malokto", [], false)).toBe("perception");
  const played = ["naglaz", "colorfle", "circle", "flash", "line", "perception"];
  for (const other of ["geo", "rotate", "slide", "dispatch", "malokto", "flow"]) {
    expect(chooseResultTarget("pressure", played, false)).toBe(other);
    played.push(other);
  }
  expect(chooseResultTarget("pressure", played, false)).toBeNull();
  expect(chooseResultTarget("pressure", played, true)).toBe("naglaz");
});

it("recommends a different game after a swarm chapter or a daily board", () => {
  expect(isFlowMilestone("daily", "2026-12-27")).toBe(true);
  for (let n = 1; n <= 36; n++) expect(isFlowMilestone("level", String(n))).toBe([12, 24, 36].includes(n));
});
