// Coordinates in metres, headings clockwise from -Z. Map credits in
// src/assets/gp-tracks-LICENSE.txt. No rendering dependencies in this module.
import calendar from './calendar.json' with { type: 'json' };
import routes from './routes.json' with { type: 'json' };

const profiles = new Map();
const wrap = (s, length) => s - Math.floor(s / length) * length;
const lerp = (a, b, u) => a + (b - a) * u;
function ease(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function profile(track) {
  const { key, width, length } = track;
  if (profiles.has(key)) return profiles.get(key);
  const { dd, winding } = routes[key];
  const n = dd.length / 4;
  const path = [];
  // Lossless second differences keep all 23 circuits in a single small file.
  const v = [0, 0, 0, 0],
    coord = [0, 0, 0, 0];
  for (let i = 0; i < dd.length; i += 4) {
    for (let j = 0; j < 4; j++) coord[j] += v[j] += dd[i + j];
    const h = coord[3] * 1e-6;
    path.push({
      x: coord[0] * 0.001,
      y: coord[1] * 0.001,
      z: coord[2] * 0.001,
      h,
      dx: Math.sin(h),
      dz: -Math.cos(h),
    });
  }
  const rotation = 2 * Math.PI * winding;
  path.push({ ...path[0], h: rotation });
  // Hermite tangents on both sides of the finish share a value even for
  // lengths that aren't multiples of the 4 m spacing.
  for (let i = 0; i < n; i++) {
    const prev = path[i ? i - 1 : n - 1],
      next = path[i + 1];
    const ds = i === 0 || i === n - 1 ? length - dd.length + 8 : 8;
    path[i].grade = (next.y - prev.y) / ds;
    path[i].curvature = (next.h - prev.h + (i ? 0 : rotation)) / ds;
  }
  for (let i = 0; i < n; i++) {
    let curve = 0;
    for (let j = -11; j <= 11; j++) curve += ((12 - Math.abs(j)) * path[(i + j + n) % n].curvature) / 144;
    // Open up gravel traps on the outside of a corner. In a hairpin
    // keep the inner rail well inside the local radius of curvature.
    path[i].left = width * 0.5 + 4.7 + 11 * ease(curve * 90);
    path[i].right = width * 0.5 + 4.7 + 11 * ease(-curve * 90);
  }
  path[n] = { ...path[0], h: rotation };
  profiles.set(key, path);
  return path;
}

export const tracks = calendar.map((info) => ({ ...info, length: routes[info.key].length }));

export function point(track, s, d = 0) {
  return interpolate(track, s, d, false);
}

// Летящим осколкам нужна только высота. Для них можно пропустить
// вычисление курса, бокового смещения и создание объекта точки.
export function roadHeight(track, s) {
  return interpolate(track, s, 0, true);
}

function interpolate(track, s, d, heightOnly) {
  const path = profile(track);
  const a = wrap(s, track.length);
  const i = Math.floor(a * 0.25);
  const p = path[i],
    q = path[i + 1];
  const ds = Math.min(4, track.length - i * 4);
  const t = (a - i * 4) / ds;
  const u = t * t * (3 - 2 * t);
  const k = ds * t * (1 - t),
    v = k * (1 - t),
    w = -k * t;
  const y = lerp(p.y, q.y, u) + v * p.grade + w * q.grade;
  if (heightOnly) return y;
  const h = lerp(p.h, q.h, u) + v * p.curvature + w * q.curvature;
  return {
    x: lerp(p.x, q.x, u) + v * p.dx + w * q.dx + d * Math.cos(h),
    y,
    z: lerp(p.z, q.z, u) + v * p.dz + w * q.dz + d * Math.sin(h),
    h,
    grade: lerp(p.grade, q.grade, t),
    curvature: lerp(p.curvature, q.curvature, t),
  };
}

// Signed distance to the timing line throughout the pit complex.
export function pitProgress(track, s) {
  return wrap(s + track.length / 2, track.length) - track.length / 2;
}

// Signed metres from the finish. The dotted line becomes a solid wall only
// between these two points. Rendering, manual entry and collision use them all.
export const PIT_WALL_START = -150;
export const PIT_WALL_END = 120;
export const PIT_FLARE = 32;
export const PIT_ENTRY_MARGIN = 12;
export const pitDivider = (track) => track.width * 0.5 + 2;

export function pitApron(track, r) {
  return (
    ease((r + track.pitIn + PIT_FLARE) / (2 * PIT_FLARE)) *
    ease((track.pitOut + PIT_FLARE - r) / (2 * PIT_FLARE))
  );
}

// Cars can cross the painted shoulder before the wall starts and after it ends.
export function onPitApron(track, s, d) {
  if (!track.pitIn || d * track.pitSide <= track.width * 0.5) return false;
  const r = pitProgress(track, s);
  return (
    (r >= -track.pitIn - PIT_ENTRY_MARGIN && r < PIT_WALL_START) || (r >= PIT_WALL_END && r <= track.pitOut)
  );
}

export function pitOffset(track, s) {
  const r = pitProgress(track, s);
  const enter = ease((r + track.pitIn) / (track.pitIn + PIT_WALL_START));
  const leave = ease((track.pitOut - r) / (track.pitOut - PIT_WALL_END));
  return track.pitSide * (track.width * 0.5 + 7) * enter * leave;
}

// Unsigned distance to the collision face of the barrier on the given
// side. In the box area this is the wall separating the pit lane and grid.
export function barrier(track, s, side) {
  const path = profile(track);
  const a = wrap(s, track.length),
    i = Math.floor(a * 0.25);
  const prop = side > 0 ? 'right' : 'left';
  const verge =
    track.key === 'monaco'
      ? 1.87
      : track.key === 'baku'
        ? 2.21
        : track.key === 'vegas' || track.key === 'singapore'
          ? 2.9
          : 0;
  const base = verge
    ? track.width * 0.5 + verge
    : lerp(path[i][prop], path[i + 1][prop], (a - i * 4) / Math.min(4, track.length - i * 4));
  const r = pitProgress(track, a);
  const inside = ease((r + track.pitIn + 90) / 90) * ease((track.pitOut + 90 - r) / 90);
  return lerp(base, side === track.pitSide ? pitDivider(track) : track.width * 0.5 + 3.8, inside);
}

// The outer rail curves away from the racetrack before the PIT sign.
export function outerBarrier(track, s, side) {
  const edge = barrier(track, s, side);
  return side === track.pitSide ? edge + 10.4 * pitApron(track, pitProgress(track, s)) : edge;
}
