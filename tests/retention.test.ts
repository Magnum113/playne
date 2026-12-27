import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyEntry, entryHeaders, parseEntry } from "../src/entrySource";
import { type ArmRow, returnDifference } from "../src/retentionData";

describe("First observed acquisition", () => {
  afterEach(() => vi.unstubAllGlobals());
  const root = "https://playne.ru";
  it.each([
    ["/", "", "direct", "home"],
    ["/naglaz/", "https://yandex.ru/search/?text=anything", "search", "naglaz"],
    ["/geo/?mode=daily", "https://www.google.com/", "search", "route"],
    ["/geo/?mode=timed&yclid=123", "https://yandex.ru/", "paid", "geo"],
    ["/one-line/?utm_source=vk&utm_medium=CPC", "", "paid", "line"],
    ["/swarm/?from_email=1&utm_content=test", "", "email", "flow"],
    ["/guides/naglaz/", "https://t.me/room", "social", "guides"],
    ["/brain/dispatch/?challenge=hidden", "https://vk.com/", "challenge", "dispatch"],
    ["/leaderboard/?utm_term=secret", "", "unknown", "leaderboard"],
    ["/perception/", "https://yandex.ru.example.com/", "referral", "perception"],
    ["/malokto/", "https://mail.yandex.ru/", "referral", "malokto"],
    ["/race/?mode=snow", "https://ya.ru/", "search", "race"],
    ["/colorfle/index.html", "bad url", "unknown", "colorfle"],
    ["/circle/?utm_medium=organic", "", "search", "circle"],
    ["/unknown/", "https://drive.google.com/", "referral", "other"],
  ])("reduces %s and its referrer to two safe codes", (page, referrer, channel, landing) => {
    expect(classifyEntry(root + page, referrer)).toEqual({ channel, landing });
  });
  it("skips internal links, browser history and account return links", () => {
    for (const link of [
      "/account/?auth=success",
      "/?saved=x",
      "/?claim=x",
      "/?result=uuid",
      "/account/?mail=confirm#secret",
    ])
      expect(classifyEntry(root + link, "")).toBeUndefined();
    for (const nav of ["reload", "back_forward"]) expect(classifyEntry(root, "", nav)).toBeUndefined();
    expect(classifyEntry(root + "/pressure/", root)).toBeUndefined();
  });
  it("does not accept URLs, extra segments, repeated headers or prototype keys", () => {
    for (const bad of [
      "search.naglaz.compact.email",
      "unknown.home.",
      null,
      123,
      ["paid.geo.wide"],
      "https://yandex.ru",
      "constructor.home.compact",
      "direct.toString.wide",
      "direct.__proto__.wide",
      "paid.home.wide, paid.home.compact",
      "a".repeat(51),
    ])
      expect(parseEntry(bad)).toBeUndefined();
    expect(parseEntry("paid.geo.wide")).toEqual({ channel: "paid", landing: "geo", viewport: "wide" });
  });
  it("recognises the invitation landing before the first game request, ignoring retry navigation", () => {
    const link = "/colorfle/?challenge=" + "a".repeat(43);
    for (const host of [root, "https://go.playne.ru"]) {
      expect(classifyEntry(root + link, host + "/c/code")).toEqual({channel:"challenge", landing:"colorfle"});
      expect(classifyEntry(root + link + "&retry=x", host + "/c/code")).toBeUndefined();
    }
  });
  it("uses only optional enumerated search codes, including landing guides", () => {
    vi.stubGlobal("document", { referrer: "https://ya.ru/search/?text=private" });
    vi.stubGlobal("window", { innerWidth: 375 });
    vi.stubGlobal("performance", {getEntriesByType: () => [{name: root + "/guides/malokto/?q=secret", type: "navigate"}]});
    expect(entryHeaders()).toEqual({"X-Playne-Entry":"search.guides.compact.yandex.malokto"});
    vi.stubGlobal("document", { referrer: "https://www.google.com/?q=other" });
    expect(parseEntry(entryHeaders()["X-Playne-Entry"])).toEqual({channel:"search", landing:"guides", viewport:"compact", engine:"google",guide:"malokto"});
    for(const bad of ["search.naglaz.compact.yandex.naglaz", "paid.geo.wide.google", "search.guides.wide.google.private", "search.guides.wide.other.malokto.more"])
      expect(parseEntry(bad)).toBeUndefined();
  });
  it("keeps all sensitive query strings, hashes and referrer paths out of the header", () => {
    vi.stubGlobal("document", { referrer: "https://ya.ru/search/?text=private" });
    vi.stubGlobal("window", { innerWidth: 760 });
    vi.stubGlobal("performance", {
      getEntriesByType: () => [
        { name: root + "/geo/?mode=daily&challenge=secret#example", type: "navigate" },
      ],
    });
    expect(entryHeaders()).toEqual({ "X-Playne-Entry": "challenge.route.compact" });
    vi.stubGlobal("window", { innerWidth: 761 });
    expect(entryHeaders()).toEqual({ "X-Playne-Entry": "challenge.route.wide" });
    vi.stubGlobal("performance", {
      getEntriesByType: () => {
        throw new Error("blocked");
      },
    });
    expect(entryHeaders()).toEqual({});
  });
});
describe("Seven full days after assignment", () => {
  const arm = (returned: number, mature: number) => ({ returned, mature, assigned: 385 }) as ArmRow;
  it("postpones the comparison for incomplete samples", () => {
    expect(returnDifference(arm(5, 20), arm(0, 0))).toBeNull();
    const early = returnDifference(arm(0, 1), arm(1, 1))!;
    expect(early.lower).toBeLessThan(0);
    expect(early.upper).toBeCloseTo(1);
  });
  it("computes B minus A in rates, and mirrors the bounds when switching arms", () => {
    const a = arm(42, 385),
      b = arm(69, 385);
    const rise = returnDifference(a, b)!,
      fall = returnDifference(b, a)!;
    expect(rise.delta).toBeCloseTo(27 / 385, 8);
    expect(rise.lower).toBeGreaterThan(0);
    expect(rise.lower).toBeCloseTo(-fall.upper, 8);
    expect(rise.upper).toBeCloseTo(-fall.lower, 8);
    expect(returnDifference(a, a)?.lower).toBeLessThan(0);
  });
});
