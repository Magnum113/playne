import { GeoIssue } from "./geoDiagnostics";

// The SDK's status_changed confirms metadata, not visible imagery. Observe only
// completed tiles for this particular view. Never request, read or store imagery.
// This is an optional browser signal, not a dependency on one Google renderer.
export function observePanoramaTiles(pano: string, signal: AbortSignal) {
  let ok = 0, failed = 0, opaque = 0, baseBlocked = false;
  const chromium = /Chrom(e|ium)\//.test(navigator.userAgent);
  const statusSupport = chromium && typeof PerformanceResourceTiming !== "undefined" &&
    "responseStatus" in PerformanceResourceTiming.prototype;
  let observer: PerformanceObserver | undefined;
  let onChange: (() => void) | undefined;
  const stop = () => {
    observer?.disconnect();
    signal.removeEventListener("abort", stop);
    onChange = undefined;
  };
  if (!signal.aborted && typeof PerformanceObserver !== "undefined") {
    try {
      observer = new PerformanceObserver(list => {
        for (const raw of list.getEntries()) {
          const entry = raw as PerformanceResourceTiming;
          if (!entry.name.includes("streetviewpixels") || !entry.name.includes("/tile")) continue;
          let url: URL;
          try { url = new URL(entry.name); } catch { continue; }
          if (!url.hostname.endsWith(".googleapis.com") || url.searchParams.get("panoid") !== pano) continue;
          if ((entry.responseStatus >= 200 && entry.responseStatus < 400) ||
              (!entry.responseStatus && entry.decodedBodySize > 0)) ok++;
          else if (entry.responseStatus >= 400) failed++;
          else {
            opaque++;
            baseBlocked ||= url.searchParams.get("zoom") === "0";
          }
          if (ok <= 1) onChange?.();
        }
      });
      observer.observe({ type: "resource" });
      signal.addEventListener("abort", stop, { once: true });
    } catch { stop(); observer = undefined; }
  }
  return {
    stop,
    listen(fn: () => void) { onChange = fn; },
    get awaitingResource() { return !!observer && !opaque && !ok && !failed; },
    get waiting() { return !!observer && statusSupport && !ok && !opaque && !failed; },
    get ok() { return ok > 0; },
    // On Chromium a failed base tile can be the sole request. Other engines
    // may hide the status of successfully loaded cross-origin resources.
    get failed() { return !ok && (failed > 0 || ((baseBlocked || opaque >= 2) && statusSupport)); },
  };
}

type TileWatch = ReturnType<typeof observePanoramaTiles>;

// Wait for the view, not for incidental control icons or unrelated DOM changes.
// A tab in the background cannot paint. Resume the check on visibility instead
// of turning a paused requestAnimationFrame into a spurious load failure.
export function panoramaPaint(root: HTMLElement, signal: AbortSignal, tiles?: TileWatch): Promise<void> {
  return new Promise((resolve, reject) => {
    let settle: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let frame = 0, done = false;
    let began = performance.now(), canvasSeen = false;
    const observer = new MutationObserver(check);
    function stopPaint() {
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      settle = undefined;
      frame = 0;
    }
    function finish(error?: Error) {
      if (done) return;
      done = true;
      stopPaint();
      clearTimeout(timeout);
      observer.disconnect();
      tiles?.stop();
      root.removeEventListener("load", check, true);
      root.removeEventListener("error", check, true);
      root.removeEventListener("webglcontextlost", lost, true);
      document.removeEventListener("visibilitychange", visible);
      signal.removeEventListener("abort", abort);
      if (error) reject(error); else resolve();
    }
    function abort() { finish(new Error("Cancelled")); }
    function lost() { finish(new GeoIssue("render_lost")); }
    function pending() {
      if (tiles?.ok) return false;
      return [...root.querySelectorAll("img")].some(img =>
        !img.complete && img.getBoundingClientRect().width >= 64);
    }
    function check() {
      if (done || document.hidden) return;
      if (pending()) { stopPaint(); return; }
      if (!canvasSeen && root.querySelector("canvas")) {
        canvasSeen = true;
        stopPaint();
      }
      // Some renderers create an empty canvas before even requesting zoom 0.
      // Do not start a speed clock just because that canvas has existed for 6 s.
      if (canvasSeen && tiles?.waiting) return;
      if (settle !== undefined || frame) return;
      const wait = tiles?.ok ? 260 : tiles?.failed ? 1350 :
        canvasSeen && tiles?.awaitingResource ? 6000 : 800;
      // Do not keep extending the grace period on every DOM mutation.
      settle = setTimeout(() => {
        settle = undefined;
        if (document.hidden || done || pending()) return;
        if (tiles?.failed) { finish(new GeoIssue("tiles_failed")); return; }
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (document.hidden || done || pending()) return;
            if (tiles?.failed) finish(new GeoIssue("tiles_failed"));
            else finish();
          });
        });
      }, Math.max(0, wait - (performance.now() - began)));
    }
    function visible() {
      clearTimeout(timeout);
      stopPaint();
      if (document.hidden) return;
      began = performance.now();
      timeout = setTimeout(() => {
        if (!document.hidden)
          finish(tiles?.failed ? new GeoIssue("tiles_failed") : new GeoIssue("paint_timeout", "Panorama paint timeout"));
      }, 12000);
      check();
    }
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
    tiles?.listen(() => {
      if (done) return;
      if (tiles.ok) began = performance.now();
      stopPaint();
      check();
    });
    root.addEventListener("load", check, true);
    root.addEventListener("error", check, true);
    root.addEventListener("webglcontextlost", lost, true);
    document.addEventListener("visibilitychange", visible);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort(); else visible();
  });
}
