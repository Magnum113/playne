import * as THREE from 'three';
import { library } from './models.js';

// Three broadleaf sprays and a split palm frond baked in Blender. Near and
// distant variants use the same pigment and alpha coverage. No leaf sorting.
export async function boulevard() {
  const parts = await library('boulevard.glb');
  return Object.fromEntries(parts.map(({ name, meshes }) => [name, meshes[0].geometry]));
}

export function leafy(map, grove = false) {
  map.flipY = false;
  map.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({
    map,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.39,
  });
  mat.customProgramCacheKey = () => (grove ? 'deciduous' : 'boulevard');
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 canopy;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        ${grove ? 'vMapUv.x -= .75 * step(.75,vMapUv.x);' : ''}
        float crown = smoothstep(1.,${grove ? '12.' : '7.'},position.y);
        vec2 origin=instanceMatrix[3].xz;
        canopy = vec2(crown,fract(dot(origin,vec2(.1327,.351))));
      `,
      );
    shader.fragmentShader =
      'varying vec2 canopy;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        vec4 bough=texture2D(map,vMapUv,.43);
        vec2 footprint=fwidth(vMapUv)*vec2(textureSize(map,0));
        float mip=clamp(log2(max(footprint.x,footprint.y)),0.,6.);
        float leaf=step(vColor.r,vColor.g);
        float tip=smoothstep(.04,.91,1.-vMapUv.y);
        float rim=smoothstep(.5,.91,bough.a);
        float thickness=leaf*tip*(1.17-.52*rim);
        // Keep the trunk opaque. Slightly thicken filtered silhouettes.
        diffuseColor.a*=mix(1.,bough.a*(1.+mip*${grove ? '.115' : '.18'}),leaf);
        vec3 pigment=mix(bough.rgb,vec3(dot(bough.rgb,vec3(.26,.64,.1))),.25)*vec3(.67,.52,.76);
        pigment*=mix(vec3(.74,1.,1.04),vec3(1.13,1.,.72),canopy.y);
        diffuseColor.rgb*=mix(vec3(.75),pigment*(.37+.62*canopy.x)*(.71+.74*tip),leaf);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.23,.66,.11))),.16*leaf);
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        #if NUM_DIR_LIGHTS > 0
          float through=max(0.,dot(normalize(-vViewPosition),directionalLights[0].direction));
          float edge=through*through*through*(.13+.87*canopy.x)*(.44+2.08*thickness);
          vec3 scatter=directionalLights[0].color*vec3(.051,.052,.016)*edge;
          outgoingLight+=(scatter+vec3(.008,.015,.013))*bough.rgb*leaf;
        #endif
        #include <opaque_fragment>
      `,
        );
  };
  return mat;
}
