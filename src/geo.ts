import { geoLocations, type GeoLocation, type GeoRegion } from "./geoLocations";
import { geoLandmarks } from "./geoLandmarks";
import { extraDailyLandmarks } from "./geoDailyLandmarks";

export type GeoPoint = { lat: number; lng: number };
export const GEO_MODES = [
  "classic",
  "timed",
  "moving",
  "moving-timed",
  "landmarks",
  "landmarks-timed",
] as const;
export type GeoMode = (typeof GEO_MODES)[number] | "daily";
export const GEO_SCORE_VERSION = 4;
export const GEO_ROUND_POINTS = 100;
export const GEO_MAX_POINTS = 500;
export const GEO_TIME_LIMIT_MS = 180000;
export const geoCanMove = (mode: GeoMode) =>
  mode === "moving" || mode === "moving-timed";
export const geoIsTimed = (mode: GeoMode) =>
  mode === "timed" || mode === "moving-timed" || mode === "landmarks-timed";
export const geoIsLandmarks = (mode: GeoMode) =>
  mode === "landmarks" || mode === "landmarks-timed" || mode === "daily";
export const geoModeFor = (
  moving: boolean,
  timed: boolean,
  landmarks = false,
): GeoMode =>
  landmarks
    ? timed
      ? "landmarks-timed"
      : "landmarks"
    : moving
      ? timed
        ? "moving-timed"
        : "moving"
      : timed
        ? "timed"
        : "classic";
const dailyLandmarks = [...geoLandmarks, ...extraDailyLandmarks];
export const geoCatalog = (mode: GeoMode) =>
  mode === "daily" ? dailyLandmarks : geoIsLandmarks(mode) ? geoLandmarks : geoLocations;
export const geoTimeName = (mode: GeoMode) =>
  geoIsTimed(mode) ? "На время" : "Без таймера";
export const geoModeName = (mode: GeoMode) =>
  mode === "daily"
    ? "Маршрут дня"
    : `${geoIsLandmarks(mode) ? "Достопримечательности" : geoCanMove(mode) ? "С перемещением" : "Без перемещения"} · ${geoTimeName(mode)}`;
export const validGeoMode = (mode: unknown): mode is GeoMode =>
  mode === "daily" || GEO_MODES.some((option) => option === mode);
export const geoRemaining = (deadline: number, now = Date.now()) =>
  Math.max(0, Math.ceil((deadline - now) / 1000));
export const geoClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export const geoPoints = (n: number) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: 0 });
export const geoFrom5000 = (score: number) =>
  score >= 5000 ? 100 : Math.min(99.9, Math.round(score / 5) / 10);
export const geoWholeRound = (score: number, version: number) => {
  const value = version === 2 ? score / 50 : score;
  return value >= 100 ? 100 : Math.min(99, Math.round(value));
};

export type GeoStats = { best: number; played: number; recent: string[] };
export type GeoAnswer = {
  location: GeoLocation;
  guess: GeoPoint | null;
  actual: GeoPoint;
  distance: number | null;
  timedOut?: boolean;
  elapsedMs?: number;
  score: number;
};
export const GEO_ROUNDS = 5;
const storageKey = (mode: GeoMode) => `playne:geo:v4:${mode}`;
const REGIONS: GeoRegion[] = [
  "europe",
  "asia",
  "africa",
  "americas",
  "oceania",
];

export function validPoint(point: GeoPoint) {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}
export function distanceKm(a: GeoPoint, b: GeoPoint) {
  if (!validPoint(a) || !validPoint(b)) throw new Error("Invalid coordinates");
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const lat = radians(b.lat - a.lat),
    lng = radians(b.lng - a.lng);
  const h =
    Math.sin(lat / 2) ** 2 +
    Math.cos(radians(a.lat)) *
      Math.cos(radians(b.lat)) *
      Math.sin(lng / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
export function geoBearing(from: GeoPoint, to: GeoPoint) {
  const rad = Math.PI / 180;
  const a = from.lat * rad,
    b = to.lat * rad,
    d = (to.lng - from.lng) * rad;
  return (
    (Math.atan2(
      Math.sin(d) * Math.cos(b),
      Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d),
    ) /
      rad +
      360) %
    360
  );
}
export const geoPanoramaFits = (place: GeoLocation, point: GeoPoint) =>
  validPoint(point) &&
  distanceKm(place.view ?? place, point) <=
    (place.radius == null ? 0.8 : place.radius / 1000);
export function geoScore(distance: number) {
  if (!Number.isFinite(distance) || distance < 0) return 0;
  if (distance <= 0.25) return 100;
  return Math.min(99, Math.round(100 * Math.exp(-distance / 2000)));
}
export function geoDistance(distance: number) {
  if (distance < 1)
    return `${Math.round(distance * 1000).toLocaleString("ru-RU")} м`;
  return `${distance.toLocaleString("ru-RU", { maximumFractionDigits: distance < 100 ? 1 : 0 })} км`;
}
function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function chooseGeoRounds(
  recent: readonly string[] = [],
  random = Math.random,
  mode: GeoMode = "classic",
) {
  const result: GeoLocation[] = [];
  for (const region of shuffled(REGIONS, random)) {
    const candidates = shuffled(
      geoCatalog(mode).filter(
        (place) =>
          place.region === region &&
          !result.some((other) => other.countryCode === place.countryCode),
      ),
      random,
    );
    let place = candidates.find((candidate) => !recent.includes(candidate.id));
    // Only regular modes may recycle a location when a region runs out.
    if (!place && mode !== "daily") {
      place = geoIsLandmarks(mode)
        ? candidates.reduce(
            (oldest, candidate) =>
              recent.lastIndexOf(candidate.id) < recent.lastIndexOf(oldest.id)
                ? candidate
                : oldest,
            candidates[0],
          )
        : candidates[0];
    }
    if (!place) throw new Error(`No locations for ${region}`);
    result.push(place);
  }
  return result;
}
export function readGeoStats(mode: GeoMode = "classic"): GeoStats {
  const empty = { best: 0, played: 0, recent: [] };
  try {
    const current = localStorage.getItem(storageKey(mode));
    const decimals =
      current == null ? localStorage.getItem(`playne:geo:v3:${mode}`) : null;
    const version = current != null ? 4 : decimals != null ? 3 : 2;
    const raw = JSON.parse(
      current ??
        decimals ??
        localStorage.getItem(`playne:geo:v2:${mode}`) ??
        "null",
    );
    if (
      !raw ||
      !Number.isFinite(raw.best) ||
      raw.best < 0 ||
      raw.best > (version === 2 ? 25000 : GEO_MAX_POINTS) ||
      (version === 3
        ? Math.abs(raw.best * 10 - Math.round(raw.best * 10)) > 1e-8
        : !Number.isInteger(raw.best)) ||
      !Number.isInteger(raw.played) ||
      raw.played < 0
    )
      return empty;
    return {
      best: Math.round(version === 2 ? raw.best / 50 : raw.best),
      played: raw.played,
      recent: Array.isArray(raw.recent)
        ? raw.recent
            .filter(
              (id: unknown) =>
                typeof id === "string" &&
                geoCatalog(mode).some((place) => place.id === id),
            )
            .slice(-30)
        : [],
    };
  } catch {
    return empty;
  }
}
export function saveGeoStats(stats: GeoStats, mode: GeoMode = "classic") {
  try {
    localStorage.setItem(storageKey(mode), JSON.stringify(stats));
  } catch {
    /* The game also works without browser storage. */
  }
}

// Bounds may cross the date line: west > east is intentional in that case.
export function geoBounds(a: GeoPoint, b: GeoPoint) {
  const crossesDateLine = Math.abs(a.lng - b.lng) > 180;
  return {
    south: Math.min(a.lat, b.lat),
    north: Math.max(a.lat, b.lat),
    west: crossesDateLine ? Math.max(a.lng, b.lng) : Math.min(a.lng, b.lng),
    east: crossesDateLine ? Math.min(a.lng, b.lng) : Math.max(a.lng, b.lng),
  };
}
