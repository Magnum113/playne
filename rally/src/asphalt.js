import * as THREE from 'three';
import { road, wrap, LAP } from './circuit.js';
import { fbm, sm, noise, rnd } from './course.js';

// Слой воды и песка меняет вид покрытия, не параметры записанного заезда.
// Геометрия и следы шин используют одну карту в метрах на обоих кругах.
export function moisture(s, d) {
  const x = wrap(s + 200) - 200;
  const shore = sm(x, 1176, 1205) * (1 - sm(x, 1371, 1405));
  const straight = sm(x, -80, -10) * (1 - sm(x, 67, 130));
  const bend = sm(x, 163, 208) * (1 - sm(x, 226, 257));
  const drainage = sm(Math.abs(d), 4.6, 6.8);
  const tunnel = sm(x, 588, 604) * (1 - sm(x, 704, 728));
  const lane = d * 0.48 + 17;
  const local = fbm(lane, x * 0.066, 4);
  // Замыкаем рисунок за 30 м до перехода на отрицательные метры.
  const blend = sm(x, LAP - 230, LAP - 200);
  const patches = blend ? local * (1 - blend) + blend * fbm(lane, (x - LAP) * 0.066, 4) : local;
  return (
    sm(patches + 0.14 * straight + 0.24 * shore + 0.14 * bend + 0.06 * drainage, 0.56, 0.77) *
    (1 - 0.96 * tunnel) *
    (1 - sm(Math.abs(d), 6.85, 7.36))
  );
}

// Only the large pools need a second camera. The asphalt material still
// shades thin damp patches from the local environment on the dry sections.
export function poolVisibility() {
  const pools = [];
  for (const [a, b] of [
    [-80, 130],
    [163, 257],
    [1176, 1405],
  ]) {
    for (let s = a; s < b; s += 16) {
      const centre = road(s + 8);
      pools.push(new THREE.Sphere(new THREE.Vector3(centre.x, centre.y, centre.z), 12.5));
    }
  }
  return (eye, frustum) => {
    let nearest = Infinity;
    for (const pool of pools) {
      const d = pool.center.distanceToSquared(eye);
      if (d < nearest && d < 83 ** 2 && frustum.intersectsSphere(pool)) nearest = d;
    }
    return 1 - sm(nearest, 55 ** 2, 83 ** 2);
  };
}

export function grainHeight(x, z, d, wet) {
  // У поребрика нет зазора, в лужах рельеф почти ровный.
  return (fbm(x * 1.65, z * 1.65, 4) - 0.5) * 0.046 * (1 - 0.89 * wet) * (1 - sm(Math.abs(d), 5.8, 7.1));
}

// Поперёк каждой полосы две колеи, между ними 1.6 м. В R,G — наклон
// по обеим осям, в B — продавленность или зерно, без потери от сжатия.
export function reliefMap(tracks) {
  const side = tracks ? 512 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(side, side),
    data = img.data;
  const h = new Float32Array(side * side);
  const random = rnd(2491);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      const u = x / side,
        v = y / side;
      let mask;
      if (tracks) {
        const centre = Math.abs((u - 0.5) * 6.4) - 0.8;
        const band = 1 - sm(Math.abs(centre), 0.118, 0.184);
        const rib = sm(Math.abs(centre), 0.008, 0.027);
        const stripe = sm(Math.abs(((v * 84 + Math.abs(centre) * 3.1) % 1) - 0.5), 0.064, 0.19);
        mask = band * (0.51 + 0.49 * stripe * rib) * (0.85 + 0.15 * random());
        h[i] = -0.74 * mask + 0.015 * random();
      } else {
        const t = 2 * Math.PI;
        const drift = Math.sin(t * (v * 16 + u * 5) + 0.73 * Math.sin(u * t * 7) + 0.4 * Math.cos(v * t * 6));
        mask = random() * 0.68 + 0.2 + 0.12 * drift;
        h[i] = 0.39 * mask + 0.07 * Math.sin(t * (31 * u - v * 8) + drift);
      }
      data[4 * i + 2] = 255 * mask;
      data[4 * i + 3] = 255;
    }
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x,
        mask = side - 1;
      const dx = h[y * side + ((x - 1) & mask)] - h[y * side + ((x + 1) & mask)];
      const dy = h[((y - 1) & mask) * side + x] - h[((y + 1) & mask) * side + x];
      data[4 * i] = 128 + 127 * dx;
      data[4 * i + 1] = 128 + 127 * dy;
    }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = tracks ? 8 : 4;
  return map;
}

const shoulders = [6.24, 6.57, 6.94, 7.13, 7.83, 8.29, 8.85, 9.22];
const crossSection = [
  ...shoulders.map((x) => -x).reverse(),
  ...Array.from({ length: 81 }, (_, i) => (i - 40) * 0.15),
  ...shoulders,
];
const cols = crossSection.length,
  rows = 100,
  block = 40;

// Во всех вариантах оставляем полный общий край соседних фрагментов.
// У дальних кусков пропускаем ряды только вдоль полотна.
function indices(skip) {
  const a = new Uint16Array(Math.ceil(rows / skip) * (cols - 1) * 6);
  let k = 0;
  for (let y = 0; y < rows; y += skip) {
    const from = y * cols,
      to = Math.min(rows, y + skip) * cols;
    for (let x = 0; x < cols - 1; x++) {
      const p = from + x,
        q = to + x;
      a[k++] = p;
      a[k++] = p + 1;
      a[k++] = q;
      a[k++] = p + 1;
      a[k++] = q + 1;
      a[k++] = q;
    }
  }
  return new THREE.BufferAttribute(a, 1);
}

export function tarmac(material) {
  const strip = new THREE.Group(),
    levels = [1, 2, 4, 8].map(indices);
  const count = cols * (rows + 1);
  for (let start = 0; start < LAP; start += block) {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3),
      uv = new Float32Array(count * 2);
    const surface = new Uint8Array(count * 2);
    for (let j = 0; j <= rows; j++) {
      const s = start + j * 0.4,
        base = road(s);
      for (let i = 0; i < cols; i++) {
        const d = crossSection[i],
          x = base.x + base.cos * d,
          z = base.z + base.sin * d;
        const k = j * cols + i,
          wet = moisture(s, d);
        positions[k * 3] = x;
        positions[k * 3 + 1] = base.y + grainHeight(x, z, d, wet);
        positions[k * 3 + 2] = z;
        uv[k * 2] = d;
        uv[k * 2 + 1] = s;
        surface[k * 2] = wet * 255;
        surface[k * 2 + 1] = noise(x * 0.23, z * 0.23) * 255;
      }
    }
    geo.setIndex(levels[0]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('finish', new THREE.BufferAttribute(surface, 2, true));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    strip.add(mesh);
  }
  function focus(eye) {
    for (const segment of strip.children) {
      const g = segment.geometry;
      const d = eye.distanceToSquared(g.boundingSphere.center);
      segment.visible = d < 525 ** 2;
      if (segment.visible) g.setIndex(levels[d < 53 ** 2 ? 0 : d < 90 ** 2 ? 1 : d < 155 ** 2 ? 2 : 3]);
    }
  }
  return { strip, focus };
}
