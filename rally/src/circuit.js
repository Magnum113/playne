import points from './loop.json' with { type: 'json' };
import shops from './shop-sites.json' with { type: 'json' };
import { lerp } from './course.js';

export const LAP = points.length * 2;
export const LAPS = 2;
export const DISTANCE = LAPS * LAP;
export const EDGE = 8.04;
export function wrap(s) {
  // При возврате на старт s бывает на доли пикометра меньше нуля.
  // В таком случае разность округляется ровно до LAP, за пределы массива.
  const at = s - Math.floor(s / LAP) * LAP;
  return at >= LAP ? LAP - Number.EPSILON * LAP : at;
}
export const progress = (car) => car.s ?? -car.z;

// В браузере, Blender и проверочном заезде сервера одна и та же ось.
// Полный угол непрерывен и на шве карты, и при переходе через ±π.
const angles = [];
for (const [, , , c, s] of points) {
  const last = angles.at(-1) ?? 0;
  let a = Math.atan2(s, c);
  a += 2 * Math.PI * Math.round((last - a) / (2 * Math.PI));
  angles.push(a);
}
angles.push(angles[0] + Math.PI * 2);

export function curve(s) {
  const i = wrap(s) * 0.5;
  const n = Math.floor(i);
  return lerp(points[n][5], points[(n + 1) % points.length][5], i - n);
}

export function road(s, d = 0) {
  const t = wrap(s) * 0.5,
    n = Math.floor(t),
    f = t - n;
  const a = points[n],
    b = points[(n + 1) % points.length];
  const cos = lerp(a[3], b[3], f),
    sin = lerp(a[4], b[4], f);
  return {
    x: lerp(a[0], b[0], f) + cos * d,
    y: lerp(a[1], b[1], f),
    z: lerp(a[2], b[2], f) + sin * d,
    angle: lerp(angles[n], angles[n + 1], f) + Math.floor(s / LAP) * Math.PI * 2,
    slope: (b[1] - a[1]) * 0.5,
    sin,
    cos,
  };
}

// Сужения оставляют несколько траекторий для обгона. Разрушение общее
// для всех четырёх участников, призрак на эти предметы не влияет.
const sizes = {
  Cone: [0.28, 0.29, 0.028],
  Drum: [0.44, 0.44, 0.105],
  Crate: [0.64, 0.62, 0.15],
  Board: [1.06, 0.16, 0.085],
  Sign: [0.78, 0.35, 0.117],
  Window: [0.11, 2.58, 0.159],
};
export const obstacles = [];
function prop(s, d, type) {
  const [width, depth, drag] = sizes[type];
  obstacles.push({ s, d, type, width, depth, drag });
}
for (const [s, side, type] of [
  [53, 1, 'Crate'],
  [124, -1, 'Board'],
  [208, 1, 'Drum'],
  [279, -1, 'Sign'],
  [383, 1, 'Board'],
  [451, -1, 'Crate'],
  [544, 1, 'Drum'],
  [611, -1, 'Board'],
  [694, 1, 'Drum'],
  [756, -1, 'Sign'],
  [863, 1, 'Board'],
  [957, -1, 'Crate'],
  [1046, 1, 'Drum'],
  [1117, -1, 'Sign'],
  [1217, 1, 'Crate'],
  [1321, -1, 'Drum'],
  [1381, 1, 'Board'],
  [1497, -1, 'Crate'],
  [1618, 1, 'Board'],
  [1735, -1, 'Sign'],
  [1820, 1, 'Drum'],
  [1908, -1, 'Board'],
]) {
  const inset = s % 3 === 0 ? 4.65 : 5.79;
  for (let j = 0; j < 3; j++) prop(s - 14 + j * 5, side * (7.2 - ((7.2 - inset) * (j + 1)) / 3), 'Cone');
  prop(s, side * inset, type);
  if (type !== 'Board') prop(s + 1.6, side * 7.18, type);
  if (type === 'Crate' || type === 'Drum') prop(s + 3.2, side * inset, type);
}
for (let i = 0; i < 5; i++) {
  prop(326 + i * 5, -6.73 + i * 0.97, 'Cone');
  prop(1540 + i * 5, 6.73 - i * 0.97, 'Cone');
}
for (const [s, side] of shops) prop(s, 8.48 * side, 'Window');
obstacles.sort((a, b) => a.s - b.s);
