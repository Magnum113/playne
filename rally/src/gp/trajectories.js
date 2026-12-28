import { hash } from '../course.js';

// A burst can outlive its source car. Freeze its direction and random
// velocities once, then evaluate the original motion at the race clock.
const sparkSize = 5;
const chipSize = 5;
export function trajectories() {
  const create = () => ({ sparks: new Float64Array(35 * sparkSize), chips: new Float64Array(48 * chipSize) });
  const free = Array.from({ length: 12 }, create);

  function release(event) {
    if (!event.path) return;
    if (free.length < 24) free.push(event.path);
    event.path = null;
  }

  function get(event) {
    if (event.path) return event.path;
    const path = free.pop() ?? create();
    const p = event.pose;
    const sx = Math.sin(p.h),
      sz = -Math.cos(p.h),
      side = event.side || 1;
    const shift = event.skid ? -1.26 : event.location === 'rear' ? -2.03 : 1.9;
    path.s = event.s + shift;
    path.x = p.x + sx * shift - sz * side * (event.skid ? 0.42 : 0.74);
    path.z = p.z + sz * shift + sx * side * (event.skid ? 0.42 : 0.74);
    path.n = event.skid ? 9 : 35;
    for (let k = 0; k < path.n; k++) {
      const w = k * 13.8 + event.s,
        i = k * sparkSize;
      const along = event.v * (0.21 + hash(w + 4) * 0.38);
      const sideways = (hash(w + 1) - 0.5) * (event.skid ? 2 : 11);
      path.sparks[i] = 0.18 + hash(w) * 0.29;
      path.sparks[i + 1] = along * sx - sideways * sz;
      path.sparks[i + 2] = hash(w + 7) * (event.skid ? 1.7 : 4);
      path.sparks[i + 3] = along * sz + sideways * sx;
      path.sparks[i + 4] = p.grade * along;
    }
    // A maximum of two special parts can precede the 180 carbon fragments.
    path.count = event.skid ? 0 : Math.min(182, Math.floor(2 + event.impact * 0.63));
    if (path.count * chipSize > path.chips.length) path.chips = new Float64Array(path.count * chipSize);
    for (let j = 0; j < path.count; j++) {
      const seed = j * 31.92 + event.s,
        i = j * chipSize;
      const dx = (hash(seed + 14) - 0.5) * 7.5;
      const dz = event.v * (0.36 + 0.32 * hash(seed + 1));
      path.chips[i] = 1.44 + hash(seed) * 4;
      path.chips[i + 1] = sx * dz - sz * dx;
      path.chips[i + 2] = dz;
      path.chips[i + 3] = sz * dz + sx * dx;
      path.chips[i + 4] = 5 + 19 * hash(seed + 2);
    }
    event.path = path;
    return path;
  }
  return { get, release };
}
