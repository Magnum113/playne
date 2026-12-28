import * as THREE from 'three';
import { point, pitProgress, pitApron } from './tracks.js';
import { fbm } from './detail.js';
import { ease } from './spec.js';

// 40 m patches, 40 cm rows, 15 cm across the shoulders. Far away we use
// every eighth row. Only a handful of reusable dense grids live on the GPU.
const LENGTH = 40,
  STEP = 0.4,
  SIZE = 256;
let heights;
function buildNoise() {
  if (heights) return;
  heights = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) heights[x + SIZE * y] = fbm(x / 8, y / 8, 32) - 0.5;
}
function noise(x, z) {
  const u = Math.floor(x * 6) & 255,
    v = Math.floor(z * 6) & 255;
  return heights[u + SIZE * v];
}
function grid(rows, cols, dynamic) {
  const geometry = new THREE.BufferGeometry();
  const indices = new Uint16Array((rows - 1) * (cols - 1) * 6);
  for (let i = 0, k = 0; i < rows - 1; i++)
    for (let j = 0; j < cols - 1; j++) {
      const a = cols * i + j;
      indices[k++] = a;
      indices[k++] = a + 1;
      indices[k++] = a + cols + 1;
      indices[k++] = a;
      indices[k++] = a + cols + 1;
      indices[k++] = a + cols;
    }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  for (const [name, n] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
    ['lane', 3],
  ]) {
    const attr = new THREE.BufferAttribute(new Float32Array(rows * cols * n), n);
    if (dynamic) attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attr);
  }
  return geometry;
}
export function paving(track, venue, outside, root, material, mobile) {
  buildNoise();
  const { length, key, pitSide } = track;
  const half = track.width / 2,
    offset = -420;
  const bridges = [4, ...venue.bridges];
  const central = Array.from({ length: 17 }, (_, i) => half * (i / 8 - 1));
  function section(detail) {
    const flank = detail
      ? Array.from({ length: 40 }, (_, i) => (i + 1) * 0.15)
      : [0.15, 0.6, 1.05, 1.2, 2.7, 4.2, 6];
    flank.push(7, 9, 13, 22);
    return [
      ...flank
        .slice()
        .reverse()
        .map((x) => -half - x),
      ...central,
      ...flank.map((x) => half + x),
    ];
  }
  const sparse = section(false),
    fine = section(true);
  function fill(geometry, patch, detail) {
    const { position, normal, uv, lane } = geometry.attributes;
    const columns = detail ? fine : sparse;
    const n = columns.length,
      rows = position.count / n;
    let at = 0;
    for (let i = 0; i < rows; i++) {
      const s = Math.min(patch.end, patch.start + i * STEP * (detail ? 1 : 8));
      const p = point(track, s),
        cos = Math.cos(p.h),
        sin = Math.sin(p.h);
      const left = outside(s, -1) - half,
        right = outside(s, 1) - half;
      const pit = pitApron(track, s);
      const sharp = point(track, s + 12).curvature * 133;
      // Let the inside tyre brush the apex. A gentler bend on a straight
      // avoids two permanently parallel black lines down the tarmac.
      const bend = Math.tanh(sharp);
      const drift = Math.sin(s * .036) * .32 + Math.sin(s * .079) * .12;
      const racingLine = bend * (half - 1.26) + drift * (1 - Math.abs(bend));
      let shade = 1;
      for (const gate of bridges) {
        const dist = Math.abs(s - gate - 2.7);
        if (dist < 6) shade -= 0.32 * (1 - ease(dist, 0, gate === 3060 ? 6 : 2.6));
      }
      if (key === 'suzuka' && Math.abs(s - 2320) < 15) shade *= 0.48 + 0.52 * ease(Math.abs(s - 2320), 4, 15);
      // Shared patch edges stay flat to prevent cracks between the two grids.
      const detailWeight = detail ? ease(Math.min(s - patch.start, patch.end - s), 0, 1.7) : 0;
      for (let j = 0; j < n; j++, at++) {
        let d = columns[j];
        const side = d < 0 ? -1 : 1;
        const max = side < 0 ? left : right;
        if (Math.abs(d) > half) {
          const q = Math.abs(d) - half;
          const limit = Math.min(Math.max(1.25, max - 0.14), 6);
          const shoulder = Math.min(2.7, limit - 0.14);
          const edge =
            q < 6
              ? Math.min(q, shoulder) + (Math.max(0, q - shoulder) * (limit - shoulder)) / (6 - shoulder)
              : limit + ((max - limit) * (q - 6)) / 16;
          d = side * (half + edge);
        }
        const q = Math.abs(d) - half;
        const x = p.x + cos * d,
          z = p.z + sin * d;
        const grain = noise(x, z);
        const apron = side === pitSide ? 1 - pit : 1;
        const curb = q > 0.05 && q < 1.17;
        const gravel = ease(q, 2.7, 3.8);
        const vibrate = curb ? 0.046 + detailWeight * (0.013 * Math.sin(s * 9.85) + 0.017 * grain) : 0;
        const bank = detailWeight * gravel * (0.16 * grain + 0.14 * ease(q, 4.2, 10));
        const rise = detailWeight * 0.014 * grain + apron * (bank + vibrate);
        position.setXYZ(at, x, p.y + rise, z);
        uv.setXY(at, d, s);
        const wall = .68 + .32 * ease(max - q, 0, 1.65);
        lane.setXYZ(at, racingLine, Math.min(1, Math.abs(sharp)), shade * wall);
      }
      // Combined longitudinal grade and cross-slope. Keep the track normal
      // continuous at changes in row density, including crests and pit entry.
      for (let j = at - n; j < at; j++) {
        const a = Math.max(at - n, j - 1),
          b = Math.min(at - 1, j + 1);
        const skew = (position.getY(b) - position.getY(a)) / Math.max(0.05, uv.getX(b) - uv.getX(a));
        const norm = 1 / Math.sqrt(1 + skew * skew + p.grade * p.grade);
        normal.setXYZ(j, (-sin * p.grade - cos * skew) * norm, norm, (cos * p.grade - sin * skew) * norm);
      }
    }
    for (const attr of Object.values(geometry.attributes)) attr.needsUpdate = true;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(patch.p.x, patch.p.y, patch.p.z), 51);
  }
  const patches = [],
    slots = [];
  for (let start = offset; start < length + offset; start += LENGTH) {
    const end = Math.min(start + LENGTH, length + offset);
    const patch = { start, end, p: point(track, (start + end) / 2), near: false };
    const far = grid(Math.ceil((end - start) / (STEP * 8)) + 1, sparse.length, false);
    fill(far, patch, false);
    const mesh = new THREE.Mesh(far, material);
    mesh.receiveShadow = true;
    root.add(mesh);
    Object.assign(patch, { far, mesh });
    patches.push(patch);
  }
  return {
    meshes: patches.map((p) => p.mesh),
    update(s) {
      const p = point(track, s);
      for (const patch of patches) {
        const range = pitProgress(track, (patch.start + patch.end) * 0.5 - s);
        patch.mesh.visible = (p.x - patch.p.x) ** 2 + (p.z - patch.p.z) ** 2 < (mobile ? 498 : 614) ** 2;
        patch.near = range > -(mobile ? 33 : 47) && range < (mobile ? 71 : 99);
        if (!patch.near && patch.mesh.geometry !== patch.far) {
          slots.push(patch.mesh.geometry);
          patch.mesh.geometry = patch.far;
        }
      }
      for (const patch of patches)
        if (patch.near && patch.mesh.geometry === patch.far) {
          const close = slots.pop() ?? grid(101, fine.length, true);
          fill(close, patch, true);
          patch.mesh.geometry = close;
        }
    },
    dispose() {
      for (const g of slots) g.dispose();
      for (const p of patches) if (p.mesh.geometry !== p.far) p.far.dispose();
    },
  };
}
