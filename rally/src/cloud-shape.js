import * as THREE from 'three';

// Trim just the transparent corners. In [-1,1] UV space every retained
// edge lies outside the unit disc plus the 64px texture's linear filter.
// This also encloses the circular mask used for explosions.
export function cloudShape() {
  const shape = new THREE.BufferGeometry();
  const a = 0.24,
    b = 0.5;
  const vertices = [-b, -a, 0, -a, -b, 0, a, -b, 0, b, -a, 0, b, a, 0, a, b, 0, -a, b, 0, -b, a, 0];
  const uv = [];
  for (let i = 0; i < vertices.length; i += 3) uv.push(vertices[i] + 0.5, vertices[i + 1] + 0.5);
  shape.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex([0, 1, 7, 1, 6, 7, 1, 2, 6, 2, 5, 6, 2, 3, 5, 3, 4, 5]);
  return shape;
}
