// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";
import { RACE_HOME_GOALS } from "../src/analytics";
import { clickRaceCard } from "../src/homeCard";
import { raceHome } from "../src/raceHome";

function activate(button = 0, defaultPrevented = false) {
  const link = document.createElement("a");
  link.href = "/race/";
  clickRaceCard({
    type: button ? "auxclick" : "click", currentTarget: link, button, defaultPrevented,
  } as MouseEvent<HTMLAnchorElement>);
  return link;
}

function enter(path: string) {
  history.replaceState(null, "", path);
  document.body.innerHTML = '<a id="snow" href="?mode=snow"></a><a id="battleSwitch" href="?battle=1"></a><a id="profile" href="/api/auth/yandex/start"></a>';
  return raceHome(!path.includes("mode=snow"));
}

describe("race card attribution", () => {
  const ym = vi.fn();
  const post = vi.fn().mockResolvedValue({});
  const goals = () => ym.mock.calls.filter(call => call[1] === "reachGoal").map(call => call[2]);
  const steps = () => post.mock.calls.map(call => JSON.parse(call[1].body).step || "click");
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("ym", ym);
    vi.stubGlobal("fetch", post);
    history.replaceState(null, "", "/");
  });
  afterEach(() => {
    vi.runAllTimers();
    document.body.replaceChildren();
    sessionStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("counts green and finish once per player path, including a restart and a save retry", async () => {
    const link = activate();
    const id = link.hash.substring("#race-home-".length);
    expect(id).toHaveLength(36);
    expect(post).toHaveBeenCalledWith("/api/retention/race-home", expect.objectContaining({ keepalive: true }));
    const landing = enter(link.href)!;
    expect(landing.headers).toEqual({ "X-Playne-Race-Home": id + ".wide" });
    expect(location.href).toBe("https://playne.ru/race/");
    landing.ready(Promise.resolve());
    await Promise.resolve();
    const run = { home: true, id: crypto.randomUUID() };
    const countdown = landing.attempt()!;
    countdown.finish(run);
    expect(steps()).toEqual(["click", "ready"]);
    const attempt = landing.attempt()!;
    attempt.start(run);
    attempt.start(run);
    const retry = landing.attempt()!;
    const next = { home: true, id: crypto.randomUUID() };
    retry.start(next);
    retry.finish(next);
    retry.finish(next);
    expect(steps()).toEqual(["click", "ready", "start", "start", "finish"]);
    expect(JSON.parse(post.mock.calls.at(-1)![1].body).run).toBe(next.id);
    expect(goals()).toEqual(Object.values(RACE_HOME_GOALS));
    expect(ym.mock.calls.find(c => c[1] === "init")?.[2]).toMatchObject({
      url: "https://playne.ru/race/", webvisor: false, trackLinks: false, clickmap: false,
    });
    for (const token of [id, run.id, next.id]) expect(JSON.stringify(ym.mock.calls)).not.toContain(token);
    vi.runAllTimers();
    expect(link.getAttribute("href")).toBe("/race/");
  });

  it("preserves one activation through reload, mode selection and login without tagging a later direct visit", async () => {
    const first = enter(activate(1).href)!;
    first.ready(Promise.resolve());
    expect(raceHome(true)?.headers).toEqual(first.headers);
    const snow = document.querySelector<HTMLAnchorElement>("#snow")!;
    // Inspect the URL after the handler has run, without navigating happy-dom.
    snow.addEventListener("click", e => e.preventDefault());
    snow.click();
    expect(snow.hash).toContain("#race-track-");
    const switched = enter(snow.href)!;
    expect(location.href).toBe("https://playne.ru/race/?mode=snow");
    expect(switched.headers).toEqual(first.headers);
    switched.ready(Promise.resolve());
    const profile = document.querySelector<HTMLAnchorElement>("#profile")!;
    profile.addEventListener("click", e => e.preventDefault());
    profile.click();
    const signed = enter("/race/?mode=snow&auth=success")!;
    expect(signed.headers).toEqual(first.headers);
    signed.attempt()!.start({ home: true, id: crypto.randomUUID() });
    expect(goals()).toEqual(["race_home_click", "race_home_open", "race_home_ready", "race_home_start"]);
    expect(ym.mock.calls.at(-1)?.[3]).toMatchObject({ track: "snow", source: "home_card" });
    expect(enter("/race/?mode=snow&auth=success")).toBeUndefined();
    expect(enter("/race/")).toBeUndefined();
    await Promise.resolve();
  });

  it("keeps the home activation through the battle switch and reports the mode actually played", () => {
    const first = enter(activate().href)!;
    const battle = document.querySelector<HTMLAnchorElement>("#battleSwitch")!;
    battle.addEventListener("click", e => e.preventDefault());
    battle.click();
    expect(battle.hash).toContain("#race-track-");
    const switched = enter(battle.href)!;
    expect(switched.headers).toEqual(first.headers);
    expect(location.href).toBe("https://playne.ru/race/?battle=1");
    const run = { home: true, id: crypto.randomUUID() };
    const attempt = switched.attempt()!;
    attempt.start(run);
    attempt.finish(run);
    expect(goals()).toEqual(["race_home_click", "race_home_open", "race_home_start", "race_home_finish"]);
    for (const goal of ["race_home_start", "race_home_finish"]) {
      expect(ym.mock.calls.find(c => c[2] === goal)?.[3]).toMatchObject({ race_mode: "battle", track: "city" });
    }
  });

  it("allows an ongoing race to finish after the window, but no new attempt", () => {
    const visit = enter(activate().href)!;
    const run = { id: crypto.randomUUID(), home: true };
    const started = visit.attempt()!;
    started.start(run);
    vi.advanceTimersByTime(30 * 60 * 1000);
    started.finish(run);
    expect(visit.attempt()).toBeUndefined();
    expect(raceHome(true)).toBeUndefined();
    expect(steps()).toEqual(["click", "start", "finish"]);
  });

  it("ignores direct, shared, claimed and invalid links and cancelled activations", () => {
    activate(2);
    activate(0, true);
    const marker = "#race-home-" + crypto.randomUUID();
    for (const path of ["/race/", "/race/?mode=snow", "/race/#leaders", "/race/?challenge=a" + marker,
      "/race/?claim=b" + marker, "/race/?ghost=a" + marker, "/race/#race-home-bad", "/design-system/" + marker]) {
      expect(enter(path)).toBeUndefined();
    }
    expect(goals()).toEqual([]);
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps analytics optional and never attaches an unrelated run", async () => {
    ym.mockImplementation(() => { throw Error("blocked"); });
    post.mockRejectedValueOnce(Error("offline"));
    const landing = enter(activate().href)!;
    landing.ready(Promise.resolve(null));
    await Promise.resolve();
    const run = { id: crypto.randomUUID() };
    const attempt = landing.attempt()!;
    attempt.start(run);
    attempt.finish(run);
    expect(steps()).toEqual(["click", "ready"]);
    ym.mockReset();
  });
});
