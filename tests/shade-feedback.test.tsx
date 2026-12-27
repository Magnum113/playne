// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/colorfle/"}
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { SHADE_GOALS } from "../src/analytics";
import { newShadeSession, type ShadeSession } from "../src/colorfle";
import { shadeFeedback } from "../src/ShadeFeedback";
import { useShadeFunnel } from "../src/shadeFunnel";

it("describes the main difference, respecting hue wraparound, grey and expiry", () => {
  const target = { h: 359, s: 86, v: 74 };
  const guess = { choice: { ...target, h: 1, v: 45 }, score: 53 };
  expect(shadeFeedback(target, guess)).toContain("темнее");
  expect(shadeFeedback(target, { choice: { ...target, h: 144 }, score: 5 })).toContain("тон");
  expect(shadeFeedback(target, { choice: { ...target, s: 52 }, score: 65 })).toContain("вправо");
  expect(shadeFeedback({ ...target, s: 0 }, guess)).toContain("серого");
  expect(shadeFeedback(target, { ...guess, score: 100 })).toContain("Точное");
  expect(shadeFeedback(target, { ...guess, timedOut: true })).toContain("последний");
  expect(shadeFeedback(target, { ...guess, timedOut: true, noChoice: true, score: 0 })).toContain("0 очков");
});

afterEach(() => {
  delete window.ym;
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("tracks only a usable palette, two distinct inputs, review and a separate final view", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const ym = vi.fn();
  window.ym = ym;
  const root = createRoot(document.createElement("div"));
  let state: ShadeSession = {
    ...newShadeSession(undefined, Math.random, "timed"),
    rankedId: "private-shade-id",
    started: true,
  };
  let funnel!: ReturnType<typeof useShadeFunnel>;
  function Probe({ phase, error }: { phase: "picking" | "reveal" | "finished"; error: boolean }) {
    funnel = useShadeFunnel(state, phase, false, "active", error);
    return null;
  }
  const render = (phase: "picking" | "reveal" | "finished", error = false) =>
    act(() => root.render(<Probe phase={phase} error={error} />));
  const leave = () => window.dispatchEvent(new Event("pagehide"));
  const events = (name: string) => ym.mock.calls.filter((call) => call[2] === name).map((call) => call[3]);
  try {
    render("picking", true);
    funnel.select("hue", "touch");
    expect(events(SHADE_GOALS.problem)).toMatchObject([{ stage: "timer", round_number: 1 }]);
    expect(events(SHADE_GOALS.roundStart)).toHaveLength(0);
    expect(events(SHADE_GOALS.control)).toHaveLength(0);
    state = { ...state, deadline: Date.now() + 30000 };
    render("picking");
    render("picking");
    funnel.select("hue", "touch");
    funnel.select("hue", "touch");
    funnel.select("field", "keyboard");
    funnel.select("field", "mouse");
    expect(events(SHADE_GOALS.roundStart)).toHaveLength(1);
    expect(events(SHADE_GOALS.control)).toMatchObject([
      { order: 1, input: "touch", control: "hue" },
      { order: 2, input: "keyboard", control: "field" },
    ]);
    expect(funnel.complete()).toMatchObject({ first_control: "hue", controls: "both" });
    leave();
    leave();
    const answer = { choice: state.draft, score: 40 };
    state = { ...state, answers: [answer] };
    render("reveal");
    leave();
    funnel.advance();
    funnel.advance();
    expect(events(SHADE_GOALS.advance)).toMatchObject([{ destination: "round", score: 40 }]);
    expect(events(SHADE_GOALS.leave)).toMatchObject([
      { phase: "picking", controls: "both" },
      { phase: "reveal", controls: "both" },
    ]);
    state = { ...state, answers: Array(5).fill(answer), round: 4 };
    render("reveal");
    expect(events(SHADE_GOALS.resultView)).toHaveLength(0);
    funnel.advance();
    expect(events(SHADE_GOALS.advance)[1]).toMatchObject({ destination: "result", round_number: 5 });
    state = { ...state, round: 5 };
    render("finished");
    leave();
    expect(events(SHADE_GOALS.leave)).toHaveLength(2);
    expect(events(SHADE_GOALS.resultView)).toMatchObject([{ score: 200, round_number: 5 }]);
    expect(JSON.stringify(ym.mock.calls)).not.toContain("private-shade-id");
  } finally {
    act(() => root.unmount());
  }
});
