// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/pressure/"}
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PressureFeedback from "../src/PressureFeedback";
import {
  makePressLevel,
  judgePress,
  type PressEvent,
  type PressFamily,
} from "../src/pressure";
import {
  consumeReplayIntent,
  readReplayIntent,
  replayOrigin,
  requestReplay,
  trackReplay,
} from "../src/pressureReplay";

const id = "00000000-bbbb-4444-8111-ffffffffffff",
  next = "11111111-bbbb-4444-8111-ffffffffffff";
const reason = "Одно нажатие оказалось лишним.";
const trace = { events: [{ type: "down" as const, at: 400 }], elapsed: 400 };
function feedback(
  family: PressFamily,
  events: PressEvent[],
  elapsed: number,
  score = 0,
) {
  const level = makePressLevel(family, score, () => 0);
  const verdict = judgePress(level, events, elapsed);
  expect(verdict.status).toEqual("failure");
  const section = document.createElement("section");
  section.innerHTML = renderToStaticMarkup(
    <PressureFeedback
      review={{
        level,
        events,
        reason: verdict.reason!,
        score,
        best: score + 3,
      }}
    />,
  );
  return section;
}
describe("Pressure result feedback", () => {
  it("counts the losing down event and explains the sum", () => {
    const result = feedback(
      "sum",
      [
        { type: "down", at: 100 },
        { type: "up", at: 130 },
        { type: "down", at: 160 },
        { type: "up", at: 190 },
        { type: "down", at: 250 },
      ],
      250,
    );
    expect(result.querySelector("h2")?.textContent).toBe("Одно лишнее нажатие");
    expect(result.textContent).toContain("1 + 1 = 2.");
    expect(result.textContent).toContain("Ты нажал 3 раза");
    expect(result.querySelectorAll(".hit")).toHaveLength(2);
    expect(result.querySelectorAll(".extra")).toHaveLength(1);
  });
  it("shows blanks at timeout and distinguishes a missing release", () => {
    const timeout = feedback(
      "sum",
      [
        { type: "down", at: 100 },
        { type: "up", at: 200 },
      ],
      8000,
    );
    expect(timeout.querySelectorAll(".miss")).toHaveLength(1);
    expect(timeout.textContent).toContain("Время вышло");
    expect(timeout.textContent).toContain("1 из 2");
    const held = feedback(
      "tap",
      [
        { type: "down", at: 100 },
        { type: "up", at: 8010 },
      ],
      8010,
    );
    expect(held.textContent).toContain("отпускай");
    expect(held.querySelector(".hit")).toBeNull();
  });
  it("shows actual wait time and preserves a nonzero score as title", () => {
    const zero = feedback("restraint", trace.events, 400);
    expect(zero.querySelector("h2")?.textContent).toBe("Нужно было подождать");
    expect(zero.textContent).toContain("0,4 с");
    expect(zero.textContent).toContain("4 с");
    expect(
      zero.querySelector<HTMLElement>(".press-wait-track span")?.style.width,
    ).toBe("10%");
    const positive = feedback("restraint", trace.events, 400, 2);
    expect(positive.querySelector("h2")?.textContent).toBe("2 очка");
    expect(positive.querySelector("h3")?.textContent).toContain("подождать");
  });
});

describe("Pressure replay signals and return intent", () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  beforeEach(() => {
    window.ym = vi.fn<(...args: unknown[]) => void>();
    vi.stubGlobal("fetch", send);
    sessionStorage.clear();
    history.replaceState(null, "", "/pressure/");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.ym;
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.useRealTimers();
    sessionStorage.clear();
  });
  it("deduplicates goals, keeps game ids and trace data out of Metrika, and binds completion to the source", () => {
    const o = replayOrigin(id, 0, "tap", reason, false);
    trackReplay("view", o);
    trackReplay("view", o);
    requestReplay(o, trace);
    trackReplay("login", o);
    trackReplay("start", o, next);
    trackReplay("complete", o, undefined, 3);
    const calls = vi.mocked(window.ym!).mock.calls;
    expect(calls.map((c) => c[2])).toEqual([
      "pressure_result_view",
      "pressure_replay_click",
      "pressure_replay_login",
      "pressure_replay_start",
      "pressure_replay_complete",
    ]);
    expect(calls.at(-1)?.[3]).toMatchObject({
      score_group: "zero",
      player: "guest",
      score: 0,
      replay_score: 3,
      improved: true,
      mistake: "extra",
    });
    for (const privateValue of [id, next, "events", "?saved=", reason])
      expect(JSON.stringify(calls)).not.toContain(privateValue);
    expect(send.mock.calls.at(-1)?.[0]).toBe(
      `/api/games/${id}/pressure-result`,
    );
    expect(send.mock.calls.at(-1)?.[1]).toMatchObject({
      method: "POST",
      keepalive: true,
    });
    expect(JSON.parse(send.mock.calls.at(-1)![1].body)).toMatchObject({
      step: "start",
      nextId: next,
    });
  });
  it("requires a fresh, matching one-shot return and ignores challenges, direct visits and old links", () => {
    vi.useFakeTimers();
    const o = replayOrigin(
      id,
      0,
      "restraint",
      "Здесь нажимать не нужно.",
      false,
    );
    const url = `/pressure/?saved=${id}&auth=success`;
    history.replaceState(null, "", url);
    expect(readReplayIntent()).toBeNull();
    requestReplay(o, trace);
    for (const other of [
      "/pressure/",
      "/pressure/?saved=" + id,
      url.replace(id, next),
      url + "&challenge=x",
      url + "&retry=x",
    ]) {
      history.replaceState(null, "", other);
      expect(readReplayIntent()).toBeNull();
    }
    history.replaceState(null, "", url.replace("success", "cancelled"));
    expect(readReplayIntent()).toMatchObject({ success: false });
    history.replaceState(null, "", url);
    expect(readReplayIntent()).toMatchObject({ success: true, origin: o });
    expect(consumeReplayIntent(next)).toBe(false);
    expect(consumeReplayIntent(id)).toBe(true);
    expect(consumeReplayIntent(id)).toBe(false);
    requestReplay(o, trace);
    vi.advanceTimersByTime(16 * 60000);
    expect(readReplayIntent()).toBeNull();
    expect(consumeReplayIntent(id)).toBe(false);
  });
  it("keeps sign-in available if storage or reporting is blocked", () => {
    const o = replayOrigin(next, 5, "sum", "Время вышло.", false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw Error("blocked");
    });
    send.mockImplementationOnce(() => {
      throw Error("blocked");
    });
    expect(() => requestReplay(o, trace)).not.toThrow();
    expect(readReplayIntent()).toBeNull();
    expect(vi.mocked(window.ym!).mock.calls[0][3]).toMatchObject({
      score_group: "positive",
      mistake: "timeout",
    });
  });
});
