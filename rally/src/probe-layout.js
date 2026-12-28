// A tile stores a full sphere in octahedral projection. Shared by the
// offline baker and WebGL so rounding the lap never leaves a seam at s = 0.
export const PROBE_EDGE = 40;
export const PROBE_COLUMNS = 16;
export const PROBE_PEAK = 6;
// The strip next to the sphere tiles stores the blurred horizon per station.
// Pad to a multiple of four for WebP and duplicate the seam at both axes.
export const HORIZON = 32;
export const PROBE_WIDTH = PROBE_EDGE * PROBE_COLUMNS + HORIZON + 4;
export const probeCount = (length) => Math.ceil(length / 18);

export function probePair(s, length, loop, out) {
  const count = probeCount(length);
  const x = (s / length) * count;
  const u = loop ? x - count * Math.floor(x / count) : Math.max(0, Math.min(count - 1, x));
  // A tiny negative start-line coordinate can round to exactly count.
  // Interpolate to the first tile without indexing past the last one.
  const i = Math.min(count - 1, Math.max(0, Math.floor(u)));
  const j = i + 1 < count ? i + 1 : loop ? 0 : i;
  const h = u - i;
  out.x = i;
  out.y = j;
  out.z = h * h * (3 - 2 * h);
  return out;
}
