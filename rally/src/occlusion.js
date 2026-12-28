import * as THREE from 'three';
import { readTable } from './baked-data.js';

// One optional file, shared by every loader. Each model retains only one
// normalized byte per vertex. A missing or stale bake leaves the model lit.
const loadShade = () => import('./assets/shade.bin?url&inline');
let table;
export async function occlusion(name) {
  const data = await (table ??= readTable(loadShade).catch(() => null));
  const parts = data?.index[name];
  return (key, geometry, primitive = 0) => {
    const span = parts?.[key]?.[primitive];
    if (span && span[1] === geometry.attributes.position.count && span[0] + span[1] <= data.values.length) {
      geometry.setAttribute(
        'shelter',
        new THREE.BufferAttribute(data.values.subarray(span[0], span[0] + span[1]), 1, true),
      );
    } else if (name === 'gp26.glb') unshaded(geometry);
  };
}

// The merged rival model includes a separate light without baked shadows.
export function unshaded(geometry) {
  geometry.setAttribute(
    'shelter',
    new THREE.BufferAttribute(new Uint8Array(geometry.attributes.position.count), 1, true),
  );
}

const active = new WeakSet();
export function shadeMaterial(material) {
  if (active.has(material)) return;
  active.add(material);
  const init = material.onBeforeCompile;
  const id = material.customProgramCacheKey();
  material.customProgramCacheKey = () => id + '-occluded';
  material.onBeforeCompile = function (shader, renderer) {
    init.call(this, shader, renderer);
    shader.vertexShader =
      'attribute float shelter; varying float enclosure;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        'enclosure=shelter;\n#include <project_vertex>',
      );
    shader.fragmentShader =
      'varying float enclosure;\n' +
      shader.fragmentShader.replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        float cavity = smoothstep(.015,.94,enclosure);
        reflectedLight.indirectDiffuse *= 1.-.77*cavity;
        reflectedLight.indirectSpecular *= 1.-.73*cavity;
        reflectedLight.directDiffuse *= 1.-.31*cavity;
        reflectedLight.directSpecular *= 1.-.21*cavity;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= 1.-.69*cavity;
        #endif
      `,
      );
  };
}
