import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Each Blender part is one rigid object. Its untextured paint, steel,
// rubber and trim share a transform in the view, reflection and shadow.
// Keep the original indexed triangles, normals and per-face PBR values.
function surfaceShader(shader) {
  shader.vertexShader =
    'attribute vec2 finishRM; flat varying vec2 panelRM;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n panelRM = finishRM;');
  shader.fragmentShader =
    'flat varying vec2 panelRM;\n' +
    shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = panelRM.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = panelRM.y;');
}

export function panelMeshes(parts) {
  const solid = [],
    mapped = [];
  for (const p of parts) {
    if (p.material.map || p.material.transparent || p.material.alphaMap) mapped.push(p);
    else solid.push(p);
  }
  if (solid.length < 2) return parts;
  const shapes = solid.map(({ geometry, material }) => {
    const g = new THREE.BufferGeometry();
    g.setIndex(geometry.index);
    const { position, normal } = geometry.attributes;
    g.setAttribute('position', position);
    g.setAttribute('normal', normal);
    const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    const finish = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    const { r, g: green, b } = material.color;
    for (let i = 0; i < position.count; i++) {
      color.setXYZ(i, r, green, b);
      finish.setXY(i, material.roughness, material.metalness);
    }
    g.setAttribute('color', color);
    g.setAttribute('finishRM', finish);
    return g;
  });
  const geometry = mergeGeometries(shapes);
  if (!geometry) return parts;
  const material = new THREE.MeshStandardMaterial({
    name: 'Kit_shell',
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  material.onBeforeCompile = surfaceShader;
  return [{ geometry, material, packed: true }, ...mapped];
}
