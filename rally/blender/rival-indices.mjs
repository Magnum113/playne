// Run after packing the Blender cars. Only index buffers change, so the
// same UVs, per-vertex shade, body deformation and wheel pivots survive.
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { vehicles } from '../src/vehicles.js';

const assets = new URL('../src/assets/', import.meta.url);
const table = {},
  buffers = [];
let length = 0;
await MeshoptSimplifier.ready;
async function load(key) {
  // Remove texture references for this offline, geometry-only Node pass.
  const bytes = await readFile(new URL('gt-' + key + '.glb', assets));
  const size = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, 20 + size).toString());
  doc.materials = doc.materials.map(({ name }) => ({ name }));
  const json = JSON.stringify(doc);
  bytes.fill(32, 20, 20 + size);
  bytes.write(json, 20);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  return scene;
}

function simplify(mesh) {
  const { geometry: g } = mesh;
  const { position, normal, uv } = g.attributes;
  const orig = g.index.array;
  if (orig.length < 750 || position.count >= 65536) return null;
  const stride = uv ? 5 : 3;
  const xyz = new Float32Array(position.count * 3),
    attribs = new Float32Array(position.count * stride);
  for (let i = 0; i < position.count; i++) {
    for (let k = 0; k < 3; k++) {
      xyz[i * 3 + k] = position.getComponent(i, k);
      attribs[i * stride + k] = normal.getComponent(i, k);
    }
    if (uv) {
      attribs[i * stride + 3] = uv.getX(i);
      attribs[i * stride + 4] = uv.getY(i);
    }
  }
  const weights = [0.085, 0.085, 0.085];
  if (uv) weights.push(0.31, 0.31);
  const count = 3 * Math.floor((orig.length * 0.265) / 3);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(
    orig,
    xyz,
    3,
    attribs,
    stride,
    weights,
    null,
    count,
    0.019,
    ['Permissive', 'RegularizeLight'],
  );
  if (!out.length || out.length > orig.length * 0.79) return null;
  const delta = new Uint16Array(out.length);
  for (let i = 0; i < out.length; i++) delta[i] = out[i] - (out[i - 1] ?? 0);
  buffers.push(Buffer.from(delta.buffer));
  const record = [length, delta.length, position.count, orig.length];
  length += delta.length;
  return record;
}

for (const { key } of vehicles.slice(1)) {
  const scene = await load(key);
  let input = 0,
    output = 0;
  const lookup = (table[key] = {});
  for (const node of scene.children) {
    const row = (lookup[node.name] = []);
    node.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const record = simplify(mesh);
      row.push(record);
      const n = mesh.geometry.index.count;
      input += n;
      output += record?.[1] ?? n;
    });
  }
  console.log(key, input / 3, output / 3, Math.round((100 * output) / input) + '%');
}
const header = Buffer.from(JSON.stringify(table));
const prefix = Buffer.alloc(4);
prefix.writeUInt32LE(header.length);
const payload = gzipSync(Buffer.concat([prefix, header, ...buffers]), { level: 9 });
await writeFile(new URL('rivals.bin', assets), payload);
console.log(payload.length, 'bytes');
