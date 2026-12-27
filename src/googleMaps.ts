import { GeoIssue, type GeoReason } from "./geoDiagnostics";

let loading: Promise<void> | undefined;
let denied = false;
const authListeners = new Set<() => void>();

declare global {
  interface Window {
    __playneMapsReady?: () => void;
    gm_authFailure?: () => void;
  }
}

export function onMapsAuthFailure(listener: () => void) {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function loadGoogleMaps() {
  if (denied) return Promise.reject(new GeoIssue("sdk_auth"));
  if (navigator.onLine === false) return Promise.reject(new GeoIssue("offline"));
  if (typeof google !== "undefined" && google.maps?.StreetViewService)
    return Promise.resolve();
  if (loading) return loading;
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!key) return Promise.reject(new GeoIssue("sdk_missing"));
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const timer = window.setTimeout(() => fail("sdk_timeout"), 12_000);
    let settled = false;
    function fail(reason: GeoReason) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.remove();
      loading = undefined;
      reject(new GeoIssue(reason));
    }
    window.gm_authFailure = () => {
      denied = true;
      fail("sdk_auth");
      authListeners.forEach((listener) => listener());
    };
    window.__playneMapsReady = () => {
      if (settled) return;
      if (typeof google === "undefined" || !google.maps?.StreetViewService)
        return fail("sdk_load");
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    script.async = true;
    script.dataset.playneMaps = "true";
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, callback: "__playneMapsReady", loading: "async", v: "quarterly", language: "ru" })}`;
    script.onerror = () => fail("sdk_load");
    document.head.append(script);
  });
  return loading;
}

export async function findPanorama(
  point: {
    lat: number;
    lng: number;
    radius?: number;
    view?: { lat: number; lng: number };
  },
  pano?: string,
) {
  const response = new google.maps.StreetViewService().getPanorama({
    ...(pano
      ? { pano }
      : {
          location: point.view ?? point,
          ...(point.view
            ? { preference: google.maps.StreetViewPreference.NEAREST }
            : {}),
          radius: point.radius ?? 500,
          sources: [
            google.maps.StreetViewSource.GOOGLE,
            google.maps.StreetViewSource.OUTDOOR,
          ],
        }),
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      response,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new GeoIssue("search_timeout")), 9_000);
      }),
    ]);
  } catch (e) {
    if (e instanceof GeoIssue) throw e;
    const code = (e as { code?: string })?.code ?? e;
    if (code === "ZERO_RESULTS" || code === "NOT_FOUND") throw new GeoIssue("no_coverage");
    if (code === "REQUEST_DENIED") throw new GeoIssue("sdk_auth");
    if (code === "OVER_QUERY_LIMIT") throw new GeoIssue("metadata_quota");
    throw new GeoIssue("search_error");
  } finally {
    clearTimeout(timer);
  }
}
export const hasStreetViewLinks = (
  links: readonly { pano?: string | null }[] | undefined,
  pano: string,
) => !!links?.some((link) => link.pano && link.pano !== pano);
