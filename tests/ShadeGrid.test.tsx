// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RankedRun } from "../src/account";
import ShadeGrid, { type GridAnswer } from "../src/ShadeGrid";
import { ShadeGridExample } from "../src/ShadeCells";

vi.mock("../src/GameResult", () => ({ SaveResult: () => null }));
vi.mock("../src/GameResultLayout", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("../src/useGameViewport", () => ({ useGameViewport: () => undefined }));
vi.mock("../src/analytics", async (original) => ({
  ...(await original<typeof import("../src/analytics")>()),
  reachGoalOnce: vi.fn(),
}));

const answer: GridAnswer = {
  cell: 0,
  correct: 0,
  score: 90,
  color: "#cc8833",
  elapsedMs: 4000,
  timedOut: false,
};
const ranked = () => ({
  state: { status: "ready" },
  gridReady: vi.fn(async (index: number): Promise<{ cells: string[]; deadline: number } | { answers: GridAnswer[] }> => ({
    cells: Array.from({ length: (index + 2) ** 2 }, (_, i) => (i ? "#884411" : "#cc8833")),
    deadline: Date.now() + 10000,
  })),
  shadeAnswer: vi.fn(async () => answer as GridAnswer | null),
  shadeResults: vi.fn(() => undefined as undefined | { answer: GridAnswer }[]),
  showComparison: vi.fn(),
  comparisonToken: undefined as string | undefined,
});
let root: Root, box: HTMLDivElement;
let api: ReturnType<typeof ranked>;
let done: (score: number) => void;
const cells = () => Array.from(box.querySelectorAll<HTMLButtonElement>(".shade-grid-cell"));
async function show(n = 0) {
  await act(async () =>
    root.render(
      <ShadeGrid
        play={{ id: "test", answers: Array.from({ length: n }, () => answer), replay: false, best: 0 }}
        ranked={api as unknown as RankedRun}
        signed={false}
        onReplay={() => {}}
        onFinish={done}
      />,
    ),
  );
}
const advance = async (ms: number) => {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  api = ranked();
  done = vi.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("Shade grid interactions", () => {
  it("catches up with a more recent tab without submitting or scoring a second time", async () => {
    api.gridReady.mockResolvedValueOnce({ answers: [answer, answer] });
    await show();
    expect(api.gridReady.mock.calls.map(([i]) => i)).toEqual([0, 2]);
    expect(cells()).toHaveLength(16);
    expect(box.textContent).toContain("Раунд 3 из 5");
    expect(box.textContent).toContain("180 / 500");
    expect(api.shadeAnswer).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
  it("puts the answer marker on the last board before showing a friend's result", async () => {
    api.comparisonToken = "invite";
    await show(4);
    expect(cells()).toHaveLength(36);
    await act(async () => {
      cells()[0].click();
      cells()[2].click();
    });
    expect(api.shadeAnswer).toHaveBeenCalledExactlyOnceWith(4, { cell: 0 });
    expect(done).toHaveBeenCalledExactlyOnceWith(450);
    expect(cells()[0].textContent).toBe("✓");
    await advance(650);
    expect(api.showComparison).not.toHaveBeenCalled();
    await advance(350);
    expect(api.showComparison).toHaveBeenCalledTimes(1);
  });
  it("expires only once and holds the next board while hidden", async () => {
    const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    api.shadeAnswer.mockResolvedValueOnce({
      ...answer,
      cell: null,
      timedOut: true,
      score: 0,
      elapsedMs: 10000,
    });
    await show();
    visibility.mockReturnValue(true);
    await advance(10200);
    expect(api.shadeAnswer).toHaveBeenCalledExactlyOnceWith(0, { expired: true });
    expect(box.textContent).toContain("Время вышло");
    await advance(11000);
    expect(api.gridReady).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await advance(1900);
    expect(cells()).toHaveLength(9);
    expect(api.shadeAnswer).toHaveBeenCalledTimes(1);
  });
  it("resolves an acknowledged reconnect without accepting a new pick", async () => {
    api.shadeAnswer.mockResolvedValueOnce(null);
    await show();
    await act(async () => cells()[0].click());
    expect(box.textContent).toContain("Повторить");
    api.shadeResults.mockReturnValue([{ answer }]);
    await show();
    expect(box.textContent).not.toContain("Повторить");
    expect(cells()[0].textContent).toBe("✓");
    expect(api.shadeAnswer).toHaveBeenCalledTimes(1);
  });
  it("keeps the guide exercise independent, with keyboard focus and no answer leak", async () => {
    await act(async () => root.render(<ShadeGridExample />));
    expect(cells()).toHaveLength(9);
    expect(box.textContent).not.toContain("✓");
    cells()[2].focus();
    cells()[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(cells()[5]);
    await act(async () => cells()[1].click());
    expect(cells()[1].textContent).toEqual("×");
    expect(cells()[5].textContent).toEqual("✓");
    await act(async () => box.querySelector<HTMLButtonElement>(".text-button")!.click());
    expect(box.textContent).not.toContain("✓");
    expect(api.gridReady).not.toHaveBeenCalled();
  });
});
