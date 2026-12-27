import { geoBearing, geoCanMove, geoIsLandmarks, geoIsTimed, geoPanoramaFits, type GeoMode, type GeoPoint } from "./geo";
import type { GeoLocation } from "./geoLocations";
import { findPanorama, hasStreetViewLinks, loadGoogleMaps } from "./googleMaps";
import { canReplaceCamera, canRetryGeo, GeoIssue, geoReason, geoReasons, type GeoReason } from "./geoDiagnostics";
import type { GeoFunnel } from "./geoFunnel";
import { observePanoramaTiles, panoramaPaint } from "./panoramaPaint";

type Camera = { pano: string; heading: number; pitch: number; zoom: number };

export async function showGeoCamera(
  view: google.maps.StreetViewPanorama, root: HTMLElement, camera: Camera,
  signal: AbortSignal, onPaint: () => void,
) {
  signal.throwIfAborted();
  const { pano, heading, pitch, zoom } = camera;
  const tiles = observePanoramaTiles(pano, signal);
  let reused = false;
  try {
    await new Promise<void>((resolve, reject) => {
      const match = () => view.getPano() === pano && view.getStatus() === google.maps.StreetViewStatus.OK;
      const timer = setTimeout(() => finish(new GeoIssue("display_timeout")), 12000);
      let statusOK = false;
      const status = view.addListener("status_changed", () => {
        if (view.getStatus() !== google.maps.StreetViewStatus.OK)
          return finish(new GeoIssue("display_error"));
        statusOK = true;
        if (match()) finish();
      });
      const change = view.addListener("pano_changed", () => {
        if (statusOK && match()) finish();
      });
      const abort = () => finish(new Error("Cancelled"));
      function finish(error?: unknown) {
        clearTimeout(timer);
        status.remove();
        change.remove();
        signal.removeEventListener("abort", abort);
        if (error) reject(error); else resolve();
      }
      signal.addEventListener("abort", abort, { once: true });
      // Reusing the same already-loaded panorama need not emit a new event.
      if (match()) {
        reused = true;
        return finish();
      }
      try {
        view.setPov({ heading, pitch });
        view.setZoom(zoom);
        view.setPano(pano);
      } catch { finish(new GeoIssue("display_error")); }
    });
    signal.throwIfAborted();
    view.setPov({ heading, pitch });
    view.setZoom(zoom);
    onPaint();
    await panoramaPaint(root, signal, reused ? undefined : tiles);
  } finally { tiles.stop(); }
}

type GeoRoundOptions = {
  index: number;
  mode: GeoMode;
  challenge: boolean;
  places: GeoLocation[];
  registered: Record<number, string>;
  signal: AbortSignal;
  trace: GeoFunnel;
  prepare: (reset: boolean) => void;
  display: (camera: Camera, onPaint: () => void) => Promise<void>;
  ranked: {
    panorama: (index: number, pano: string) => Promise<{ actual: GeoPoint; retried?: GeoReason }>;
    replaceGeo: (index: number, from: string) => Promise<GeoLocation | null>;
    geoReady: (index: number) => Promise<number>;
  };
  retrying: () => void;
};

export async function openGeoRound(opts: GeoRoundOptions) {
  const { index, mode, trace, ranked, signal, registered, places } = opts;
  const check = () => {
    signal.throwIfAborted();
    if (navigator.onLine === false) throw new GeoIssue("offline");
  };
  let retried = false, replacements = 0;
  let verifying: string | undefined;
  let reset = false;
  for (;;) {
    const place = places[index];
    try {
      trace.step("sdk");
      check();
      await loadGoogleMaps();
      check();
      trace.step("view");
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      check();
      opts.prepare(reset);
      trace.step("search");
      const data = (await findPanorama(place, registered[index] ?? verifying)).data;
      check();
      const pano = data?.location?.pano;
      const point = data?.location?.latLng?.toJSON();
      if (!pano || !point) throw new GeoIssue("no_coverage");
      if (!geoPanoramaFits(place, point)) throw new GeoIssue("outside");
      if (geoCanMove(mode) && !hasStreetViewLinks(data.links, pano)) throw new GeoIssue("no_links");
      const heading = place.heading ?? (geoIsLandmarks(mode)
        ? geoBearing(point, place) : (data.tiles?.centerHeading ?? 0));
      const display = async () => {
        trace.step("display");
        await opts.display({ pano, heading, pitch: place.pitch ?? 0, zoom: place.zoom ?? 0 },
          () => trace.step("paint"));
        check();
      };
      // The daily speed clock starts on the first successful registration.
      // Keep imagery behind the loading screen until that registration succeeds.
      if (mode === "daily") await display();
      trace.step("verify");
      // A connection can drop after the server has already committed.
      verifying = pano;
      const verified = await ranked.panorama(index, pano);
      signal.throwIfAborted();
      registered[index] = pano;
      if (verified.retried && Object.hasOwn(geoReasons, verified.retried))
        trace.issue("server_retry", verified.retried);
      if (mode !== "daily") await display();
      let deadline: number | null = null;
      if (geoIsTimed(mode)) {
        trace.step("timer");
        deadline = await ranked.geoReady(index);
        signal.throwIfAborted();
      }
      return { place, heading, deadline, actual: geoIsLandmarks(mode)
        ? { lat: place.lat, lng: place.lng } : verified.actual };
    } catch (e) {
      signal.throwIfAborted();
      const reason = geoReason(e);
      const serverRetry = (e as { retried?: GeoReason })?.retried;
      if (serverRetry && Object.hasOwn(geoReasons, serverRetry)) trace.issue("server_retry", serverRetry);
      if (canReplaceCamera(reason) && !registered[index] && !opts.challenge &&
          mode !== "daily" && replacements < 3) {
        trace.issue("replacement", reason, trace.stage, place.id);
        trace.step("replace");
        const replacement = await ranked.replaceGeo(index, place.id);
        signal.throwIfAborted();
        if (!replacement) throw new GeoIssue("no_replacement");
        verifying = undefined;
        places[index] = replacement;
        replacements++;
        continue;
      }
      if (retried || !canRetryGeo(reason)) throw e;
      retried = true;
      reset = trace.stage === "display" || trace.stage === "paint" || trace.stage === "view";
      trace.issue("auto", reason);
      opts.retrying();
      await new Promise(resolve => setTimeout(resolve, 450));
      signal.throwIfAborted();
    }
  }
}
