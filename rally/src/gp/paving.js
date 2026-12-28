import * as THREE from 'three';
import { point, pitProgress, pitApron } from './tracks.js';
import { fbm } from './detail.js';
import { ease } from './spec.js';

// 40 m patches, 40 cm rows, 15 cm across the shoulders. Far away we use
// every eighth row. Only a handful of reusable dense grids live on the GPU.
const LENGTH = 40,
  STEP = 0.4,
  SIZE = 256,
  // position.xyz, normal.xyz, uv.xy, lane.xyz
  STRIDE = 11;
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
function triangles(rows, cols) {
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
  return new THREE.BufferAttribute(indices, 1);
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
  // The topology is immutable for a given resolution. Share its index
  // buffer across patches and transfer the four vertex attributes together.
  const patterns = new Map();
  function grid(rows, cols, dynamic) {
    const key = rows + '/' + cols;
    if (!patterns.has(key)) patterns.set(key, triangles(rows, cols));
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(patterns.get(key));
    const vertices = new THREE.InterleavedBuffer(new Float32Array(rows * cols * STRIDE), STRIDE);
    if (dynamic) vertices.setUsage(THREE.DynamicDrawUsage);
    for (const [name, n, start] of [
      ['position', 3, 0],
      ['normal', 3, 3],
      ['uv', 2, 6],
      ['lane', 3, 8],
    ])
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(vertices, n, start));
    return geometry;
  }
  function fill(data, patch, detail, start = 0, stop = Infinity) {
    const columns = detail ? fine : sparse;
    const width = columns.length * STRIDE;
    const end = Math.min(stop, data.length / width);
    let at = start * width;
    for (let i = start; i < end; i++) {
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
      const drift = Math.sin(s * 0.036) * 0.32 + Math.sin(s * 0.079) * 0.12;
      const racingLine = bend * (half - 1.26) + drift * (1 - Math.abs(bend));
      let shade = 1;
      for (const gate of bridges) {
        const dist = Math.abs(s - gate - 2.7);
        if (dist < 6) shade -= 0.32 * (1 - ease(dist, 0, gate === 3060 ? 6 : 2.6));
      }
      if (key === 'suzuka' && Math.abs(s - 2320) < 15) shade *= 0.48 + 0.52 * ease(Math.abs(s - 2320), 4, 15);
      // Shared patch edges stay flat to prevent cracks between the two grids.
      const detailWeight = detail ? ease(Math.min(s - patch.start, patch.end - s), 0, 1.7) : 0;
      const ripple = 0.013 * Math.sin(s * 9.85);
      const bendStrength = Math.min(1, Math.abs(sharp));
      for (let j = 0; j < columns.length; j++, at += STRIDE) {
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
        const vibrate = curb ? 0.046 + detailWeight * (ripple + 0.017 * grain) : 0;
        const bank = detailWeight * gravel * (0.16 * grain + 0.14 * ease(q, 4.2, 10));
        const rise = detailWeight * 0.014 * grain + apron * (bank + vibrate);
        data[at] = x;
        data[at + 1] = p.y + rise;
        data[at + 2] = z;
        data[at + 6] = d;
        data[at + 7] = s;
        const wall = 0.68 + 0.32 * ease(max - q, 0, 1.65);
        data[at + 8] = racingLine;
        data[at + 9] = bendStrength;
        data[at + 10] = shade * wall;
      }
      // Use the rounded heights and UVs from this row, including its
      // shoulder vertices, for the same normals at every grid boundary.
      for (let j = at - width; j < at; j += STRIDE) {
        const a = Math.max(at - width, j - STRIDE),
          b = Math.min(at - STRIDE, j + STRIDE);
        const skew = (data[b + 1] - data[a + 1]) / Math.max(0.05, data[b + 6] - data[a + 6]);
        const norm = 1 / Math.sqrt(1 + skew * skew + p.grade * p.grade);
        data[j + 3] = (-sin * p.grade - cos * skew) * norm;
        data[j + 4] = norm;
        data[j + 5] = (cos * p.grade - sin * skew) * norm;
      }
    }
  }
  function finish(geometry, patch) {
    geometry.attributes.position.data.needsUpdate = true;
    geometry.boundingSphere ??= new THREE.Sphere(new THREE.Vector3(), 51);
    geometry.boundingSphere.center.copy(patch.p);
  }
  const patches = [],
    slots = [];
  for (let start = offset; start < length + offset; start += LENGTH) {
    const end = Math.min(start + LENGTH, length + offset);
    const patch = { start, end, p: point(track, (start + end) / 2), near: false };
    const far = grid(Math.ceil((end - start) / (STEP * 8)) + 1, sparse.length, false);
    fill(far.attributes.position.data.array, patch, false);
    finish(far, patch);
    const mesh = new THREE.Mesh(far, material);
    mesh.receiveShadow = true;
    root.add(mesh);
    Object.assign(patch, { far, mesh });
    patches.push(patch);
  }
  const ahead = mobile ? 71 : 99,
    behind = mobile ? 33 : 47;
  const denseRows = Math.round(LENGTH / STEP) + 1;
  const acquire = () => slots.pop() ?? grid(denseRows, fine.length, true);
  // Keep the preview on the CPU. Swapping equal-sized arrays lets the
  // renderer reuse the previous GPU slot and vertex bindings.
  let preview = new Float32Array(denseRows * fine.length * STRIDE);
  let upcoming,
    ready = 0;
  return {
    meshes: patches.map((p) => p.mesh),
    update(s) {
      const p = point(track, s);
      let next,
        distance = Infinity;
      for (const patch of patches) {
        const range = pitProgress(track, (patch.start + patch.end) * 0.5 - s);
        patch.mesh.visible = (p.x - patch.p.x) ** 2 + (p.z - patch.p.z) ** 2 < (mobile ? 498 : 614) ** 2;
        patch.near = range > -behind && range < ahead;
        if (range >= ahead && range < distance) {
          next = patch;
          distance = range;
        }
        if (!patch.near && patch.mesh.geometry !== patch.far) {
          slots.push(patch.mesh.geometry);
          patch.mesh.geometry = patch.far;
        }
      }
      // Never show a partially filled grid. Finish immediately after a jump
      // or a slow frame, and discard stale work if the driver reversed.
      for (const patch of patches)
        if (patch.near && patch.mesh.geometry === patch.far) {
          const close = acquire();
          const buffer = close.attributes.position.data;
          if (patch === upcoming) {
            if (ready < denseRows) fill(preview, patch, true, ready);
            const spare = buffer.array;
            buffer.array = preview;
            preview = spare;
          } else fill(buffer.array, patch, true);
          finish(close, patch);
          patch.mesh.geometry = close;
        }
      if (next !== upcoming) {
        upcoming = next;
        ready = 0;
      }
    },
    // Visibility is refreshed in nine-metre steps, but preparing a strip
    // needs a small budget on every frame, including on the starting grid.
    prepare() {
      if (upcoming && ready < denseRows) {
        const end = Math.min(denseRows, ready + 8);
        fill(preview, upcoming, true, ready, end);
        ready = end;
      }
    },
    dispose() {
      for (const g of slots) g.dispose();
      for (const p of patches) if (p.mesh.geometry !== p.far) p.far.dispose();
    },
  };
}
