import { venues } from './venues.js';
import { districts, architecture, underCover } from './districts.js';
import * as THREE from 'three';
import { shadeMaterial } from '../occlusion.js';
import { library } from '../models.js';
import { boulevard, leafy } from '../foliage.js';
import { tex, U, batch as streamInstances, stationary } from '../world.js';
import {
  point,
  barrier,
  outerBarrier,
  pitProgress,
  pitDivider,
  PIT_WALL_START,
  PIT_WALL_END,
} from './tracks.js';
import {
  reliefMaps,
  fbm,
  bankMaterial,
  branchMaterial,
  canopyMaterial,
  stoneMaterial,
  barrierMaterial,
} from './detail.js';
import { paving } from './paving.js';
import { raceSurface } from './surface.js';
import { signage, catchFence, flagMaterial } from './signs.js';

const { sin, cos, abs, PI } = Math;
const clamp = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
const xyz = (p, d, y = 0, f = 0) => [
  p.x + cos(p.h) * d + sin(p.h) * f,
  p.y + y,
  p.z + sin(p.h) * d - cos(p.h) * f,
];
const OVER = [0, 0, 1, 1];

class Quads {
  positions = [];
  uv = [];
  index = [];
  rail = [];
  add(a, b, c, d, rect = OVER, metres) {
    const n = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    this.setUV(this.uv.length, rect);
    if (metres) {
      const [a, y, b, z] = metres;
      this.rail.push(a, y, b, y, b, z, a, z);
    }
  }
  setUV(i, [a, b, c, d]) {
    const u = this.uv;
    u[i] = u[i + 6] = a;
    u[i + 2] = u[i + 4] = c;
    u[i + 1] = u[i + 3] = b;
    u[i + 5] = u[i + 7] = d;
  }
  mesh(group, material, normals = true) {
    if (!this.positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.rail.length) geometry.setAttribute('alongRail', new THREE.Float32BufferAttribute(this.rail, 2));
    geometry.setIndex(this.index);
    if (normals) geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
}

// Low-frequency terrain follows the road near the circuit. A lower skirt
// behind the armco hides the clearance without protruding onto the tarmac.
function landscape(track, venue, root, maps) {
  const pitch = venue.hill > 60 ? 12 : 18,
    padding = 520;
  let minX = 0,
    maxX = 0,
    minZ = 0,
    maxZ = 0;
  const samples = [];
  const bins = new Map(),
    cell = 36;
  const code = (i, j) => (i + 1000) * 3000 + j;
  for (let s = 0; s < track.length; s += 3) {
    const p = point(track, s);
    const id = code(Math.floor(p.x / cell), Math.floor(p.z / cell));
    if (!bins.has(id)) bins.set(id, []);
    const radius = Math.max(
      barrier(track, s, 1),
      barrier(track, s, -1),
      abs(pitProgress(track, s)) < track.pitIn ? 23 : 0,
    );
    bins.get(id).push({ x: p.x, z: p.z, r: radius });
  }
  function clear(x, z, space = 4.7) {
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell);
    const radius = space > 9 ? 2 : 1;
    for (let b = j - radius; b <= j + radius; b++)
      for (let a = i - radius; a <= i + radius; a++) {
        const row = bins.get(code(a, b));
        if (!row) continue;
        for (const p of row) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + space) ** 2) return false;
      }
    return true;
  }
  for (let s = 0; s < track.length; s += 9) {
    const p = point(track, s);
    samples.push(p);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  minX -= padding;
  minZ -= padding;
  const w = Math.ceil((maxX + padding - minX) / pitch),
    h = Math.ceil((maxZ + padding - minZ) / pitch);
  const height = new Float32Array(w * h),
    distance = new Float32Array(w * h).fill(1e8);
  const geo = new THREE.PlaneGeometry((w - 1) * pitch, (h - 1) * pitch, w - 1, h - 1);
  geo.rotateX(-PI * 0.5);
  geo.translate(minX + (w - 1) * pitch * 0.5, 0, minZ + (h - 1) * pitch * 0.5);
  const positions = geo.attributes.position,
    colors = new THREE.BufferAttribute(new Float32Array(w * h * 3), 3);
  const base = new THREE.Color(venue.turf);
  const crests = new THREE.BufferAttribute(new Float32Array(w * h), 1);
  for (let i = 0; i < w * h; i++) {
    const x = positions.getX(i),
      z = positions.getZ(i);
    let y = 0,
      lowest = Infinity;
    for (const p of samples) {
      const r2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (r2 < distance[i]) {
        distance[i] = r2;
        y = p.y;
      }
      if (r2 < 48 * 48) lowest = Math.min(lowest, p.y);
    }
    const l = Math.sqrt(distance[i]);
    const v =
      sin(x * 0.027 + sin(z * 0.029)) * 0.32 + cos(z * 0.032 + x * 0.013) * 0.18 + 0.12 * sin(z * 0.11);
    const relief = fbm(x * 0.014, z * 0.014);
    const rise = venue.hill * ease((l - 46) / 224) * (0.49 + v * 0.6 + relief * 0.73);
    height[i] = Math.min(lowest, y) - 1.87 + rise + 2.5 * (relief - 0.5);
    positions.setY(i, height[i]);
    const k = 0.52 + v * 0.23 + relief * 0.43 - 0.37 * ease(l / 187);
    colors.setXYZ(i, k * base.r, k * base.g, k * base.b);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  for (let i = w; i < w * (h - 1); i++) {
    const crest = height[i] - (height[i + w] + height[i - w] + height[i + 1] + height[i - 1]) * 0.25;
    crests.setX(i, clamp(0.19 + crest * 0.17));
  }
  geo.setAttribute('crest', crests);
  const mat = bankMaterial(maps);
  // Separate bounds let Three reject the mountains behind the camera.
  // Patches share the attributes, only their index lists differ.
  const patchSize = Math.round(414 / pitch);
  for (let row = 0; row < h - 1; row += patchSize)
    for (let col = 0; col < w - 1; col += patchSize) {
      const indices = [];
      let low = Infinity,
        high = -Infinity;
      for (let j = row; j < Math.min(h - 1, row + patchSize); j++)
        for (let i = col; i < Math.min(w - 1, col + patchSize); i++) {
          const a = i + j * w;
          indices.push(a, a + w, a + 1, a + w, a + w + 1, a + 1);
          low = Math.min(low, height[a]);
          high = Math.max(high, height[a]);
        }
      const patch = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geo.attributes)) patch.setAttribute(name, attribute);
      patch.setIndex(indices);
      const center = new THREE.Vector3(
        minX + (col + patchSize / 2) * pitch,
        (low + high) * 0.5,
        minZ + (row + patchSize / 2) * pitch,
      );
      patch.boundingSphere = new THREE.Sphere(
        center,
        Math.hypot(pitch * patchSize * 0.72, (high - low) * 0.5 + 22),
      );
      const surface = new THREE.Mesh(patch, mat);
      surface.receiveShadow = true;
      root.add(surface);
    }
  function ground(x, z) {
    const u = (x - minX) / pitch,
      v = (z - minZ) / pitch;
    const i = Math.floor(u),
      j = Math.floor(v),
      a = i + j * w;
    const tx = u - i,
      tz = v - j;
    const y =
      tx + tz < 1
        ? height[a] * (1 - tx - tz) + height[a + 1] * tx + height[a + w] * tz
        : height[a + w + 1] * (tx + tz - 1) + height[a + 1] * (1 - tz) + height[a + w] * (1 - tx);
    return { y, clear: clear(x, z), distance: Math.sqrt(distance[Math.round(v) * w + Math.round(u)]) };
  }
  // Sample the surface, not parallel offsets of the track. Parallel lines
  // bunch up inside hairpins and leave the opposite side of the valley bare.
  ground.clear = clear;
  ground.groves = (mobile, random, place) => {
    const first = mobile ? 114 : 146;
    const last = mobile ? 382 : 493;
    for (let i = w; i < (h - 1) * w; i++) {
      if (i % w === 0 || i % w === w - 1 || distance[i] < first * first || distance[i] > last * last)
        continue;
      const x = positions.getX(i),
        z = positions.getZ(i);
      const clump = fbm(x * 0.012, z * 0.012);
      if (clump < 0.32 || (mobile && random() > 0.73)) continue;
      const n = mobile ? 1 : clump > 0.47 ? 2 : 1;
      for (let j = 0; j < n; j++) {
        const dx = x + (random() - 0.5) * pitch,
          dz = z + (random() - 0.5) * pitch;
        const p = { x: dx, z: dz, y: ground(dx, dz).y - 1.6, h: 0 };
        place('Copse', p, 0.8 + clump * 0.87 + random() * 0.66, random() * PI);
      }
    }
  };
  return ground;
}

export async function makeTrack(scene, track, { mobile = false, team = 0 } = {}) {
  const { key, length, pitSide, pitIn, pitOut } = track,
    half = track.width * 0.5;
  const venue = venues[key];
  const outside = (s, side) => outerBarrier(track, s, side);
  const divider = pitSide * pitDivider(track);
  const isConifer = key === 'spa' || key === 'spielberg';
  const [parts, asphalt, branch, branchNormal, palms, silhouette] = await Promise.all([
    library('gp-tracks.glb'),
    tex('asphalt.webp', true),
    tex(isConifer ? 'branch_c.webp' : 'leaf.webp', true, false),
    isConifer && tex('branch_n.webp', false, false),
    venue.palms && boulevard(),
    tex(isConifer ? 'stand-needles.webp' : 'stand-crown.webp', true, false),
  ]);
  const root = new THREE.Group();
  root.name = 'GP · ' + track.name;
  let seed = length;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const art = signage(track, random, mobile);
  const maps = reliefMaps();
  const terrain = landscape(track, venue, root, maps);
  asphalt.anisotropy = 8;
  const roadMaterial = raceSurface(track, asphalt, maps, venue);
  const building = architecture(venue, maps.grain);
  const pavement = paving(track, venue, outside, root, roadMaterial, mobile);
  const roadMeshes = pavement.meshes;
  const twoSided = THREE.DoubleSide;
  const paint = new THREE.MeshLambertMaterial({ map: art.texture, side: twoSided });
  const wall = barrierMaterial(maps, null),
    vinyl = barrierMaterial(maps, art.texture);
  const mesh = new THREE.MeshBasicMaterial({
    map: catchFence(),
    side: twoSided,
    transparent: true,
    depthWrite: false,
  });
  // Mesh wires smaller than a pixel already carry coverage in the mipmap.
  // Fade them into the background instead of switching on/off at one cutoff.
  mesh.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      'diffuseColor.a *= smoothstep(.26, .58, diffuseColor.a);',
    );
  };
  mesh.forceSinglePass = true;
  const body = new THREE.MeshLambertMaterial({ vertexColors: true });
  // The actual five light clusters are part of the overhead Blender model.
  // Change their emission in place so rain reflections follow the countdown.
  const signals = body.clone(),
    lamps = { value: 0 };
  const setLights = (n) => {
    lamps.value = Math.max(0, Math.min(5, Math.floor(n)));
  };
  signals.customProgramCacheKey = () => 'gp-start-signals';
  signals.onBeforeCompile = (shader) => {
    shader.uniforms.gpLamps = lamps;
    shader.vertexShader =
      'varying float gpLamp; uniform float gpLamps;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float column=floor(position.x/.79+2.5);
        gpLamp=step(column+.5,gpLamps)*step(.306,position.z);
      `,
      );
    shader.fragmentShader =
      'varying float gpLamp;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        outgoingLight+=gpLamp*vec3(2.16,.002,.001);
        #include <opaque_fragment>
      `,
      );
  };
  const stone = stoneMaterial(maps);
  const canopy = canopyMaterial(silhouette);
  branch.flipY = false;
  if (branchNormal) branchNormal.flipY = false;
  const summer = isConifer ? branchMaterial(branch, branchNormal) : leafy(branch, true);
  const palm = palms ? leafy(branch) : null;
  const plans = new Map(parts.map((p) => [p.name, []]));
  const frame = new THREE.Object3D();
  function place(name, p, scale = 1, yaw = 0) {
    frame.position.set(p.x, p.y, p.z);
    frame.rotation.set(0, -p.h + yaw, 0);
    frame.scale.setScalar(scale);
    frame.updateMatrix();
    plans.get(name).push(frame.matrix.clone());
  }
  const along = (name, s, d, scale = 1, angle = 0) => {
    const p = point(track, s, d);
    place(name, p, scale, angle);
    return p;
  };
  const labels = new Quads(),
    garages = new Quads();
  const face = (p, y, w, h, uv, offset = 0) =>
    labels.add(
      xyz(p, -w / 2, y, offset),
      xyz(p, w / 2, y, offset),
      xyz(p, w / 2, y + h, offset),
      xyz(p, -w / 2, y + h, offset),
      uv,
    );
  const sideSign = (batch, p, side, d, y, w, h, uv, slope = 0) => {
    const edge = d + slope;
    batch.add(
      xyz(p, d, y, w * 0.5 * side),
      xyz(p, d, y, -w * 0.5 * side),
      xyz(p, edge, y + h, -w * 0.5 * side),
      xyz(p, edge, y + h, w * 0.5 * side),
      uv,
    );
  };
  for (let i = 0; i < 11; i++) {
    const s = -136 + i * 20;
    const p = along(
      key === 'silverstone' ? 'Wing' : key === 'zandvoort' ? 'GarageSlim' : 'Garage',
      s,
      pitSide * (half + 13),
      1,
      pitSide > 0 ? 0 : PI,
    );
    sideSign(garages, p, pitSide, -1.62 * pitSide, 4.14, 19.84, 1.77, art.pits[i]);
  }
  const garageSigns = garages.mesh(root, paint);
  function setTeam(index) {
    index = index >= 0 && index < 11 ? index : 0;
    for (let i = 0; i < 11; i++) garages.setUV(i * 8, art.pits[(i + index + 6) % 11]);
    garageSigns.geometry.attributes.uv.array.set(garages.uv);
    garageSigns.geometry.attributes.uv.needsUpdate = true;
  }
  setTeam(team);
  // Place the front edge of the stands beyond the outer catch fence.
  function stand(s, side, main = false) {
    const dist = main ? half + 7 : 5 + Math.max(...[-15, 0, 15].map((l) => barrier(track, s + l, side)));
    const base = point(track, s, side * (dist + 10.5));
    if (!main && !terrain.clear(base.x, base.z, 8)) return;
    const p = along('Stand', s, side * dist, 1, side > 0 ? 0 : PI);
    if (key === 'sepang' && main) place('Petal', p, 1, side > 0 ? 0 : PI);
    sideSign(labels, p, side, -0.14 * side, 5, 23.98, 8.29, art.crowd, 15.18 * side);
    sideSign(labels, p, side, -3.16 * side, 14.81, 23.98, 1.06, art.sponsors[main ? 0 : 2]);
  }
  for (let i = -8; i < 6; i++) stand(i * 24, -pitSide, true);
  for (const [s, side, n] of venue.stands) {
    for (let i = 0; i < n; i++) {
      const a = s + (i - (n - 1) * 0.5) * 24;
      if (abs(pitProgress(track, a)) > 205) stand(a, side);
    }
    along('Camera', s + 13 * n, side * 31, 0.9, side > 0 ? PI : 0);
  }
  const flags = new Quads(),
    wind = [];
  function flag(s, d) {
    const p = along('Flagpole', s, d);
    const [u0, v0, u1, v1] = art.flag;
    const steps = mobile ? 8 : 14;
    for (let i = 0; i < steps; i++) {
      const lo = i / steps,
        hi = (i + 1) / steps;
      flags.add(
        xyz(p, 2.95 * lo, 8.78),
        xyz(p, 2.95 * hi, 8.78),
        xyz(p, 2.95 * hi, 10.64),
        xyz(p, 2.95 * lo, 10.64),
        [u0 + (u1 - u0) * lo, v0, u0 + (u1 - u0) * hi, v1],
      );
      for (const q of [lo, hi, hi, lo]) wind.push(sin(p.h), -cos(p.h), q, (s * 0.043) % (2 * PI));
    }
  }
  for (let i = -7; i < 7; i++) flag(i * 19, -pitSide * (half + 5.33));
  for (let s = 167; s < length - 180; s += 53) {
    if (underCover(track, s)) continue;
    const side = random() > 0.5 ? 1 : -1;
    const d = outside(s, side) + 2.45;
    const candidate = point(track, s, side * d);
    if (!terrain.clear(candidate.x, candidate.z, 1.3)) continue;
    along('Flood', s, side * d, 0.84, side > 0 ? 0 : PI);
    if (random() < 0.19) flag(s + 3, side * (d + 0.6));
  }
  for (let s = 352; s < length - 300; s += 262) {
    const side = random() > 0.5 ? 1 : -1;
    const d = outside(s, side) + 2.96;
    if (venue.urban || underCover(track, s)) continue;
    along('Marshal', s, d * side, 1, side > 0 ? 0 : PI);
    for (let i = 0; i < 4; i++) along('Pagoda', s + 6 * i, side * (d + 8), 1.27);
  }
  for (const [i, s] of [4, ...venue.bridges].entries()) {
    const historic = key === 'monza' && s === 3060;
    const k = i === 0 ? 1 : Math.max(1, (Math.max(outside(s, -1), outside(s, 1)) + 1) / 12);
    const p = along(historic ? 'Viaduct' : 'Bridge', s, 0, historic ? 1 : k);
    if (!historic) {
      for (const side of [-1, 1]) {
        const d = !i && side === pitSide ? half + 2.17 : 12 * k;
        along('Pylon', s, d * side, k);
      }
    }
    if (historic) face(p, 6.18, 20, 1.9, art.sponsors[2], -5.86);
    else face(p, 6.81 * k, 24.6 * k, 2.16 * k, i === 0 ? art.title : art.sponsors[i % 5], -1.21 * k);
    if (!i) along('Lights', s, 0);
  }
  for (const s of venue.braking) {
    const side = point(track, s + 12).curvature > 0 ? -1 : 1;
    for (const [i, n] of [150, 100, 50].entries()) {
      const a = s - n;
      const d = outside(a, side);
      const p = along('Brake', a, side * (d + 1.4));
      face(p, 1.45, 2.04, 1.62, art.brakes[i], -0.11);
    }
  }
  for (const [s, uv] of [
    [-pitIn - 28, art.pit],
    [-148, art.brakes[3]],
    [119, art.brakes[3]],
  ]) {
    const p = along('Brake', s, pitSide * (half + (s < -150 ? 3.7 : 11.2)));
    face(p, 1.45, 2.04, 1.62, uv, -0.11);
  }

  function landmark(name, s, d, scale, yaw) {
    const p = point(track, s, d);
    p.y = terrain(p.x, p.z).y;
    place(name, p, scale, yaw);
  }
  if (key === 'suzuka') {
    landmark('Wheel', -231, 78, 1.3, -0.56);
    along('Deck', 4694, 0);
  }
  if (key === 'austin') landmark('Tower', 4170, 68, 1.15, 1.82);
  if (key === 'spielberg') landmark('Ring', 548, 41, 1.52, -0.65);
  if (key === 'interlagos') {
    for (let i = 0; i < 120; i++) {
      const s = random() * length,
        d = -115 - random() * 210;
      const p = point(track, s, d),
        ground = terrain(p.x, p.z);
      if (ground.distance < 83) continue;
      p.y = ground.y - 2;
      place('Highrise', p, 0.5 + random(), random() * 0.81);
    }
  }
  const shore = districts(track, venue, root, terrain, place, random);
  const occupied = (s, side) => {
    const bay = venue.water;
    if (underCover(track, s) || (bay && side === bay[2] && s >= bay[0] - 24 && s <= bay[1] + 24)) return true;
    const r = pitProgress(track, s);
    return abs(r) < 222 || venue.stands.some(([a, k, n]) => side === k && abs(s - a) < 14 * n + 18);
  };
  function plant(p, scale) {
    const yaw = random() * PI;
    if (venue.palms) {
      place('Palm', p, scale * 0.97, yaw);
      return;
    }
    place('Copse', p, scale, yaw);
    place('Trunk', p, scale, yaw);
    place(isConifer ? 'Needles' : 'Crown', p, scale, yaw);
  }
  for (let s = 77; s < 417 && !venue.urban && venue.trees > 0.11; s += 9 + random() * 5) {
    const p = point(
      track,
      s,
      Math.max(barrier(track, s, 1) + 6, s < 125 ? 43 : s < pitOut ? 26 : 19) + random() * 5,
    );
    const ground = terrain(p.x, p.z);
    if (!ground.clear) continue;
    p.y = ground.y - 0.31;
    if (s < 153 || !occupied(s, 1)) plant(p, 1.31 + random() * 0.51);
  }
  for (let s = 0; s < length; s += mobile ? 9 : 7) {
    for (const side of [-1, 1]) {
      if (random() > venue.trees && (venue.urban || venue.dunes || sin(s * 0.038) < 0.82)) continue;
      if (venue.water && occupied(s, side)) continue;
      if (
        side > 0 &&
        ((key === 'spielberg' && s > 354 && s < 623) ||
          (key === 'austin' && s > 3910 && s < 4280) ||
          (key === 'suzuka' && s > length - 402 && s < length - 184))
      )
        continue;
      for (let i = 0; i < (venue.urban ? 1 : venue.palms ? 2 : mobile ? 4 : 6); i++) {
        const d = (i ? 24 : barrier(track, s, side) + 6) + (i * 18 + random() * 11) * (i > 2 ? 1.87 : 1);
        if (d < 48 && occupied(s, side)) continue;
        const p = point(track, s + random() * 9, side * d);
        const g = terrain(p.x, p.z);
        if (!g.clear) continue;
        p.y = g.y - 0.37;
        plant(p, 0.78 + random() * 1.01);
      }
    }
  }

  // Continue the forest above the first line of trees. Only the crossed
  // canopy meshes are visible at this distance. Clumps break up the skyline
  // without adding more draws, branches or shadow map passes.
  if (isConifer) terrain.groves(mobile, random, place);

  const cuts = {
    spa: [
      [725, 1008, 1],
      [1153, 1380, -1],
      [2730, 2930, -1],
      [3400, 3550, 1],
      [5410, 5810, -1],
    ],
    spielberg: [
      [453, 620, -1],
      [1020, 1240, 1],
      [1330, 1560, -1],
      [1790, 2080, 1],
      [3450, 3660, 1],
    ],
    suzuka: [
      [1960, 2070, -1],
      [3080, 3320, 1],
    ],
  };
  for (const [start, end, side] of cuts[key] || []) {
    for (let s = start; s < end; s += 6 + random() * 5) {
      const p = point(track, s, side * (outside(s, side) + 9 + random() * 13));
      const g = terrain(p.x, p.z);
      if (!g.clear) continue;
      p.y = g.y;
      place('Rock', p, 0.77 + random() * 0.97, random() * 2);
    }
  }
  const sectors = [];
  const begin = -420;
  const step = mobile ? 3 : 2;
  const end = begin + length;
  const row = (s) => ({ p: point(track, s), s, left: -outside(s, -1), right: outside(s, 1) });
  let a = row(begin);
  for (let first = begin; first < end; first += 168) {
    const group = new THREE.Group();
    root.add(group);
    const finish = Math.min(first + 168, end);
    const concrete = new Quads(),
      catchNet = new Quads(),
      signs = new Quads();
    const strip = (b, d, e, y, z, batch, uv) =>
      batch.add(
        xyz(a.p, d, y),
        xyz(b.p, e, y),
        xyz(b.p, e, z),
        xyz(a.p, d, z),
        uv,
        batch === catchNet ? undefined : [a.s, y, b.s, z],
      );
    const rail = (b, d, e, inside) => {
      const side = d > 0 ? 1 : -1,
        thick = side * 0.37;
      const crossing = key === 'suzuka' && abs(a.s - 4694) < 46;
      strip(b, d, e, inside ? -0.15 : crossing ? -1.35 : -9, 1.17, concrete);
      concrete.add(
        xyz(a.p, d, 1.17),
        xyz(b.p, e, 1.17),
        xyz(b.p, e + thick, 1.17),
        xyz(a.p, d + thick, 1.17),
        OVER,
        [a.s, 1.17, b.s, 1.54],
      );
      if (inside) {
        strip(b, d + thick, e + thick, -0.15, 1.17, concrete);
      } else {
        strip(b, d + thick * 0.6, e + thick * 0.6, 1.17, 3.98, catchNet, [a.s / 5, 0, b.s / 5, 1]);
      }
      const ad = Math.floor((a.s + 420) / 12);
      const sponsor = art.sponsors[Math.floor(abs(ad) / 6) % 5];
      const u1 = (a.s + 420 - ad * 12) / 12,
        u2 = (b.s + 420 - ad * 12) / 12;
      const u = (x) => sponsor[0] + (sponsor[2] - sponsor[0]) * (side > 0 ? 1 - x : x);
      if (inside || ad % 6 !== 0)
        strip(b, d - side * 0.032, e - side * 0.032, 0.13, 1.09, signs, [
          u(u1),
          sponsor[1],
          u(u2),
          sponsor[3],
        ]);
    };
    for (let s = first; s < finish; s += step) {
      const b = row(Math.min(s + step, finish));
      const inGarage = s >= -146 && s < 74;
      if (!inGarage || pitSide > 0) rail(b, a.left, b.left, false);
      if (!inGarage || pitSide < 0) rail(b, a.right, b.right, false);
      if (s >= PIT_WALL_START && s < PIT_WALL_END) rail(b, divider, divider, true);
      a = b;
    }
    concrete.mesh(group, wall);
    catchNet.mesh(group, mesh, false);
    signs.mesh(group, vinyl);
    sectors.push({ group, center: point(track, (first + finish) * 0.5) });
  }
  labels.mesh(root, paint);
  const cloth = flags.mesh(root, flagMaterial(art.texture, U.time));
  cloth.geometry.setAttribute('cloth', new THREE.Float32BufferAttribute(wind, 4));

  const batches = [];
  const samples = new Map();
  if (shore) samples.set(shore.material, shore);
  for (const part of parts) {
    const items = plans.get(part.name);
    if (palm && part.name === 'Palm') part.meshes[0].geometry = mobile ? palms.PalmLow : palms.Palm;
    for (const { geometry, material } of part.meshes) {
      material.dispose();
      if (!items.length) {
        geometry.dispose();
        continue;
      }
      const forest = part.name === 'Copse';
      if (forest) {
        geometry.scale(1.027, 1.096, 1.027);
        geometry.computeBoundingSphere();
      }
      const leaves = ['Needles', 'Crown'].includes(part.name);
      const nearTree = leaves || part.name === 'Trunk';
      const finish =
        part.name === 'Rock'
          ? stone
          : part.name === 'Lights'
            ? signals
            : leaves
              ? summer
              : forest
                ? canopy
                : palm && part.name === 'Palm'
                  ? palm
                  : building(part.name, body);
      if (geometry.attributes.shelter) shadeMaterial(finish);
      const batch = new THREE.InstancedMesh(geometry, finish, items.length);
      batch.castShadow =
        !forest &&
        ![
          'Brake',
          'Flagpole',
          'Flood',
          'Lights',
          'Pagoda',
          'Highrise',
          'Tower',
          'Dome',
          'Sands',
          'Turbine',
          'Mast',
          'Flames',
          'Hotel0',
          'Hotel1',
          'Hotel2',
        ].includes(part.name);
      batch.name = part.name;
      batch.receiveShadow = true;
      const moving = items.length > 12 || nearTree || forest;
      batch.frustumCulled = !moving;
      root.add(batch);
      // Trees, rock faces and landmarks have their own surface programs.
      // Choose a small representative instead of warming every building.
      const sample = samples.get(finish);
      if (
        finish !== body &&
        (!sample || geometry.attributes.position.count < sample.geometry.attributes.position.count)
      )
        samples.set(finish, batch);
      if (moving) {
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        batches.push({
          items,
          forest,
          nearTree,
          shadows: batch.castShadow,
          stream: streamInstances(batch),
          nearby: [],
          bounds: items.map((m) => geometry.boundingSphere.clone().applyMatrix4(m)),
        });
      } else items.forEach((v, i) => batch.setMatrixAt(i, v));
    }
  }
  scene.add(stationary(root));
  let last = -Infinity;
  function update(s, main, mirror, sun) {
    // Refresh the coarse shortlist on movement. Test the camera every
    // frame, including turns in the garage and the orbit after the finish.
    if (abs(s - last) >= 9) {
      last = s;
      pavement.update(s);
      const p = point(track, s);
      const limit = mobile ? 455 : 575;
      for (const { group, center } of sectors)
        group.visible = (p.x - center.x) ** 2 + (p.z - center.z) ** 2 < (limit + 90) ** 2;
      const lod = mobile ? 77 : 126;
      for (const { items, forest, nearTree, nearby } of batches) {
        const max2 = (forest ? limit * 0.91 : limit) ** 2;
        nearby.length = 0;
        for (let i = 0; i < items.length; i++) {
          const v = items[i].elements;
          const ds = (p.x - v[12]) ** 2 + (p.z - v[14]) ** 2;
          if (ds >= max2) continue;
          if (nearTree || forest) {
            // The trunk, crown and matching distant card use the same
            // transform. A taller tree keeps its branches further away.
            const cutoff = lod * Math.max(0.83, Math.min(1.16, 0.6 + 0.4 * v[5]));
            if (nearTree !== ds < cutoff * cutoff) continue;
          }
          nearby.push(i);
        }
      }
    }
    pavement.prepare();
    for (const { items, bounds, stream, nearby, shadows } of batches) {
      for (let k = 0; k < nearby.length; k++) {
        const i = nearby[k],
          sphere = bounds[i];
        if (
          !main ||
          main.intersectsSphere(sphere) ||
          mirror?.intersectsSphere(sphere) ||
          (shadows && sun?.intersectsSphere(sphere))
        )
          stream.add(i, items[i]);
      }
      stream.finish();
    }
  }
  update(0);
  function dispose() {
    root.removeFromParent();
    maps.dispose();
    pavement.dispose();
    if (branchNormal) branchNormal.dispose();
    const materials = new Set([wall, body, mesh, paint, roadMaterial, canopy, summer, signals, stone]);
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) o.dispose();
      o.geometry.dispose();
      materials.add(o.material);
    });
    for (const mat of materials) {
      mat.map?.dispose();
      mat.dispose();
    }
  }
  return { update, dispose, roadMaterial, roadMeshes, setTeam, setLights, surfaces: [...samples.values()] };
}
