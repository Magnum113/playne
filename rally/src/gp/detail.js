import * as THREE from 'three';

const { floor, imul } = Math;
const fade = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, t) => a + (b - a) * t;
function hash(x, y) {
  let n = imul(x, 0x1f123bb5) ^ imul(y, 0x54f91315);
  n = imul(n ^ (n >>> 16), 0x7feb352d);
  n = imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y, period = 65536) {
  const i = floor(x),
    j = floor(y),
    u = fade(x - i),
    v = fade(y - j),
    mask = period - 1;
  return lerp(
    lerp(hash(i & mask, j & mask), hash((i + 1) & mask, j & mask), u),
    lerp(hash(i & mask, (j + 1) & mask), hash((i + 1) & mask, (j + 1) & mask), u),
    v,
  );
}

export function fbm(x, y, period = 65536) {
  return (
    (8 * noise(x, y, period) +
      4 * noise(x * 2, y * 2, period * 2) +
      2 * noise(x * 4, y * 4, period * 4) +
      noise(x * 8, y * 8, period * 8)) /
    15
  );
}

// Packed, periodic microrelief. RG are the transverse and longitudinal
// slopes, B is the tyre imprint or loose grain, A is broad variation.
function tile(rubber) {
  const n = rubber ? 512 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  const bitmap = ctx.createImageData(n, n);
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v = y / n,
        i = y * n + x;
      const weather = fbm(u * 8, v * 8, 8);
      const grit = hash(x, y) - 0.5;
      let press = 0;
      if (rubber) {
        const axle = Math.abs((u - 0.5) * 6.4) - 0.8;
        const tread = Math.cos(v * 72 * 2 * Math.PI + Math.abs(axle) * 34);
        const envelope = fade(Math.max(0, Math.min(1, (0.199 - Math.abs(axle)) * 18)));
        press = envelope * (0.67 + 0.26 * fade(0.5 + tread * 0.5) + 0.07 * Math.cos(axle * 106));
        height[i] = 0.033 * grit + weather * 0.094 - 0.35 * press;
      } else {
        press = 0.54 + grit * 0.74 + Math.sin(80 * Math.PI * u + weather * 5) * 0.064;
        height[i] = 0.29 * grit + weather + 0.14 * press;
      }
      bitmap.data[i * 4 + 2] = press * 255;
      bitmap.data[i * 4 + 3] = weather * 255;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = height[y * n + ((x + 1) & (n - 1))] - height[y * n + ((x - 1) & (n - 1))];
      const dy = height[((y + 1) & (n - 1)) * n + x] - height[((y - 1) & (n - 1)) * n + x];
      bitmap.data[i * 4] = 128 - 378 * dx;
      bitmap.data[i * 4 + 1] = 128 - 378 * dy;
    }
  ctx.putImageData(bitmap, 0, 0);
  // Keep the unpremultiplied samples across WebKit and Chrome.
  const texture = new THREE.DataTexture(bitmap.data, n, n, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // Preserve the long tyre marks. Finer aggregate should average out sooner.
  texture.anisotropy = rubber ? 8 : 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function reliefMaps() {
  const tread = tile(true),
    grain = tile(false);
  return {
    tread,
    grain,
    dispose() {
      tread.dispose();
      grain.dispose();
    },
  };
}

// Backlit canopy edges and the crests of grassy embankments. The sun
// direction follows the actual scene light, including weather changes.
// Low mist settles around the asphalt. In a shower a uniform exponential
// fog would turn the entire hill at 250 m into one opaque polygon.
const valleyFog = `
  #if defined(USE_FOG) && defined(FOG_EXP2)
    float aboveRoad = max(0.,dot(-vViewPosition,viewMatrix[1].xyz));
    float lowAir = 1.-.52*smoothstep(4.,78.,aboveRoad);
    float optical = fogDensity*vFogDepth*lowAir;
    gl_FragColor.rgb = mix(gl_FragColor.rgb,fogColor,1.-exp(-optical*optical));
  #endif
`;
export function bankMaterial(maps) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.customProgramCacheKey = () => 'gp-bank';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.gpGrain = { value: maps.grain };
    const varying = 'varying vec3 gpPos; varying float gpThin;\n';
    shader.vertexShader =
      varying +
      'attribute float crest;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        gpPos=position; gpThin=crest;
      `,
      );
    shader.fragmentShader =
      varying +
      'uniform sampler2D gpGrain;\n' +
      shader.fragmentShader
        .replace('#include <fog_fragment>', valleyFog)
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec2 st = gpPos.xz;
        vec4 n = texture2D(gpGrain,st*.35);
        float fine = texture2D(gpGrain,st*.039).a;
        diffuseColor.rgb *= (.64+.47*fine+.27*n.b);
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        #if NUM_DIR_LIGHTS > 0
          vec3 lit = directionalLights[0].color;
          float toward = max(0.,dot(normalize(-vViewPosition),directionalLights[0].direction));
          float edge = gpThin * pow(toward,3.) * (.4+n.a);
          outgoingLight += lit*edge*vec3(.073,.073,.014);
        #endif
        outgoingLight += gpThin*vec3(.004,.008,.013);
        #include <opaque_fragment>
      `,
        );
  };
  return mat;
}

// The racing series shares the original rally branch atlas. Use its cutout,
// relief and luminance with the summer foliage pigments authored in Blender.
export function branchMaterial(map, normalMap) {
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    vertexColors: true,
    roughness: 0.86,
    envMapIntensity: 0.72,
    side: THREE.DoubleSide,
    alphaTest: 0.39,
  });
  // Prefilter subpixel needles in the existing atlas instead of letting
  // the alpha test pick a different set of leaves at each camera position.
  map.anisotropy = normalMap.anisotropy = 4;
  mat.normalScale.set(0.66, 0.66);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float gpBough;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ngpBough=position.y;');
    shader.fragmentShader =
      'varying float gpBough;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        diffuseColor *= texture2D(map, vMapUv, .62);
        float daylight = dot(diffuseColor.rgb,vec3(.21,.72,.07));
        float crown = smoothstep(.5,11.,gpBough);
        float tip = smoothstep(.2,.94,1.-vMapUv.y);
        diffuseColor.rgb = vec3(.33+.34*daylight)*(.53+.37*crown)*(.56+.44*tip);
        vec2 pixel = fwidth(vMapUv) * vec2(2048.,1024.);
        diffuseColor.a *= 1. + clamp(log2(max(pixel.x,pixel.y)),0.,6.)*.29;
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        #if NUM_DIR_LIGHTS > 0
          float toward = max(0.,dot(normalize(-vViewPosition),directionalLights[0].direction));
          outgoingLight += directionalLights[0].color*vec3(.033,.043,.007)*pow(toward,3.)*tip*(.58+.42*crown);
        #endif
        outgoingLight += vec3(.003,.007,.012)*tip;
        #include <opaque_fragment>
      `,
        );
  };
  return mat;
}

// Mid- and long-distance trees are three crossed planes, sharing a
// silhouette generated from the same branch cutouts as the near mesh.
export function canopyMaterial(map, conifer) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 568;
  const g = canvas.getContext('2d');
  g.fillStyle = '#594637';
  g.beginPath();
  g.moveTo(179, 568);
  g.lineTo(192, conifer ? 36 : 116);
  g.lineTo(205, 568);
  g.fill();
  const layer = document.createElement('canvas');
  layer.width = canvas.width;
  layer.height = canvas.height;
  const c = layer.getContext('2d');
  const source = map.image,
    w = source.width / 4;
  for (let i = 0; i < 8; i++) {
    c.clearRect(0, 0, 384, 568);
    c.globalCompositeOperation = 'source-over';
    for (let j = 0; j < 20; j++) {
      const t = (i + hash(i, j)) / 8;
      const a = hash(i + 1, j + 15) * Math.PI * 2;
      const side = j % 2 === 0 ? -1 : 1;
      const r = conifer ? (1 - 0.84 * t) * 126 : Math.sin((0.08 + 0.84 * t) * Math.PI) * 111;
      const x = 192 + 0.55 * r * Math.sin(a);
      const z = conifer ? 452 - t * 391 : 381 - t * 258;
      const width = conifer ? 58 : 85;
      c.save();
      c.translate(x, z);
      c.rotate(side * (1.98 - t * 1.03 + hash(j + 7, i + 3) * 0.51));
      c.drawImage(
        source,
        (j % 4) * w,
        0,
        w,
        source.height,
        -width * 0.5,
        conifer ? -r : -96,
        width,
        conifer ? r : 96,
      );
      c.restore();
    }
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = (
      conifer
        ? ['#1b3729', '#22472e', '#294e33', '#305334', '#3b613a', '#486d3a', '#537240', '#5c8047']
        : ['#345222', '#435f2b', '#547831', '#5e8237', '#6a8c41', '#739342', '#7ea345', '#8baa4d']
    )[i];
    c.fillRect(0, 0, 384, 568);
    g.drawImage(layer, 0, 0);
  }
  // Uneven tones keep neighbouring trees distinct even when a whole
  // canopy is represented by less than fifty pixels.
  const pixels = g.getImageData(0, 0, 384, 568);
  const bytes = pixels.data;
  for (let y = 0; y < 568; y++)
    for (let x = 0; x < 384; x++) {
      const i = (y * 384 + x) * 4;
      if (!bytes[i + 3]) continue;
      const k = 0.59 + 0.61 * fbm(x * 0.042, y * 0.042);
      bytes[i] *= k;
      bytes[i + 1] *= k;
      bytes[i + 2] *= k;
    }
  g.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.31 });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, .68);')
      .replace('#include <fog_fragment>', valleyFog)
      .replace(
        '#include <opaque_fragment>',
        `
      #if NUM_DIR_LIGHTS > 0
        float through = max(0.,dot(normalize(-vViewPosition),directionalLights[0].direction));
        outgoingLight += directionalLights[0].color*vec3(.019,.023,.004)*pow(through,3.)*(1.-vMapUv.y);
      #endif
      #include <opaque_fragment>
    `,
      );
  };
  return mat;
}

// Project the same periodic slope field from all three axes. Steep cuts
// get the same grain size as the horizontal top faces, without stretched UVs.
export function stoneMaterial(maps) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.89, color: 0x80766b });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.gpStone = { value: maps.grain };
    const vary = 'varying vec3 gpStonePos; varying vec3 gpStoneNormal;\n';
    shader.vertexShader =
      vary +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      gpStonePos=(instanceMatrix*vec4(position,1.)).xyz;
      gpStoneNormal=normalize(mat3(instanceMatrix)*objectNormal);
    `,
      );
    shader.fragmentShader =
      vary +
      'uniform sampler2D gpStone;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec3 st=gpStonePos*.146;
        vec3 wt=pow(abs(gpStoneNormal),vec3(3.));
        wt/=dot(wt,vec3(1.));
        vec4 a=texture2D(gpStone,st.yz);
        vec4 b=texture2D(gpStone,st.xz);
        vec4 c=texture2D(gpStone,st.xy);
        vec4 variation=a*wt.x+b*wt.y+c*wt.z;
        diffuseColor.rgb *= .32 + .85*variation.a + .22*variation.b;
        diffuseColor.rgb *= .83+.11*sin((gpStonePos.y+variation.a*.21)*9.);
      `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
        #include <normal_fragment_maps>
        vec3 bump=wt.x*vec3(0.,a.rg-.5)+wt.y*vec3(b.r-.5,0.,b.g-.5)+wt.z*vec3(c.rg-.5,0.);
        normal=normalize(normal+mat3(viewMatrix)*bump*.42);
      `,
        );
  };
  return mat;
}

// All side barriers share the existing relief map. The secondary coordinates
// are in metres, so the concrete joints and rubber streaks continue across a
// billboard, even at the boundary between two culling sectors.
export function barrierMaterial(maps, vinyl) {
  const panel = new THREE.MeshLambertMaterial({
    color: vinyl ? 0xffffff : 0xbfc2bf,
    map: vinyl || null,
    side: THREE.DoubleSide,
  });
  panel.customProgramCacheKey = () => 'gp-barrier';
  panel.onBeforeCompile = (shader) => {
    shader.uniforms.scuffMap = { value: maps.grain };
    shader.vertexShader =
      'attribute vec2 alongRail; varying vec2 gpRail;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n gpRail = alongRail;');
    shader.fragmentShader =
      'varying vec2 gpRail; uniform sampler2D scuffMap;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        vec2 st = gpRail;
        vec4 sand = texture2D(scuffMap, st*vec2(.27,.44));
        vec4 stain = texture2D(scuffMap, st*vec2(.027,1.12));
        float nearRail = 1.-smoothstep(42.,135.,length(vViewPosition));
        float dist = abs(fract(st.x*.25+.5)-.5)*4.;
        float aa = max(fwidth(st.x),.003);
        float joinLine = 1.-smoothstep(.006,.016+aa,dist);
        float plug = 1.-smoothstep(.009,.022+aa,length(vec2(dist-.158,abs(st.y-.62)-.29)));
        float wear = smoothstep(.49,.8,stain.a+(.08*sand.b))*(1.-smoothstep(.12,.22+.18*stain.a,abs(st.y-.43)));
        float grime = 1.-smoothstep(-.02,.37,st.y+(.5-sand.a)*.26);
        #ifdef USE_MAP
          diffuseColor.rgb *= 1.+(sand.b-.5)*.084;
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.084,.073,.064),wear*.42*nearRail);
        #else
          diffuseColor.rgb *= .7+.35*sand.a+.2*sand.b;
          diffuseColor.rgb += (.5-sand.r)*.024;
          diffuseColor.rgb *= 1.-wear*.49*nearRail;
        #endif
        diffuseColor.rgb *= max(.19,1.-.24*grime-nearRail*(.48*joinLine+.63*plug));
      `,
      );
  };
  return panel;
}
