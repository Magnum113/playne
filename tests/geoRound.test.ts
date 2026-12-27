// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findPanorama, loadGoogleMaps } from "../src/googleMaps";
import { geoCatalog, type GeoMode } from "../src/geo";
import { GeoIssue, type GeoStage } from "../src/geoDiagnostics";
import { openGeoRound } from "../src/geoRound";

vi.mock("../src/googleMaps", async importOriginal => ({
  ...await importOriginal<typeof import("../src/googleMaps")>(),
  findPanorama: vi.fn(),
  loadGoogleMaps: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { fn(0); return 1; });
  vi.mocked(loadGoogleMaps).mockResolvedValue(undefined);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function fixture(mode: GeoMode = "classic") {
  const events: string[] = [];
  let stage: GeoStage = "sdk";
  const controller = new AbortController();
  const place = geoCatalog(mode)[0];
  const next = geoCatalog(mode)[1];
  vi.mocked(findPanorama).mockImplementation(async p => ({
    data: {
      location: { pano: "camera", latLng: { toJSON: () => p.view ?? p } },
      links: [{ pano: "adjacent" }],
    },
  } as unknown as google.maps.StreetViewResponse));
  const trace = {
    step(value: GeoStage) { stage = value; events.push(value); },
    get stage() { return stage; },
    issue: vi.fn(), manual: vi.fn(), finish: vi.fn(),
  };
  const ranked = {
    panorama: vi.fn(async () => ({ actual: place.view ?? place })),
    replaceGeo: vi.fn(async () => next),
    geoReady: vi.fn(async () => 180000),
  };
  const prepare = vi.fn();
  const display = vi.fn(async (_camera: unknown, onPaint: () => void) => onPaint());
  const registered: Record<number, string> = {};
  const options = {
    index: 0, mode, challenge: false, places: [place], registered, prepare, display, trace,
    signal: controller.signal, ranked, retrying: vi.fn(),
  };
  return { options, events, ranked, controller, trace, prepare, display, registered, place, next };
}

it("starts the timed clock only after the actual view finishes painting", async () => {
  const f = fixture("timed");
  const ready = await openGeoRound(f.options);
  expect(f.events).toEqual(["sdk", "view", "search", "verify", "display", "paint", "timer"]);
  expect(f.registered[0]).toBe("camera");
  expect(ready.deadline).toBe(180000);
});

it("keeps the daily clock stopped during initial rendering and scores the landmark", async () => {
  const f = fixture("daily");
  const ready = await openGeoRound(f.options);
  expect(f.events).toEqual(["sdk", "view", "search", "display", "paint", "verify"]);
  expect(ready.actual).toEqual({ lat: f.place.lat, lng: f.place.lng });
  expect(f.ranked.geoReady).not.toHaveBeenCalled();
});

it("recreates a failed viewer once and looks up the same registered camera", async () => {
  const f = fixture("timed");
  f.display.mockImplementationOnce(async (_, paint) => { paint(); throw new GeoIssue("tiles_failed"); });
  const task = openGeoRound(f.options);
  await vi.advanceTimersByTimeAsync(430);
  expect(f.ranked.geoReady).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30);
  await task;
  expect(f.prepare.mock.calls).toEqual([[false], [true]]);
  expect(vi.mocked(findPanorama).mock.calls[1][1]).toBe("camera");
  expect(f.trace.issue).toHaveBeenCalledWith("auto", "tiles_failed");
  expect(f.ranked.geoReady).toHaveBeenCalledTimes(1);
  expect(f.ranked.replaceGeo).not.toHaveBeenCalled();
});

it("does not burn daily time or cycle through places when the image stays blank", async () => {
  const f = fixture("daily");
  f.display.mockRejectedValue(new GeoIssue("paint_timeout"));
  const task = expect(openGeoRound(f.options)).rejects.toMatchObject({ reason: "paint_timeout" });
  await vi.advanceTimersByTimeAsync(1500);
  await task;
  expect(f.display).toHaveBeenCalledTimes(2);
  expect(f.ranked.panorama).not.toHaveBeenCalled();
  expect(f.ranked.replaceGeo).not.toHaveBeenCalled();
});

it("retries ambiguous registration using the same camera, without substituting a place", async () => {
  const f = fixture();
  f.ranked.panorama.mockRejectedValueOnce({ status: 503 });
  const task = openGeoRound(f.options);
  await vi.advanceTimersByTimeAsync(500);
  await task;
  expect(vi.mocked(findPanorama).mock.calls[1][1]).toBe("camera");
  expect(f.trace.issue).toHaveBeenCalledWith("auto", "api_busy");
  expect(f.ranked.replaceGeo).not.toHaveBeenCalled();
});

it.each([{ status: 404 }, { status: 409 }, { status: 429 }, { code: "metadata_denied", status: 503 },
  { code: "metadata_quota", status: 503 }, { code: "metadata_timeout", status: 503 }])(
  "does not replace a good place on registration error %j", async error => {
    const f = fixture();
    f.ranked.panorama.mockRejectedValue(error);
    await expect(openGeoRound(f.options)).rejects.toBe(error);
    expect(f.ranked.replaceGeo).not.toHaveBeenCalled();
    expect(f.ranked.panorama).toHaveBeenCalledTimes(1);
  },
);

it("uses the same region replacement endpoint only on missing coverage", async () => {
  const f = fixture();
  vi.mocked(findPanorama).mockRejectedValueOnce(new GeoIssue("no_coverage"));
  expect((await openGeoRound(f.options)).place).toBe(f.next);
  expect(f.ranked.replaceGeo).toHaveBeenCalledWith(0, f.place.id);
  expect(f.ranked.panorama).toHaveBeenCalledTimes(1);
});

it.each(["daily", "versus", "registered"])("protects the %s place even with missing coverage", async kind => {
  const f = fixture(kind === "daily" ? "daily" : "classic");
  if (kind === "registered") f.registered[0] = "original";
  f.options.challenge = kind === "versus";
  vi.mocked(findPanorama).mockRejectedValue(new GeoIssue("no_coverage"));
  await expect(openGeoRound(f.options)).rejects.toMatchObject({ reason: "no_coverage" });
  expect(f.ranked.replaceGeo).not.toHaveBeenCalled();
});

it("leaves an aborted round without starting its timer", async () => {
  const f = fixture("timed");
  f.display.mockImplementationOnce(async () => f.controller.abort());
  await expect(openGeoRound(f.options)).rejects.toBeTruthy();
  expect(f.ranked.geoReady).not.toHaveBeenCalled();
  expect(f.trace.issue).not.toHaveBeenCalled();
});
