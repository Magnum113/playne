import { useEffect, useRef } from "react";
import { reachGoalOnce, SHADE_GOALS } from "./analytics";
import { ROUND_COUNT, shadePhase, shadeTotal, type ShadeSession } from "./colorfle";

export type ShadeControl = "field" | "hue";
export type ShadeInput = "keyboard" | "touch" | "mouse" | "pen" | "other";
export function controlKind(value: string): ShadeInput {
  return value === "keyboard" || value === "touch" || value === "mouse" || value === "pen" ? value : "other";
}

type Phase = ReturnType<typeof shadePhase>;
type Step = { key: string; first?: ShadeControl; both?: boolean; start: number; reveal?: number };

function elapsed(since: number) {
  return Math.min(3600, Math.max(0, Math.round((performance.now() - since) / 1000)));
}

export function useShadeFunnel(
  state: ShadeSession,
  phase: Phase,
  signed: boolean,
  status: string,
  timerError: boolean,
) {
  const mode = state.mode ?? "classic";
  const round = state.round;
  const id = state.rankedId;
  const key = id + ":" + round;
  const ready = mode !== "timed" || !!state.deadline;
  const step = useRef<Step>({ key: "", start: 0 });

  function context() {
    return {
      signed_in: signed,
      viewport: window.innerWidth <= 760 ? "compact" : "wide",
      version: "palette_v2",
    };
  }
  function params() {
    return { ...context(), mode, round_number: Math.min(round + 1, ROUND_COUNT) };
  }
  function controls() {
    const s = step.current;
    return s.key !== key || !s.first ? "none" : s.both ? "both" : s.first;
  }

  useEffect(() => {
    if (!id || phase === "welcome") return;
    if (step.current.key !== key) step.current = { key, start: performance.now() };
    if (phase === "picking" && ready) {
      step.current.start = performance.now();
      reachGoalOnce(SHADE_GOALS.roundStart, key, params());
    }
    if (phase === "reveal" && step.current.reveal === undefined) step.current.reveal = performance.now();
    if (phase === "finished") {
      reachGoalOnce(SHADE_GOALS.resultView, id, { ...params(), score: shadeTotal(state) });
      return;
    }
    const stage = phase === "reveal" ? phase : ready ? "picking" : "waiting";
    const leave = () =>
      reachGoalOnce(SHADE_GOALS.leave, key + ":" + stage, {
        ...params(),
        phase: stage,
        controls: controls(),
        seconds: elapsed(step.current.reveal ?? step.current.start),
      });
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [key, phase, ready, signed]);

  useEffect(() => {
    if (!timerError && status !== "error" && status !== "save-error") return;
    const stage = timerError ? "timer" : phase === "welcome" ? "start" : "sync";
    reachGoalOnce(SHADE_GOALS.problem, (id ? key : "start") + ":" + stage, { ...params(), stage });
  }, [key, timerError, status]);

  return {
    context,
    select(control: ShadeControl, input: ShadeInput) {
      if (!id || phase !== "picking" || !ready) return;
      const s = step.current;
      if (s.first === control || s.both) return;
      if (s.first) s.both = true;
      else s.first = control;
      reachGoalOnce(SHADE_GOALS.control, key + ":" + control, {
        ...params(),
        control,
        input,
        order: s.both ? 2 : 1,
        seconds: elapsed(s.start),
      });
    },
    complete() {
      return {
        ...params(),
        controls: controls(),
        first_control: step.current.first ?? "none",
        seconds: elapsed(step.current.start),
      };
    },
    advance() {
      if (phase !== "reveal" || !id) return;
      reachGoalOnce(SHADE_GOALS.advance, key, {
        ...params(),
        score: state.answers[round].score,
        destination: shadePhase(state) === "finished" ? "result" : "round",
        seconds: elapsed(step.current.reveal ?? performance.now()),
      });
    },
  };
}
