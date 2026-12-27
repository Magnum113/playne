import { validPoint, type GeoPoint } from "../src/geo";
import type { GeoReason } from "../src/geoDiagnostics";

type Check = { actual: GeoPoint } | { code: GeoReason };

// Retry only idempotent Google metadata lookups. Keep both attempts inside the
// browser's 15 s API budget, and never retry a denied request or a quota limit.
async function lookup(fetcher: typeof fetch, url: string): Promise<Check> {
  const signal = AbortSignal.timeout(5200);
  try {
    const response = await fetcher(url, { signal });
    if (response.status === 429) return { code: "metadata_quota" };
    if (response.status === 403 || response.status === 401) return { code: "metadata_denied" };
    if (!response.ok) return { code: "metadata_unavailable" };
    const body = await response.json();
    switch (body?.status) {
      case "OK":
        return body.location && validPoint(body.location)
          ? { actual: { lat: body.location.lat, lng: body.location.lng } }
          : { code: "metadata_invalid" };
      case "ZERO_RESULTS":
      case "NOT_FOUND": return { code: "metadata_missing" };
      case "OVER_DAILY_LIMIT":
      case "OVER_QUERY_LIMIT": return { code: "metadata_quota" };
      case "REQUEST_DENIED": return { code: "metadata_denied" };
      case "UNKNOWN_ERROR": return { code: "metadata_unavailable" };
      default: return { code: "metadata_invalid" };
    }
  } catch (e) {
    if (signal.aborted || (e instanceof Error && e.name === "TimeoutError"))
      return { code: "metadata_timeout" };
    return { code: e instanceof SyntaxError ? "metadata_invalid" : "metadata_network" };
  }
}

export async function verifyGeoMetadata(fetcher: typeof fetch, key: string, pano: string):
  Promise<Check & { retried?: GeoReason }> {
  const url = "https://maps.googleapis.com/maps/api/streetview/metadata?" +
    new URLSearchParams({ pano, key });
  const first = await lookup(fetcher, url);
  if (!("code" in first) ||
      !["metadata_network", "metadata_timeout", "metadata_unavailable"].includes(first.code))
    return first;
  await new Promise(resolve => setTimeout(resolve, 220));
  return { ...await lookup(fetcher, url), retried: first.code };
}
