import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

// The public site disallows WebAssembly. Load the package's plain JS decoder
// once, at model import time. The encoder runs only in the Node build.
export const decoder = fileURLToPath(
  new URL('./meshopt_decoder_reference.js', import.meta.resolve('meshoptimizer')),
);

export function modelAssets(offline = false) {
  return {
    name: 'playne-models',
    enforce: 'pre',
    config() {
      return { resolve: { alias: { 'meshoptimizer/decoder': decoder } } };
    },
    async load(id) {
      if (this.meta.watchMode || !id.endsWith('.glb?url')) return;
      const path = id.slice(0, -4),
        name = basename(path);
      const bytes = await packModel(name, await readFile(path));
      if (offline) return `export default "data:model/gltf-binary;base64,${bytes.toString('base64')}"`;
      const ref = this.emitFile({ type: 'asset', name, source: bytes });
      return 'export default import.meta.ROLLUP_FILE_URL_' + ref;
    },
  };
}

const codec = 'KHR_meshopt_compression';
const align = (n) => (n + 3) & ~3;

function binary(doc, data, size) {
  const json = Buffer.from(JSON.stringify(doc));
  const split = 20 + align(json.length);
  const buffer = Buffer.alloc(split + 8 + size);
  buffer.write('glTF');
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.length, 8);
  buffer.writeUInt32LE(split - 20, 12);
  buffer.write('JSON', 16);
  json.copy(buffer, 20);
  buffer.fill(32, 20 + json.length, split);
  buffer.writeUInt32LE(size, split);
  buffer.write('BIN\0', split + 4);
  for (const [offset, bytes] of data) buffer.set(bytes, split + 8 + offset);
  return buffer;
}

// The original rally model uses triplanar paint, snow and projected markings.
// Its Blender UV sets have no consumers. Keep vertex/primitive order intact.
function omitRallyUV(doc) {
  const unused = new Set();
  for (const mesh of doc.meshes) {
    for (const { attributes } of mesh.primitives) {
      for (const name of Object.keys(attributes)) {
        if (name.startsWith('TEXCOORD_')) {
          unused.add(attributes[name]);
          delete attributes[name];
        }
      }
    }
  }
  const compact = (list, include) => {
    const ids = new Map(),
      items = [];
    list.forEach((value, i) => {
      if (include(i)) {
        ids.set(i, items.length);
        items.push(value);
      }
    });
    return { ids, items };
  };
  const accessor = compact(doc.accessors, (i) => !unused.has(i));
  for (const mesh of doc.meshes) {
    for (const primitive of mesh.primitives) {
      primitive.indices = accessor.ids.get(primitive.indices);
      for (const name in primitive.attributes)
        primitive.attributes[name] = accessor.ids.get(primitive.attributes[name]);
    }
  }
  const keep = new Set(accessor.items.map((a) => a.bufferView));
  const views = compact(doc.bufferViews, (i) => keep.has(i));
  doc.accessors = accessor.items;
  doc.bufferViews = views.items;
  for (const a of doc.accessors) a.bufferView = views.ids.get(a.bufferView);
}

export async function packModel(name, glb) {
  const end = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, end).toString());
  if (doc.buffers.length !== 1 || doc.extensionsUsed?.includes(codec)) return glb;
  if (name === 'car.glb' && !doc.images && !doc.skins && !doc.animations) omitRallyUV(doc);
  const data = [];
  let size = 0,
    uncompressed = 0;
  const store = (bytes) => {
    const offset = size;
    data.push([offset, bytes]);
    size += align(bytes.length);
    return offset;
  };
  await MeshoptEncoder.ready;
  for (const [index, view] of doc.bufferViews.entries()) {
    const offset = end + 8 + (view.byteOffset ?? 0);
    const bytes = glb.subarray(offset, offset + view.byteLength);
    const a = doc.accessors.find((acc) => acc.bufferView === index);
    if (!a || (view.target !== 34962 && view.target !== 34963)) {
      view.byteOffset = store(bytes);
      continue;
    }
    const indices = view.target === 34963;
    const unit = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    const fields = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const byteStride = view.byteStride ?? unit * fields;
    const count = view.byteLength / byteStride;
    if (
      !Number.isInteger(count) ||
      (indices ? byteStride < 2 || count % 3 : byteStride % 4) ||
      view.extensions
    ) {
      view.byteOffset = store(bytes);
      continue;
    }
    const mode = indices ? 'TRIANGLES' : 'ATTRIBUTES';
    // No filters, quantization or vertex reorder. AO values and distant
    // indices are addressed by the original vertex number.
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, byteStride, mode, 1);
    view.buffer = 1;
    view.byteOffset = uncompressed;
    uncompressed += align(view.byteLength);
    const spec = { buffer: 0, byteOffset: store(packed), byteLength: packed.length, byteStride, count, mode };
    view.extensions = { [codec]: spec };
  }
  if (!uncompressed) return glb;
  (doc.extensionsUsed ??= []).push(codec);
  (doc.extensionsRequired ??= []).push(codec);
  doc.buffers = [
    { byteLength: size },
    { byteLength: uncompressed, extensions: { [codec]: { fallback: true } } },
  ];
  return binary(doc, data, size);
}
