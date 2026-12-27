// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://playne.ru/"}
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YandexLogin } from "../src/EmailPreferences";
import { AuthProvider } from "../src/account";
import { ACCOUNT_GOALS, METRIKA_COUNTER_ID } from "../src/analytics";

let root: Root, box: HTMLDivElement;
const user = { id: "confirmed-user", nickname: "Игрок" };
const ym = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/account/");
  window.ym = ym;
  ym.mockReset();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  delete window.ym;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function mount(signedIn = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ user: signedIn ? user : null, trials: {} }),
        ),
    ),
  );
  await act(async () =>
    root.render(
      <StrictMode>
        <AuthProvider>
          <p>Playne</p>
        </AuthProvider>
      </StrictMode>,
    ),
  );
}
const successes = () =>
  ym.mock.calls.filter((call) => call[2] === ACCOUNT_GOALS.loginSuccess);
describe("successful Yandex authentication analytics", () => {
  it.each([
    "/account/",
    "/naglaz/",
    "/circle/",
    "/colorfle/",
    "/geo/",
    "/pressure/",
  ])("reports exactly one confirmed login on %s", async (path) => {
    window.history.replaceState(
      null,
      "",
      `${path}?mode=timed&auth=success#game`,
    );
    await mount();
    expect(successes()).toEqual([
      [
        METRIKA_COUNTER_ID,
        "reachGoal",
        "account_yandex_login_success",
        { provider: "yandex" },
      ],
    ]);
    expect(window.location.search).toBe("?mode=timed");
    expect(window.location.hash).toBe("#game");
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
    });
    expect(successes()).toHaveLength(1);
    act(() => root.unmount());
    root = createRoot(box);
    await act(async () =>
      root.render(
        <AuthProvider>
          <p>Повторное открытие</p>
        </AuthProvider>,
      ),
    );
    expect(successes()).toHaveLength(1);
  });
  it.each(["cancelled", "failed", "expired", ""])(
    "does not count an ordinary visit or auth=%s as a login",
    async (status) => {
      window.history.replaceState(
        null,
        "",
        "/account/" + (status ? `?auth=${status}` : ""),
      );
      await mount();
      expect(successes()).toHaveLength(0);
    },
  );
  it("waits for the server to confirm the session even when the URL says success", async () => {
    window.history.replaceState(null, "", "/account/?auth=success");
    await mount(false);
    expect(successes()).toHaveLength(0);
    expect(window.location.search).toContain("auth=success");
  });
  it("waits through a network error, then reports only after a confirmed retry", async () => {
    window.history.replaceState(null, "", "/account/?auth=success");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await act(async () =>
      root.render(
        <AuthProvider>
          <p>Playne</p>
        </AuthProvider>,
      ),
    );
    expect(successes()).toHaveLength(0);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ user, trials: {} }))),
    );
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(successes()).toHaveLength(1);
  });
  it.each(["published", "private", "missing", null])(
    "counts only published results with a fresh receipt (%s)",
    async (result) => {
      window.history.replaceState(
        null,
        "",
        "/geo/?auth=success&saved=private-game-id",
      );
      const receipt = result && {
        game: "geo",
        surface: "game_result",
        result,
        new_account: true,
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({ user, trials: {}, loginReceipt: receipt }),
        ),
      );
      await act(async () =>
        root.render(
          <StrictMode>
            <AuthProvider>Playne</AuthProvider>
          </StrictMode>,
        ),
      );
      await act(async () => window.dispatchEvent(new Event("focus")));
      const count = (goal: string) =>
        ym.mock.calls.filter((call) => call[2] === goal).length;
      expect(box.textContent?.includes("Твой результат в рейтинге.")).toBe(result === "published");
      expect(count(ACCOUNT_GOALS.loginReturn)).toBe(1);
      expect(count(ACCOUNT_GOALS.loginSuccess)).toBe(receipt ? 1 : 0);
      expect(count(ACCOUNT_GOALS.loginResult)).toBe(
        result === "published" ? 1 : 0,
      );
      expect(count(ACCOUNT_GOALS.loginProblem)).toBe(
        result === "missing" ? 1 : 0,
      );
      expect(JSON.stringify(ym.mock.calls)).not.toContain("private-game-id");
    },
  );
  it("does not count missing consent or a failed opt-in request as a redirect", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/me"
          ? Response.json({
              user: null,
              trials: {},
              emailSignupAvailable: true,
            })
          : Response.json({ error: "unavailable" }, { status: 503 }),
      ),
    );
    await act(async () =>
      root.render(
        <AuthProvider>
          <YandexLogin returnPath="/account/" />
        </AuthProvider>,
      ),
    );
    const button = box.querySelector<HTMLButtonElement>(".yandex-login")!;
    await act(async () =>
      box.querySelector<HTMLInputElement>("input")!.click(),
    );
    await act(async () => button.click());
    expect(box.textContent).toContain("Подтверди обработку");
    await act(async () =>
      box.querySelectorAll<HTMLInputElement>("input")[1].click(),
    );
    await act(async () => button.click());
    expect(button.disabled).toBe(false);
    expect(
      ym.mock.calls.filter((c) => c[2] === ACCOUNT_GOALS.loginStart),
    ).toHaveLength(0);
    expect(
      ym.mock.calls
        .filter((c) => c[2] === ACCOUNT_GOALS.loginProblem)
        .map((c) => c[3].reason),
    ).toEqual(["consent", "start_failed"]);
  });
  it("does not duplicate the goal when URL cleanup is unavailable", async () => {
    window.history.replaceState(null, "", "/account/?auth=success");
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new Error("history unavailable");
    });
    await mount();
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(successes()).toHaveLength(1);
  });
});
