import * as THREE from 'three';
import { readTable } from './baked-data.js';

const loadRivals = () => import('./assets/rivals.bin?url&inline');
let archive;
const reduced = new WeakMap();

// Only a grid with road car rivals needs the secondary index buffers.
export async function rivalData(key, load = loadRivals) {
  const data = await (archive ??= readTable(load).catch(() => null));
  const parts = data?.index[key];
  if (!parts) return;
  return (name, i, geometry) => {
    if (reduced.has(geometry)) return reduced.get(geometry);
    const record = parts[name]?.[i];
    if (!record) return;
    const [start, n, vertices, count] = record;
    if (
      geometry.attributes.position.count !== vertices ||
      geometry.index?.count !== count ||
      (start + n) * 2 > data.values.length
    )
      return;
    // The compressed file stores 16-bit deltas, not another copy of the
    // vertex data. Only the index changes on a transition.
    const delta = new DataView(data.values.buffer, data.values.byteOffset + start * 2, n * 2);
    const indices = new Uint16Array(n);
    let at = 0;
    for (let k = 0; k < n; k++) {
      at = (at + delta.getUint16(k * 2, true)) & 65535;
      if (at >= vertices) return;
      indices[k] = at;
    }
    const lod = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(geometry.attributes)) lod.setAttribute(key, attr);
    lod.boundingSphere = geometry.boundingSphere;
    lod.setIndex(new THREE.BufferAttribute(indices, 1));
    reduced.set(geometry, lod);
    return lod;
  };
}

export function selectDetail(root, shapes, studs = []) {
  if (!shapes.length) return;
  let far = false;
  return (eye, range) => {
    const e = root.matrix.elements;
    const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
    const next = d2 > (range + (far ? -2 : 2)) ** 2;
    if (next === far) return;
    far = next;
    for (const [mesh, full, reduced] of shapes) mesh.geometry = far ? reduced : full;
    for (const mesh of studs) mesh.visible = !far;
  };
}
