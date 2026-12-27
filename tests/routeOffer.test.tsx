// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/colorfle/"}
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import RouteOffer, { RouteCard } from "../src/RouteOffer";
import { GEO_DAILY_URL } from "../src/geoDaily";
import { ROUTE_TEST_GOALS } from "../src/analytics";

const get = vi.hoisted(() => vi.fn());
vi.mock("../src/account", () => ({ api: get }));
let box: HTMLDivElement, root: Root;
const ym = vi.fn(),
  post = vi.fn();
let intersection: (ratio: number) => void;
let hidden: boolean;
const offer = (action: string) => ({
  offer: { day: "2026-12-27", game: "colorfle", arm: action === "control" ? "A" : "B", action },
});
const render = async (id?: string) => {
  await act(async () =>
    root.render(
      <StrictMode>
        <RouteOffer runId={id} />
      </StrictMode>,
    ),
  );
  await act(async () => vi.advanceTimersByTimeAsync(35));
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-27T20:59:58Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", post.mockResolvedValue(new Response()));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        intersection = (ratio) => cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  window.ym = ym;
  sessionStorage.clear();
  box = document.createElement("div");
  box.addEventListener("click", (event) => event.preventDefault());
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  delete window.ym;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("leaves the result alone when absent, offline, not enrolled, or previewing", async () => {
  await render();
  await act(async () => root.render(<RouteCard action="start" />));
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce({ offer: null }).mockRejectedValueOnce(new Error("offline"));
  await render("unassigned");
  await render("offline");
  expect(get).toHaveBeenCalledTimes(2);
  expect(box.childElementCount).toBe(0);
  expect(ym).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it("reports a result in both arms, then one real impression and a keepalive click only in B", async () => {
  get.mockResolvedValueOnce(offer("control")).mockResolvedValueOnce(offer("start"));
  await render("private-a");
  expect(box.childElementCount).toBe(0);
  expect(ym.mock.calls[0][3]).toMatchObject({ variant: "A", action: "control" });
  await render("private-b");
  expect(get).toHaveBeenCalledTimes(2);
  const link = box.querySelector("a")!;
  expect(link.getAttribute("href")).toBe(GEO_DAILY_URL);
  intersection(0.49);
  hidden = true;
  intersection(0.8);
  expect(post).toHaveBeenCalledTimes(2);
  hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(post).toHaveBeenCalledTimes(3);
  link.click();
  expect(ym.mock.calls.map((a) => a[2])).toEqual([
    ROUTE_TEST_GOALS.result,
    ROUTE_TEST_GOALS.result,
    ROUTE_TEST_GOALS.view,
    ROUTE_TEST_GOALS.click,
  ]);
  expect(post.mock.calls.map((a) => JSON.parse(a[1].body).step)).toEqual([
    "result",
    "result",
    "view",
    "click",
  ]);
  expect(post.mock.calls[3][1].keepalive).toBe(true);
  expect(JSON.stringify(ym.mock.calls)).not.toContain("private-");
  await render("private-b");
  expect(get).toHaveBeenCalledTimes(2);
});

it("resumes a route, never links to a replay, and retires the card at midnight", async () => {
  get.mockResolvedValueOnce(offer("continue")).mockResolvedValueOnce(offer("tomorrow"));
  await render("resume");
  expect(box.querySelector("a")!.textContent).toContain("Продолжить маршрут");
  await render("done");
  expect(box.textContent).toContain("Завтра");
  expect(box.querySelector("a")).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(box.childElementCount).toBe(0);
});
