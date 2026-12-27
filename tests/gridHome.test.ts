// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";
import { GRID_HOME_GOALS } from "../src/analytics";
import {
  captureGridHome, clickGridCard, gridHomeHeaders, gridHomeVisit,
  leaveGridHome, reportGridOpen, saveGridLogin,
} from "../src/gridHome";

const path = "/colorfle/?mode=grid";
const action = (type = "click", button = 0, defaultPrevented = false) => {
  const link = document.createElement("a");
  link.href = path;
  clickGridCard({ type, currentTarget: link, button, defaultPrevented } as MouseEvent<HTMLAnchorElement>);
  return link;
};
function navigate(url: string) {
  history.replaceState(null, "", url);
  captureGridHome();
  reportGridOpen();
}

describe("grid card attribution", () => {
  const ym = vi.fn();
  const post = vi.fn().mockResolvedValue({});
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("ym", ym);
    vi.stubGlobal("fetch", post);
    navigate("/");
  });
  afterEach(() => {
    sessionStorage.clear();
    leaveGridHome();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("measures a card activation and removes its anonymous nonce before analytics, including on reload", () => {
    const link = action();
    expect(link.hash).toMatch(/^#grid-home-/);
    const id = link.hash.substring("#grid-home-".length);
    expect(post).toHaveBeenCalledWith("/api/retention/grid-home", expect.objectContaining({
      method: "POST", keepalive: true, body: JSON.stringify({ id, viewport: "wide" }),
    }));
    navigate(link.href);
    expect(location.pathname + location.search + location.hash).toBe(path);
    expect(gridHomeHeaders()).toEqual({ "X-Playne-Grid-Home": id + ".wide" });
    reportGridOpen();
    captureGridHome();
    reportGridOpen();
    expect(gridHomeVisit()).toBe(id);
    expect(ym.mock.calls.map(args => args[2])).toEqual([GRID_HOME_GOALS.click, GRID_HOME_GOALS.open]);
    expect(JSON.stringify(ym.mock.calls)).not.toContain(id);
    vi.runAllTimers();
    expect(link.getAttribute("href")).toBe(path);
    leaveGridHome();
    captureGridHome();
    expect(gridHomeVisit()).toBeUndefined();
  });

  it("restores a pending visit once on the Yandex return and expires it after 30 minutes", () => {
    navigate(action("auxclick", 1).href);
    const id = gridHomeVisit();
    expect(id).toBeTruthy();
    saveGridLogin();
    navigate(path + "&saved=previous&auth=success");
    expect(gridHomeVisit()).toBe(id);
    expect(ym).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(gridHomeHeaders()).toBeUndefined();
    navigate(path + "&auth=success");
    expect(gridHomeVisit()).toBeUndefined();
  });

  it("ignores direct navigation, cancelled clicks, context menus, other modes and private invitations", () => {
    action("auxclick", 2);
    action("click", 0, true);
    expect(post).not.toHaveBeenCalled();
    const marker = "#grid-home-" + crypto.randomUUID();
    for (const url of [path, path + "#grid-home-wrong", "/colorfle/?mode=classic" + marker,
      path + "&challenge=x" + marker, path + "&retry=x" + marker, path + "&saved=x" + marker]) {
      navigate(url);
      expect(gridHomeVisit()).toBeUndefined();
    }
    expect(ym).not.toHaveBeenCalled();
  });

  it("keeps the game link working when analytics and optional storage fail", () => {
    post.mockRejectedValueOnce(new Error("network unavailable"));
    ym.mockImplementationOnce(() => { throw Error("blocked"); });
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw Error("blocked"); });
    try {
      navigate(action().href);
      expect(location.pathname + location.search).toBe(path);
      expect(gridHomeVisit()).toBeTruthy();
    } finally {
      read.mockRestore();
    }
  });
});
