import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { verifyGeoMetadata } from "../server/geo-metadata";

const request = vi.fn<typeof fetch>();
const read = () => verifyGeoMetadata(request, "test-key", "pano");
const ok = { status: "OK", location: { lat: 18, lng: 42, extra: true } };
beforeEach(() => vi.useFakeTimers());
afterEach(() => { request.mockReset(); vi.useRealTimers(); });

it.each([
  ["ZERO_RESULTS", "metadata_missing"], ["NOT_FOUND", "metadata_missing"],
  ["OVER_QUERY_LIMIT", "metadata_quota"], ["OVER_DAILY_LIMIT", "metadata_quota"],
  ["REQUEST_DENIED", "metadata_denied"], ["INVALID_REQUEST", "metadata_invalid"],
])("does not multiply permanent errors or quota usage on %s", async (status, code) => {
  request.mockResolvedValueOnce(Response.json({ status, error_message: "private" }));
  expect(await read()).toEqual({ code });
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([[401, "metadata_denied"], [403, "metadata_denied"], [429, "metadata_quota"]] as const)(
  "does not retry HTTP %i", async (status, code) => {
    request.mockResolvedValueOnce(new Response("", { status }));
    expect(await read()).toEqual({ code });
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("retries one transient 503 and exposes only validated coordinates and a safe code", async () => {
  request.mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(Response.json(ok));
  const result = read();
  await vi.advanceTimersByTimeAsync(400);
  expect(await result).toEqual({ actual: { lat: 18, lng: 42 }, retried: "metadata_unavailable" });
  expect(request).toHaveBeenCalledTimes(2);
});

it("distinguishes a timeout and a network failure and stops after two attempts", async () => {
  request.mockRejectedValueOnce(new DOMException("private", "TimeoutError"))
    .mockRejectedValueOnce(new TypeError("private"));
  const result = read();
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toEqual({ code: "metadata_network", retried: "metadata_timeout" });
  expect(request).toHaveBeenCalledTimes(2);
});

it("rejects malformed or out-of-range Google coordinates", async () => {
  request.mockResolvedValueOnce(Response.json({ status: "OK", location: { lat: 91, lng: 15 } }));
  expect(await read()).toEqual({ code: "metadata_invalid" });
});
