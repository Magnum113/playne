import * as THREE from 'three';
import {
  PROBE_EDGE,
  PROBE_COLUMNS,
  PROBE_PEAK,
  HORIZON,
  PROBE_WIDTH,
  probePair,
  probeCount,
} from './probe-layout.js';

// Two lookups for the whole coat, including clearcoat. Replace just the
// sharp environment term. The sky still provides diffuse and rough IBL,
// Three's BRDF still handles Fresnel, direct lighting, cracks and shadows.
const lookup = `
uniform sampler2D trackLight;
uniform vec3 probeA, probeB;
uniform vec4 probeUV;
uniform vec4 probeStep;
vec2 octTile(vec3 r) {
  r /= max(.0001, dot(abs(r),vec3(1.)));
  // Fold the lower hemisphere out towards the corners. The baker
  // unfolds it in the opposite direction. At zero use a positive sign.
  r.xz += (2.*step(vec2(0.),r.xz)-1.)*max(0.,-r.y);
  return .5+.5*r.xz;
}
vec3 localLight(vec3 r,vec3 worldPos) {
  // Approximate parallax near barriers, less correction towards the sky.
  float invRange = mix(.039,.008,smoothstep(.22,.86,abs(r.y)));
  vec2 a = octTile(r + (worldPos-probeA)*invRange);
  vec2 b = octTile(r + (worldPos-probeB)*invRange);
  vec3 c0=texture2D(trackLight,probeUV.xy+a*probeStep.xy).rgb;
  vec3 c1=texture2D(trackLight,probeUV.zw+b*probeStep.xy).rgb;
  return mix(c0*c0,c1*c1,probeStep.z)*probeStep.w;
}
`;
const lighting = `
#if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
  vec3 probeRay = reflect(-geometryViewDir,geometryNormal) * mat3(viewMatrix);
  vec3 source = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec3 localEnv = localLight(probeRay,source);
  #ifdef TRACK_GLASS
    localEnv = localEnv*2.35 + vec3(.034,.065,.102)*smoothstep(-.4,.74,probeRay.y);
  #endif
  float polished = 1.-smoothstep(.2,.62,material.roughness);
  radiance = mix(radiance,localEnv,.78*polished);
  #ifdef USE_CLEARCOAT
    clearcoatRadiance=mix(clearcoatRadiance,localEnv,.8*(1.-smoothstep(.18,.58,material.clearcoatRoughness)));
  #endif
#endif
`;

function apply(material, uniforms) {
  const glazing = material.name === 'Race_Glass' || material.userData.k === 'glass';
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (glazing ? '-track-glass' : '-track-light');
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (glazing) shader.defines = { ...shader.defines, TRACK_GLASS: 1 };
    shader.fragmentShader =
      lookup +
      shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\n' + lighting,
      );
  };
  material.needsUpdate = true;
}

// Decode a single panorama even when several tracks share a cached bundle.
const panoramas = import.meta.glob('./assets/light-*.webp', { query: '?url&inline', import: 'default' });

export async function trackLight(key, length, at, night = false) {
  const load = panoramas['./assets/light-' + key + '.webp'];
  if (!load) return;
  const texture = await load()
    .then((url) => new THREE.TextureLoader().loadAsync(url))
    .catch(() => null);
  if (!texture) return;
  const { width, height } = texture.image;
  const count = probeCount(length);
  if (width !== PROBE_WIDTH || height !== Math.ceil(count / PROBE_COLUMNS) * PROBE_EDGE) {
    texture.dispose();
    return;
  }
  texture.name = 'Light · ' + key;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.flipY = false;
  const slots = Array.from({ length: count }, (_, i) => {
    const p = at((i * length) / count);
    return {
      center: new THREE.Vector3(p.x, p.y + 1.12, p.z),
      u: ((i % PROBE_COLUMNS) * PROBE_EDGE + 0.5) / width,
      v: (Math.floor(i / PROBE_COLUMNS) * PROBE_EDGE + 0.5) / height,
    };
  });
  const targets = new WeakMap();
  function attach(car) {
    const uniform = {
      trackLight: { value: texture },
      probeA: { value: null },
      probeB: { value: null },
      probeUV: { value: new THREE.Vector4() },
      probeStep: { value: new THREE.Vector4((PROBE_EDGE - 1) / width, (PROBE_EDGE - 1) / height, 0, 1) },
    };
    for (const surface of car.finishes) if (surface) apply(surface, uniform);
    targets.set(car, uniform);
    return uniform;
  }
  const pair = new THREE.Vector3();
  const update = (car, s, water = 0) => {
    if (!car.finishes || !Number.isFinite(s)) return;
    const u = targets.get(car) ?? attach(car);
    probePair(s, length, key !== 'snow', pair);
    const a = slots[pair.x],
      b = slots[pair.y];
    u.probeA.value = a.center;
    u.probeB.value = b.center;
    u.probeUV.value.set(a.u, a.v, b.u, b.v);
    u.probeStep.value.z = pair.z;
    u.probeStep.value.w = PROBE_PEAK * (night ? 1.09 : 0.69) * (1 - 0.39 * water);
  };
  update.pavement = (material) => pavement(material, texture, length, count, night);
  return update;
}

// For a rough surface a filtered horizon is enough. One vertex texture
// lookup uses the same atlas as the cars, with no extra screen pass.
function pavement(material, texture, length, count, night) {
  const init = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-horizon';
  material.onBeforeCompile = function (shader, renderer) {
    init.call(this, shader, renderer);
    const { width, height } = texture.image;
    shader.uniforms.trackLight = { value: texture };
    shader.uniforms.lapUV = {
      value: new THREE.Vector4(1 / length, count / height, 0.5 / height, night ? 1.32 : 0.81),
    };
    shader.vertexShader =
      `
      uniform sampler2D trackLight;
      uniform vec4 lapUV;
      varying vec3 horizon;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec2 ray=position.xz-cameraPosition.xz;
      float angle=ray.x/max(.01,abs(ray.x)+abs(ray.y));
      if(ray.y<0.) angle=(2.-abs(angle))*(angle<0.?-1.:1.);
      vec2 roadST=vec2(${(PROBE_EDGE * PROBE_COLUMNS + 1.5 + HORIZON / 2) / width}+angle*${(HORIZON * 0.25) / width},
        lapUV.z+fract(uv.y*lapUV.x)*lapUV.y);
      vec3 lowSky=textureLod(trackLight,roadST,0.).rgb;
      horizon=lowSky*lowSky*${PROBE_PEAK.toFixed(1)}*lapUV.w;
    `,
      );
    shader.fragmentShader =
      'varying vec3 horizon;\n' +
      shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        `
      #include <lights_fragment_maps>
      #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
        float grazing=1.-clamp(dot(geometryViewDir,geometryNormal),0.,1.);
        radiance=mix(radiance,horizon,.39+.54*grazing);
      #endif
    `,
      );
  };
  material.needsUpdate = true;
}
