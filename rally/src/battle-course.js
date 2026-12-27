import { tracks, point, barrier } from './gp/tracks.js';
import { byCircuit } from './battle-routes.js';

// Immutable, per-circuit geometry. Several verification jobs can run concurrently.
// Use exactly the same heights, heading and barriers as the drawn GP track.
const cache = new Map();
export function battleCourse(key) {
  if (!byCircuit(key)) throw Error('Нет такой боевой трассы');
  if (cache.has(key)) return cache.get(key);
  const venue = tracks.find((t) => t.key === key);
  const length = venue.length;
  const half = venue.width / 2;
  const wrap = (s) => {
    const value = s - Math.floor(s / length) * length;
    return value >= length ? 0 : value;
  };
  const road = (s, d = 0) => {
    const p = point(venue, wrap(s), d);
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      angle: p.h,
      cos: Math.cos(p.h),
      sin: Math.sin(p.h),
      slope: p.grade,
      curvature: p.curvature,
    };
  };
  const curve = (s) => point(venue, wrap(s)).curvature;
  const wall = (s, side) => barrier(venue, wrap(s), side);
  const separation = (ds) => ds - Math.round(ds / length) * length;
  const step = length / Math.ceil(length / 4);
  const rails = [-1, 1].map((side) =>
    Array.from({ length: Math.ceil(length / 4) }, (_, j) => {
      const s = j * step;
      const p = road(s, side * wall(s, side));
      return { x: p.x, y: p.z };
    }),
  );
  function filterContacts(world, cars) {
    // At crossovers (Suzuka) or close hairpins, XZ can coincide on two
    // different sections of road. Only the local section is solid.
    world.on('pre-solve', (contact) => {
      const i = contact.getFixtureA().getBody().getUserData();
      const j = contact.getFixtureB().getBody().getUserData();
      if (i >= 0 && j >= 0) {
        if (Math.abs(cars[i].y - cars[j].y) > 2.4) contact.setEnabled(false);
      } else {
        const car = cars[Math.max(i, j)];
        const at = i < 0 ? contact.getChildIndexA() : contact.getChildIndexB();
        if (Math.abs(separation(car.s - at * step)) > 28) contact.setEnabled(false);
      }
    });
  }
  const course = { venue, key, length, half, road, curve, wrap, separation, wall, rails, filterContacts };
  cache.set(key, course);
  return course;
}
