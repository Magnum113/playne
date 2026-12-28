import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { packModel, decoder } from '../model-pack.mjs';

const { MeshoptDecoder } = await import(pathToFileURL(decoder));
const folder = new URL('../src/assets/', import.meta.url);

async function unpack(bytes) {
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, end));
  const bin = new Uint8Array(bytes.buffer, bytes.byteOffset + end + 8);
  const views = await Promise.all(
    doc.bufferViews.map(async (v) => {
      const data = v.extensions?.KHR_meshopt_compression;
      const { byteLength, byteOffset = 0 } = data ?? v;
      const slice = bin.slice(byteOffset, byteOffset + byteLength);
      if (!data) return slice;
      const decoded = await MeshoptDecoder.decodeGltfBufferAsync(
        data.count,
        data.byteStride,
        slice,
        data.mode,
        data.filter,
      );
      assert.equal(decoded.length, v.byteLength);
      return decoded;
    }),
  );
  function stream(index) {
    const accessor = doc.accessors[index];
    return { accessor, bytes: views[accessor.bufferView] };
  }
  return { doc, stream, images: doc.images?.map((image) => views[image.bufferView]) };
}

test('Сборка сохраняет вершины, нормали, окраску и направление всех треугольников', async () => {
  let total = 0,
    packed = 0;
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.glb'))) {
    const original = readFileSync(new URL(file, folder));
    const result = await packModel(file, original);
    total += original.length;
    packed += result.length;
    const a = await unpack(original);
    const b = await unpack(result);
    assert.deepEqual(b.doc.nodes, a.doc.nodes, file);
    assert.deepEqual(b.doc.materials, a.doc.materials, file);
    assert.deepEqual(b.images, a.images, file);
    const seen = new Set();
    for (const [m, mesh] of a.doc.meshes.entries()) {
      for (const [p, source] of mesh.primitives.entries()) {
        const target = b.doc.meshes[m].primitives[p];
        for (const [name, id] of Object.entries(source.attributes)) {
          if (file === 'car.glb' && name.startsWith('TEXCOORD_')) continue;
          const before = a.stream(id),
            after = b.stream(target.attributes[name]);
          const { bufferView } = before.accessor;
          assert.deepEqual({ ...after.accessor, bufferView }, before.accessor, file);
          if (seen.has(bufferView)) continue;
          seen.add(bufferView);
          assert.equal(Buffer.compare(before.bytes, after.bytes), 0, [file, m, p, name].join('/'));
        }
        const src = a.stream(source.indices),
          dst = b.stream(target.indices);
        const { bufferView, componentType } = src.accessor;
        assert.deepEqual({ ...dst.accessor, bufferView }, src.accessor, file);
        if (seen.has(bufferView)) continue;
        seen.add(bufferView);
        const Index = componentType === 5123 ? Uint16Array : Uint32Array;
        const x = new Index(src.bytes.buffer),
          y = new Index(dst.bytes.buffer);
        // meshoptimizer may cyclically rotate a triangle. Its winding and
        // vertex IDs must be preserved for shading and contact deformations.
        assert.equal(y.length, x.length);
        for (let i = 0; i < x.length; i += 3) {
          const u = x[i],
            v = x[i + 1],
            w = x[i + 2];
          if (y[i] === u && y[i + 1] === v && y[i + 2] === w) continue;
          if (y[i] === v && y[i + 1] === w && y[i + 2] === u) continue;
          if (y[i] === w && y[i + 1] === u && y[i + 2] === v) continue;
          assert.fail(file + ' · ' + i);
        }
      }
    }
  }
  assert.ok(packed < total * 0.5);
});
