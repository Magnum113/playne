import * as THREE from 'three';
import { vehicles } from './vehicles.js';

// Для 2048² достаточно силуэта из Blender, без внутренних салонных деталей,
// надписей и шипов. В обычный кадр и в отражение всегда идёт полный кузов.
let meshes;
const mask = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
export async function prepareShadows(library) {
  if (!matchMedia('(pointer:coarse)').matches) return;
  const parts = await library('casters.glb').catch(() => []);
  meshes = new Map(parts.map(({ name, meshes }) => [name, meshes[0].geometry]));
}
function caster(parent, geometry, depth) {
  const mesh = new THREE.Mesh(geometry, mask);
  mesh.castShadow = true;
  if (depth) mesh.customDepthMaterial = depth;
  geometry.setDrawRange(0, 0);
  mesh.onBeforeShadow = () => geometry.setDrawRange(0, Infinity);
  mesh.onAfterShadow = () => geometry.setDrawRange(0, 0);
  parent.add(mesh);
}

// Three copies a material's colour map into its shared depth material.
// A solid wheel needs no alpha mask. Keeping the last livery bound here
// could upload the previous car's texture again on the next shadow pass.
export function opaqueShadow(renderer, object, camera, shadowCamera, geometry, depth) {
  if (!depth.alphaTest && !object.material.alphaHash) depth.map = null;
}

// Keep opaque parts on one non-instanced depth program. The renderer’s
// default depth material is also used for masked scenery and instancing,
// which can otherwise require new vertex bindings during the first crash.
let panelDepth;
export function solidPart(mesh) {
  const m = mesh.material;
  if (!m || mesh.customDepthMaterial || m.alphaTest || m.alphaHash || m.displacementMap) return;
  panelDepth ??= new THREE.MeshDepthMaterial();
  mesh.customDepthMaterial = panelDepth;
  mesh.onBeforeShadow = opaqueShadow;
}

export function vehicleShadows(root, id, shell, wheels) {
  const body = meshes?.get(vehicles[id].key);
  if (!body || !shell) return;
  root.traverse((part) => {
    if (part.customDepthMaterial === shell.depth) part.castShadow = false;
  });
  caster(root, body, shell.depth);
  const tyre = meshes.get('tyre');
  if (id === 0 && tyre)
    for (const w of wheels) {
      const hub = w.userData.spin.children[0];
      for (const part of hub.children) part.castShadow = false;
      caster(hub, tyre);
    }
  return body;
}
