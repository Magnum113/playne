import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rnd } from './course.js';

const dark = 0x20232b,
  black = 0x090d14,
  steel = 0x626e80,
  edge = 0xabb9c5;
const gold = 0xe9a942,
  hot = 0xff561e,
  red = 0xb52c22,
  cold = 0x34dabd,
  brass = 0xc48137;
const TAU = Math.PI * 2;

// Бесшовная матрица высот: прокат металла, царапины и точки коррозии.
// Зелёный канал второй карты управляет шириной блика независимо от цвета.
function brushed() {
  const size = 256,
    random = rnd(9736),
    h = new Float32Array(size * size);
  const at = (x, y) => ((y & 255) << 8) | (x & 255);
  const normals = new Uint8Array(size * size * 4),
    wear = new Uint8Array(normals.length);
  for (let y = 0; y < size; y++) {
    const stripe = 0.1 * (random() - 0.5);
    for (let x = 0; x < size; x++) h[at(x, y)] = stripe + random() * 0.093;
  }
  for (let j = 0; j < 620; j++) {
    const x = random() * 256,
      y = random() * 256,
      length = 2 + 23 * random() ** 3;
    const slope = random() - 0.5;
    for (let k = 0; k < length; k++) h[at(x + k, y + slope * k)] -= 0.21 * Math.sin((k / length) * Math.PI);
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = at(x, y),
        dx = h[at(x - 1, y)] - h[at(x + 1, y)],
        dy = h[at(x, y - 1)] - h[at(x, y + 1)];
      const s = 127 / Math.hypot(dx, dy, 1);
      normals.set([128 + s * dx, 128 + s * dy, 128 + s, 255], k * 4);
      const v = T.MathUtils.clamp(141 + 430 * h[k], 52, 251);
      wear.set([255, v, 255, 255], k * 4);
    }
  function map(data) {
    const tex = new T.DataTexture(data, size, size);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.anisotropy = 16;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }
  return { normalMap: map(normals), roughnessMap: map(wear) };
}

// Цвет, затенение снизу и протёртые кромки запекаются в вершины.
// После склейки на деталь приходится одна команда отрисовки.
export function builder() {
  const pieces = [];
  function add(g, color, x, y, z, ax = 0, ay = 0, az = 0) {
    if (g.index) g = g.toNonIndexed();
    const { position, normal, uv } = g.attributes;
    const rgb = new T.Color(color);
    const data = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const bevel =
        1 - Math.max(Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i)));
      const v = bevel * 0.145;
      data[3 * i] = rgb.r + v;
      data[3 * i + 1] = rgb.g + v;
      data[3 * i + 2] = rgb.b + v;
      // Координаты текстуры не зависят от положения всей машины в мире.
      uv.setXY(i, uv.getX(i) + x * 3, uv.getY(i) + z * 2);
    }
    g.setAttribute('color', new T.BufferAttribute(data, 3));
    g.rotateX(ax).rotateY(ay).rotateZ(az).translate(x, y, z);
    pieces.push(g);
  }
  function box(color, x, y, z, w, h, d, radius = 0, pitch = 0, tilt = 0) {
    add(
      radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new T.BoxGeometry(w, h, d),
      color,
      x,
      y,
      z,
      pitch,
      0,
      tilt,
    );
  }
  function tube(color, x, y, z, r, d, end = r, sides = 12) {
    add(new T.CylinderGeometry(end, r, d, sides), color, x, y, z, -Math.PI / 2);
  }
  function disc(color, x, y, z, r, h, top = r) {
    add(new T.CylinderGeometry(top, r, h, 16), color, x, y, z);
  }
  function rod(color, from, to, r, end = r, sides = 8) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to),
      axis = b.clone().sub(a);
    const geo = new T.CylinderGeometry(end, r, axis.length(), sides);
    geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize()));
    a.lerp(b, 0.5);
    add(geo, color, a.x, a.y, a.z);
  }
  // Пластины с фаской, в координатах борта (z,y) или торца (x,y).
  function plate(color, outline, at, depth = 0.02, side = true, bevel = 0.004) {
    const shape = new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y)));
    const geo = new T.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -depth / 2);
    if (side) add(geo, color, at, 0, 0, 0, -Math.PI / 2);
    else add(geo, color, 0, 0, at);
  }
  function done() {
    const geo = mergeGeometries(pieces);
    for (const p of pieces) p.dispose();
    return geo;
  }
  return { box, tube, disc, rod, plate, add, done };
}

function rack() {
  const { box, disc, done } = builder();
  for (const x of [-0.61, 0.61]) {
    box(black, x, -0.028, 0, 0.132, 0.13, 0.81, 0.03);
    for (const z of [-0.31, 0.31]) box(steel, x, -0.025, z, 0.155, 0.16, 0.11, 0.016);
    disc(dark, x, 0.09, 0, 0.238, 0.09, 0.19);
    disc(edge, x, 0.14, 0, 0.146, 0.025);
    disc(black, x, 0.19, 0, 0.152, 0.121);
    disc(gold, x, 0.224, 0, 0.16, 0.045);
    disc(steel, x, 0.27, 0, 0.161, 0.065, 0.197);
  }
  for (const z of [-0.21, 0.21]) {
    box(steel, 0, 0.03, z, 1.63, 0.09, 0.113, 0.023);
    for (const x of [-0.8, 0.8]) box(dark, x, 0.03, z, 0.087, 0.095, 0.13, 0.017);
  }
  box(dark, 0, 0.064, 0, 0.51, 0.09, 0.53, 0.02);
  for (let n = -3; n <= 3; n++) box(steel, 0, 0.12, n * 0.055, 0.33, 0.022, 0.025);
  return done();
}

// Все модели смотрят по локальной оси −Z, по ходу движения.
function weapon(id) {
  const { box, tube, disc, plate, rod, done } = builder();
  box(dark, 0, -0.065, 0, 0.277, 0.185, 0.31, 0.027);
  for (const s of [-1, 1]) {
    box(steel, s * 0.135, -0.02, 0, 0.042, 0.116, 0.255, 0.012);
    box(gold, s * 0.159, -0.02, 0, 0.013, 0.049, 0.125);
  }
  if (id === 0) {
    const wood = 0xb04e21;
    box(wood, 0, -0.026, 0.41, 0.127, 0.174, 0.45, 0.033, 0.12);
    box(dark, 0, -0.046, 0.627, 0.14, 0.195, 0.051, 0.016, 0.12);
    box(black, 0, 0.018, -0.042, 0.15, 0.18, 0.58, 0.019);
    tube(steel, 0, 0.101, 0.019, 0.074, 0.39);
    box(wood, 0, 0.012, -0.47, 0.186, 0.151, 0.396, 0.031);
    tube(dark, 0, 0.092, -0.476, 0.045, 0.49);
    tube(steel, 0, 0, -0.79, 0.04, 0.39);
    tube(dark, 0, 0, -0.986, 0.055, 0.137);
    tube(black, 0, 0, -1.057, 0.036, 0.008);
    box(steel, 0, 0.061, -0.91, 0.048, 0.173, 0.051, 0.006);
    for (let n = 0; n < 5; n++) {
      box(black, 0, 0.073, -0.347 - n * 0.064, 0.19, 0.026, 0.031);
      box(steel, 0, -0.074 - n * 0.043, -0.182 - n * n * 0.006, 0.119, 0.067, 0.13, 0.006, 0.09 * n);
    }
    box(dark, 0, 0.162, -0.06, 0.089, 0.034, 0.11, 0.007);
  } else if (id === 1) {
    tube(dark, 0, 0, 0.06, 0.211, 0.71);
    for (const z of [-0.314, 0.31]) tube(steel, 0, 0, z, 0.223, 0.084);
    tube(black, 0, 0, 0.377, 0.184, 0.104);
    tube(brass, 0, 0, 0.441, 0.125, 0.025);
    tube(dark, 0, 0, 0.462, 0.083, 0.025);
    for (let n = 0; n < 12; n++) {
      const a = (n * TAU) / 12;
      box(
        n % 3 === 0 ? gold : steel,
        Math.cos(a) * 0.209,
        Math.sin(a) * 0.209,
        0.021,
        0.027,
        0.035,
        0.458,
        0,
        0,
        a,
      );
    }
    for (const x of [-0.215, 0.215]) box(dark, x, -0.041, 0.02, 0.072, 0.18, 0.36, 0.02);
  } else if (id === 2) {
    for (const s of [-1, 1]) {
      const x = s * 0.119;
      box(steel, x, 0, -0.038, 0.211, 0.21, 0.742, 0.027);
      box(dark, x, 0.09, -0.288, 0.16, 0.063, 0.65, 0.012);
      box(black, x, 0, -0.474, 0.183, 0.14, 0.44, 0.019);
      box(dark, x, 0.02, 0.276, 0.191, 0.163, 0.28, 0.018);
      box(hot, x, 0.024, 0.42, 0.124, 0.057, 0.02);
      box(gold, x, 0.122, 0.058, 0.17, 0.03, 0.26, 0.01);
      for (let n = 0; n < 5; n++) box(steel, x, 0.1, -0.35 - n * 0.06, 0.169, 0.067, 0.023);
      tube(dark, x, 0, -0.742, 0.061, 0.24);
      tube(steel, x, 0, -0.837, 0.07, 0.082);
      tube(black, x, 0, -0.88, 0.05, 0.009);
    }
  } else if (id === 3) {
    const olive = 0x657248;
    tube(olive, 0, 0, -0.107, 0.177, 1.42, 0.177, 20);
    tube(steel, 0, 0, 0.56, 0.235, 0.273, 0.15, 20);
    tube(black, 0, 0, 0.7, 0.196, 0.009, 0.196, 20);
    for (const z of [-0.784, -0.34, 0.27, 0.67]) tube(dark, 0, 0, z, z > 0.6 ? 0.235 : 0.201, 0.087);
    for (const z of [-0.662, -0.597, 0.349]) tube(gold, 0, 0, z, 0.181, 0.032);
    tube(black, 0, 0, -0.83, 0.159, 0.014);
    tube(hot, 0, 0, -0.906, 0.12, 0.19, 0.008);
    box(dark, 0, 0.181, -0.06, 0.121, 0.09, 0.16, 0.014);
    tube(steel, 0, 0.241, -0.08, 0.051, 0.383);
    tube(cold, 0, 0.241, 0.116, 0.04, 0.01);
  } else if (id === 4) {
    box(dark, 0, 0, -0.075, 0.555, 0.418, 1.03, 0.055);
    box(0xc64520, 0, 0, -0.061, 0.572, 0.432, 0.63, 0.041);
    for (const z of [-0.373, 0.23]) box(steel, 0, 0, z, 0.586, 0.446, 0.083, 0.037);
    for (const x of [-0.133, 0.133])
      for (const y of [-0.095, 0.095]) {
        tube(steel, x, y, -0.573, 0.103, 0.21);
        tube(black, x, y, -0.688, 0.091, 0.031);
        tube(0xf4d9b5, x, y, -0.744, 0.072, 0.123);
        tube(hot, x, y, -0.851, 0.072, 0.138, 0.007);
        tube(black, x, y, 0.445, 0.089, 0.08);
        tube(0x9c3d20, x, y, 0.491, 0.059, 0.017);
        tube(black, x, y, 0.507, 0.04, 0.023);
      }
    for (let i = 0; i < 5; i++) box(black, 0, 0.22, 0.086 - i * 0.077, 0.392, 0.016, 0.04);
  } else {
    tube(0x354752, 0, 0, 0.117, 0.242, 0.61, 0.242, 18);
    for (let n = 0; n < 8; n++) {
      const phase = (n * TAU) / 8,
        x = Math.cos(phase) * 0.182,
        y = Math.sin(phase) * 0.182;
      tube(dark, x, y, 0.106, 0.077, 0.54);
      tube(brass, x, y, 0.431, 0.052, 0.052);
    }
    tube(steel, 0, 0, -0.38, 0.147, 0.59);
    for (const z of [-0.214, -0.4, -0.602, -0.687]) tube(dark, 0, 0, z, 0.175, 0.073);
    tube(gold, 0, 0, -0.49, 0.15, 0.083);
    tube(black, 0, 0, -0.731, 0.125, 0.019);
    tube(steel, 0, 0, 0.431, 0.126, 0.1);
  }
  // У каждого корпуса свой характер даже в зеркале заднего вида.
  const cream = 0xffe6ac,
    amber = 0xff8e00,
    violet = 0x8146ef,
    acid = 0xc1ff39;
  for (const s of [-1, 1]) {
    if (id === 0) {
      // Бронированная ствольная коробка с хребтом и выгнутым магазином.
      plate(
        red,
        [
          [-0.27, 0.14],
          [0.13, 0.14],
          [0.21, 0.06],
          [0.16, -0.07],
          [-0.25, -0.06],
        ],
        s * 0.116,
        0.065,
      );
      plate(
        gold,
        [
          [-0.265, 0.103],
          [0.18, 0.103],
          [0.1, 0.07],
          [-0.26, 0.07],
        ],
        s * 0.154,
        0.017,
      );
      for (let j = 0; j < 3; j++)
        plate(
          black,
          [
            [0.048 - j * 0.072, 0.044],
            [0.09 - j * 0.072, 0.044],
            [0.035 - j * 0.072, -0.033],
            [-0.007 - j * 0.072, -0.033],
          ],
          s * 0.154,
          0.015,
        );
      rod(gold, [s * 0.11, 0.052, -0.188], [s * 0.17, 0.227, -0.044], 0.056, 0.035);
      rod(cream, [s * 0.17, 0.227, -0.044], [s * 0.18, 0.24, 0.167], 0.036, 0.001);
      plate(
        0xb93519,
        [
          [0.184, 0.061],
          [0.608, 0.091],
          [0.605, -0.092],
          [0.295, -0.048],
        ],
        s * 0.066,
        0.048,
      );
      for (let j = 0; j < 3; j++) box(gold, s * 0.094, 0.014, -0.45 - j * 0.069, 0.028, 0.106, 0.019);
      plate(
        dark,
        [
          [-0.09, -0.092],
          [-0.275, -0.085],
          [-0.281, -0.201],
          [-0.418, -0.31],
          [-0.347, -0.366],
          [-0.196, -0.27],
        ],
        s * 0.064,
        0.04,
      );
      plate(
        brass,
        [
          [-0.258, -0.135],
          [-0.228, -0.157],
          [-0.236, -0.211],
          [-0.33, -0.304],
          [-0.357, -0.296],
          [-0.26, -0.193],
        ],
        s * 0.089,
        0.015,
      );
    } else if (id === 1) {
      // Рёбра кожуха и лента патронов вокруг барабана.
      plate(
        amber,
        [
          [-0.35, 0.122],
          [-0.25, 0.214],
          [0.263, 0.187],
          [0.392, 0.057],
          [0.32, -0.109],
          [-0.269, -0.096],
        ],
        s * 0.222,
        0.078,
      );
      plate(
        black,
        [
          [-0.326, 0.083],
          [-0.246, 0.152],
          [0.226, 0.143],
          [0.317, 0.067],
          [0.208, -0.029],
          [-0.28, -0.022],
        ],
        s * 0.271,
        0.011,
      );
      for (let j = 0; j < 4; j++) {
        const z = -0.21 + j * 0.1;
        plate(
          j === 3 ? cold : amber,
          [
            [z, 0.037],
            [z + 0.053, 0.032],
            [z + 0.123, 0.117],
            [z + 0.063, 0.117],
          ],
          s * 0.282,
          0.012,
        );
      }
      plate(
        dark,
        [
          [-0.303, 0.139],
          [-0.144, 0.247],
          [0.307, 0.347],
          [0.25, 0.155],
        ],
        s * 0.143,
        0.055,
      );
      plate(
        cold,
        [
          [-0.127, 0.224],
          [0.25, 0.317],
          [0.172, 0.237],
        ],
        s * 0.176,
        0.01,
      );
    } else if (id === 2) {
      plate(
        violet,
        [
          [-0.683, 0.08],
          [-0.356, 0.165],
          [0.306, 0.195],
          [0.446, 0.013],
          [0.365, -0.129],
          [-0.491, -0.116],
        ],
        s * 0.212,
        0.095,
      );
      plate(
        black,
        [
          [-0.638, 0.044],
          [-0.401, 0.099],
          [0.318, 0.134],
          [0.197, -0.04],
          [-0.49, -0.072],
        ],
        s * 0.269,
        0.014,
      );
      plate(
        acid,
        [
          [-0.529, 0.039],
          [-0.275, 0.033],
          [0.208, 0.09],
          [-0.191, -0.017],
        ],
        s * 0.28,
        0.015,
      );
      plate(
        violet,
        [
          [-0.34, 0.113],
          [0.476, 0.311],
          [0.245, 0.117],
        ],
        s * 0.18,
        0.047,
      );
      plate(
        acid,
        [
          [-0.28, 0.157],
          [0.478, 0.341],
          [0.379, 0.277],
        ],
        s * 0.181,
        0.06,
      );
      tube(gold, s * 0.119, 0, -0.726, 0.079, 0.057);
      tube(violet, s * 0.119, 0, -0.854, 0.089, 0.056);
      tube(black, s * 0.119, 0, -0.89, 0.067, 0.028);
    } else if (id === 3) {
      // «Пасть» крупного снаряда.
      plate(
        0xe44722,
        [
          [-0.746, 0.135],
          [0.39, 0.133],
          [0.158, -0.129],
          [-0.689, -0.122],
        ],
        s * 0.167,
        0.045,
      );
      plate(
        black,
        [
          [-0.737, 0.015],
          [-0.258, 0.044],
          [-0.41, -0.112],
          [-0.703, -0.104],
        ],
        s * 0.198,
        0.015,
      );
      for (let j = 0; j < 5; j++) {
        const z = -0.705 + j * 0.075;
        plate(
          cream,
          [
            [z, 0.016],
            [z + 0.063, 0.023],
            [z + 0.049, -0.037],
          ],
          s * 0.211,
          0.008,
          true,
          0.001,
        );
      }
      plate(
        cream,
        [
          [-0.574, 0.052],
          [-0.326, 0.117],
          [-0.396, 0.055],
        ],
        s * 0.206,
        0.009,
      );
      for (let j = 0; j < 3; j++) box(gold, s * 0.196, 0.013, -0.092 + j * 0.065, 0.02, 0.169, 0.029);
      plate(
        dark,
        [
          [0.24, 0],
          [0.736, 0.34],
          [0.596, 0.043],
          [0.667, -0.106],
          [0.329, -0.034],
        ],
        s * 0.117,
        0.065,
      );
    } else if (id === 4) {
      plate(
        0xf34917,
        [
          [-0.52, 0.022],
          [-0.343, 0.25],
          [0.16, 0.228],
          [0.379, 0.094],
          [0.22, -0.179],
          [-0.323, -0.173],
        ],
        s * 0.284,
        0.07,
      );
      plate(
        0x15192a,
        [
          [-0.506, 0.041],
          [-0.212, 0.169],
          [0.257, 0.121],
          [0.085, -0.105],
          [-0.361, -0.112],
        ],
        s * 0.329,
        0.018,
      );
      plate(
        cream,
        [
          [-0.418, 0.06],
          [-0.268, 0.101],
          [-0.235, 0.028],
        ],
        s * 0.343,
        0.009,
      );
      for (let j = 0; j < 3; j++) {
        const z = -0.16 + 0.084 * j;
        plate(
          amber,
          [
            [z, -0.059],
            [z + 0.063, -0.059],
            [z + 0.171, 0.097],
            [z + 0.112, 0.099],
          ],
          s * 0.345,
          0.015,
        );
      }
      plate(
        hot,
        [
          [-0.26, 0.157],
          [0.488, 0.383],
          [0.326, 0.114],
        ],
        s * 0.217,
        0.051,
      );
      plate(
        cream,
        [
          [-0.118, 0.224],
          [0.449, 0.36],
          [0.367, 0.306],
        ],
        s * 0.25,
        0.015,
      );
    } else {
      plate(
        0x337f88,
        [
          [-0.354, 0.121],
          [-0.063, 0.252],
          [0.441, 0.165],
          [0.256, -0.149],
          [-0.182, -0.132],
        ],
        s * 0.211,
        0.092,
      );
      plate(
        gold,
        [
          [-0.287, 0.074],
          [-0.036, 0.179],
          [0.381, 0.134],
          [0.297, 0.048],
        ],
        s * 0.265,
        0.011,
      );
      for (let j = 0; j < 4; j++) box(black, s * 0.266, -0.021, -0.08 + j * 0.084, 0.019, 0.098, 0.048);
      rod(brass, [s * 0.092, 0.167, 0.195], [s * 0.213, 0.275, 0.244], 0.043, 0.038);
      rod(cream, [s * 0.213, 0.275, 0.244], [s * 0.235, 0.27, 0.39], 0.039, 0.002);
    }
  }
  if (id === 0) {
    tube(dark, 0, 0, -0.996, 0.094, 0.164, 0.124);
    tube(gold, 0, 0, -1.075, 0.127, 0.04);
    tube(black, 0, 0, -1.099, 0.089, 0.012);
  } else if (id === 1) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      tube(brass, Math.cos(a) * 0.231, Math.sin(a) * 0.231, 0.266, 0.052, 0.283);
      tube(cream, Math.cos(a) * 0.231, Math.sin(a) * 0.231, 0.41, 0.044, 0.023);
    }
  } else if (id === 3) {
    tube(amber, 0, 0, -0.824, 0.218, 0.048);
    tube(black, 0, 0, -0.856, 0.185, 0.029);
    tube(cream, 0, 0, -0.931, 0.138, 0.145);
    tube(hot, 0, 0, -1.099, 0.138, 0.21, 0.012);
    tube(gold, 0, 0, 0.701, 0.23, 0.031);
    tube(black, 0, 0, 0.72, 0.167, 0.012);
  } else if (id === 5) {
    tube(black, 0, 0, -0.682, 0.177, 0.146, 0.241);
    tube(0xf4911a, 0, 0, -0.738, 0.246, 0.05);
    tube(steel, 0, 0, -0.772, 0.242, 0.029);
    tube(black, 0, 0, -0.79, 0.188, 0.012);
    tube(0x9b381a, 0, 0, -0.802, 0.086, 0.013);
  }
  return done();
}

function rotor() {
  const { tube, done } = builder();
  for (let n = 0; n < 6; n++) {
    const theta = (TAU * n) / 6,
      x = Math.cos(theta) * 0.105,
      y = Math.sin(theta) * 0.105;
    tube(steel, x, y, -0.682, 0.036, 0.78);
    tube(black, x, y, -1.073, 0.026, 0.01);
  }
  for (const z of [-0.46, -0.77, -0.98]) {
    tube(dark, 0, 0, z, 0.151, 0.085);
    tube(gold, 0, 0, z + 0.035, 0.155, 0.018);
    if (z === -0.98) tube(hot, 0, 0, z - 0.025, 0.159, 0.036);
  }
  return done();
}
function crate(repair, marks) {
  const { box, done } = builder();
  const color = repair ? 0x14b88e : 0xff921b;
  if (marks) {
    for (const s of [-1, 1]) {
      if (repair) {
        box(0xe5ffec, 0, 0, s * 0.426, 0.426, 0.145, 0.012);
        box(0xe5ffec, 0, 0, s * 0.427, 0.145, 0.426, 0.013);
      } else {
        for (const x of [-0.159, 0, 0.159]) {
          box(0xffeabc, x, 0.022, s * 0.426, 0.108, 0.29, 0.01, 0.024);
          box(0xffeabc, x, -0.175, s * 0.426, 0.108, 0.046, 0.01);
        }
      }
      for (const x of [-0.355, 0.355]) box(color, x, 0, s * 0.439, 0.061, 0.379, 0.024);
    }
    box(color, 0, 0.326, 0, 0.72, 0.025, 0.13);
  } else {
    box(color, 0, 0, 0, 1.04, 0.62, 0.76, 0.064);
    box(dark, 0, 0, 0, 0.626, 0.523, 0.84, 0.044);
    for (const s of [-1, 1]) {
      box(dark, 0.43 * s, 0, 0, 0.16, 0.68, 0.87, 0.038);
      for (const f of [-1, 1]) {
        box(steel, s * 0.43, f * 0.271, 0, 0.198, 0.159, 0.887, 0.032);
        box(color, s * 0.44, 0, 0.42 * f, 0.071, 0.16, 0.043, 0.012);
      }
    }
  }
  return done();
}
function warhead() {
  const { tube, box, done } = builder();
  tube(edge, 0, 0, 0, 0.117, 0.71);
  tube(red, 0, 0, -0.542, 0.117, 0.373, 0.007);
  tube(gold, 0, 0, -0.182, 0.123, 0.067);
  tube(black, 0, 0, 0.361, 0.129, 0.103);
  for (let j = 0; j < 4; j++) {
    const a = (TAU * j) / 4;
    box(dark, Math.sin(a) * 0.141, -Math.cos(a) * 0.141, 0.24, 0.028, 0.223, 0.26, 0, 0, a);
  }
  return done();
}
export function equipment(reflection) {
  const metal = new T.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.49,
    roughness: 0.63,
    ...brushed(),
    normalScale: new T.Vector2(0.58, 0.58),
    envMap: reflection || null,
    envMapIntensity: 0.93,
  });
  const lamp = new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(2.8, 2.8, 2.8) });
  const gunGeos = new Map(),
    rifle = rotor(),
    deck = rack();
  const crates = [false, true].map((repair) => [crate(repair, false), crate(repair, true)]);
  const mesh = (geometry, material = metal) => {
    const m = new T.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = material === metal;
    return m;
  };
  return {
    mesh,
    glow: (geo) => mesh(geo, lamp),
    rack: () => mesh(deck),
    gun(id) {
      if (!gunGeos.has(id)) gunGeos.set(id, weapon(id));
      const gun = mesh(gunGeos.get(id));
      if (id === 1) {
        gun.spin = mesh(rifle);
        gun.add(gun.spin);
      }
      return gun;
    },
    box(repair) {
      const [body, lines] = crates[Number(repair)],
        c = mesh(body);
      c.add(mesh(lines, lamp));
      return c;
    },
    missile: mesh(warhead()),
  };
}
