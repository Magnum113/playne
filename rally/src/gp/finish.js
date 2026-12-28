import * as THREE from 'three';
import { coatShader, flexShader } from '../road-detail.js';

// Одна таблица параметров для всех ливрей и уровней детализации. Совпадает с
// индексами цветов в formula26.py. Каналы R/G/B — лак, шероховатость, металл.
let shell, wheel, grain, diode;
const relief = new Map();
function data(bytes, n, h = n) {
  const tex = new THREE.DataTexture(bytes, n, h);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
function properties(isWheel) {
  const n = 128;
  const bytes = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = ((i % n) + 0.5) / n,
      y = (Math.floor(i / n) + 0.5) / n;
    let coat = 1,
      rough = 0.25,
      metal = 0.16;
    if (isWheel) {
      // Совпадает с полосой образцов диска под развёрткой протектора.
      const alloy = x > 0.72 && y > 0.8 && x > 0.817;
      coat = 0;
      rough = alloy ? 0.2 : 0.9;
      metal = alloy ? 1 : 0;
    } else if (y < 0.056) {
      const k = Math.floor(x * 32);
      if ([10, 11, 15, 22].includes(k)) {
        coat = 0;
        rough = 0.2;
        metal = 1;
      }
      if (k === 12 || k === 20) {
        coat = 0.22;
        rough = 0.49;
        metal = 0.28;
      }
      if (k === 13) {
        coat = 0;
        rough = 0.78;
        metal = 0.03;
      }
      if (k === 14 || k === 21) {
        coat = 1;
        rough = 0.05;
        metal = 0.75;
      }
    }
    bytes[i * 4] = coat * 255;
    bytes[i * 4 + 1] = rough * 255;
    bytes[i * 4 + 2] = metal * 255;
    bytes[i * 4 + 3] = 255;
  }
  const m = data(new Uint8Array(bytes.buffer), n);
  m.minFilter = m.magFilter = THREE.NearestFilter;
  m.generateMipmaps = false;
  return m;
}

// Периодическая высота превращается в пару склонов методом центральных разностей.
// У колеса нормали строятся по тому же профилю, что и углубления в резине.
function normals(height, n, pixels, tyre = false) {
  for (let y = 0; y < n; y++) {
    const prev = ((y + n - 1) % n) * n,
      next = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        t = 4 * i;
      const a = height[y * n + ((x + n - 1) % n)] - height[y * n + ((x + 1) % n)];
      const b =
        height[(tyre && y === 6 ? 391 * n : prev) + x] - height[(tyre && y === 391 ? 6 * n : next) + x];
      const inv = 127.5 / Math.sqrt(a * a + b * b + 1);
      pixels[t] = 127.5 + a * inv;
      pixels[t + 1] = 127.5 + b * inv;
      if (tyre) {
        pixels[t + 2] = 127.5 + inv;
        pixels[t + 3] = 255;
      }
    }
  }
  return data(new Uint8Array(pixels.buffer), n);
}
function randomSource() {
  let state = 17;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function fibres() {
  const n = 256,
    random = randomSource(),
    height = new Float32Array(n * n);
  const bytes = new Uint8ClampedArray(4 * n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const over = ((x >> 3) + (y >> 3)) % 4 < 2;
      const lane = over ? x : y;
      const crest = Math.sin((((lane & 7) + 0.5) * Math.PI) / 8);
      height[i] = crest * 0.31 + (lane & 1) * 0.025 + 0.075 * random();
      bytes[4 * i + 3] = 20 + 72 * crest + (over ? 114 : 0) + 38 * random();
    }
  // Наборы параллельных сколов от контакта с другим болидом. Синий канал
  // управляет потёртостью краски, альфа-канал — переплетением карбона.
  for (let j = 0; j < 7; j++) {
    const x0 = n * random(),
      y0 = n * random(),
      slope = random() * 0.25 - 0.125;
    for (let k = 0; k < 8; k++) {
      const x1 = x0 + random() * 32,
        y1 = y0 + random() * 16;
      const len = 22 + random() * 81;
      for (let d = 0; d < len; d++) {
        const i = (Math.floor(y1 + d * slope) & 255) * n + (Math.floor(x1 + d) & 255);
        bytes[4 * i + 2] = Math.max(bytes[4 * i + 2], (90 + 165 * random()) * Math.sin((d * Math.PI) / len));
      }
    }
  }
  const m = normals(height, n, bytes);
  m.channel = 1;
  m.wrapS = m.wrapT = THREE.RepeatWrapping;
  return m;
}
export function tireNormals(tex) {
  const name = tex.name === 'W' ? 'W' : tex.name === 'I' ? 'I' : 'slick';
  if (relief.has(name)) return relief.get(name);
  const n = tex.image.width;
  const src = tex.image.getContext('2d').getImageData(0, 0, n, n).data;
  const h = new Float32Array(n * n),
    random = randomSource();
  for (let i = 0; i < h.length; i++) {
    const x = i % n,
      y = (i / n) | 0;
    if (x > 364 && y < 397) {
      h[i] = (src[i * 4] < 22 ? -0.8 : 0) + 0.18 * random() + 0.055 * Math.cos(x * 1.7);
    } else if (x < 364) {
      const r2 = (182 - x) ** 2 + (182 - y) ** 2;
      if (r2 > 118 ** 2 && r2 < 163 ** 2)
        h[i] =
          0.12 * random() +
          (name === 'slick' ? Math.max(src[4 * i], src[4 * i + 1], src[4 * i + 2]) * 0.0016 : 0);
    }
  }
  const m = normals(h, n, new Uint8ClampedArray(4 * n * n), true);
  relief.set(name, m);
  return m;
}

export function clearcoatProperties() {
  return (shell ??= properties(false));
}
export function paintSurface(map, damage, surface, coat) {
  clearcoatProperties();
  grain ??= fibres();
  const paint = new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap: shell,
    roughness: 1,
    metalnessMap: shell,
    metalness: 1,
    clearcoatMap: shell,
    clearcoat: 1,
    clearcoatRoughness: 0.11,
    normalMap: grain,
  });
  paint.customProgramCacheKey = () => (coat ? 'gp26-coat-contacts' : 'gp26-coat');
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.gpHit = { value: damage };
    shader.uniforms.surfaceState = { value: surface };
    shader.vertexShader =
      'varying vec3 gpPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ngpPos=position;');
    shader.fragmentShader =
      'varying vec3 gpPos; uniform vec2 gpHit; uniform vec3 surfaceState;\n' +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `
        vec4 detail=texture2D(normalMap,vNormalMapUv);
        float carbon=step(.02,vMapUv.y)*step(vMapUv.y,.04)*
          (1.-step(.012,abs(vMapUv.x-.390625)));
        float hit=mix(gpHit.x,gpHit.y,smoothstep(-.4,.4,gpPos.z));
        float edge=max(smoothstep(.22,.68,abs(gpPos.x)),smoothstep(1.34,2.1,abs(gpPos.z)));
        float chip=detail.b*min(1.,hit*2.7)*edge;
        float facing=clamp(.65+gpPos.y*.98,.68,1.);
        diffuseColor.rgb*=facing*mix(1.,.51+detail.a*1.56,carbon);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.406,.43),chip);
        roughnessFactor=clamp(roughnessFactor+.52*chip+carbon*(.18*detail.a-.09),.05,1.);
        float lower=1.-smoothstep(.10,.51,gpPos.y);
        float dust=surfaceState.z*edge*lower*smoothstep(.18,.88,detail.a);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.133,.085),.72*dust);
        roughnessFactor=mix(roughnessFactor,.81,dust);
        float beads=smoothstep(.57,.74,detail.g)*surfaceState.y*edge;
        roughnessFactor=mix(roughnessFactor,.11,beads*.62);
        vec2 micro=(2.*detail.xy-1.)*(.055+.66*carbon+chip+.25*beads);
        normal=normalize(tbn*vec3(micro,sqrt(max(.01,1.-dot(micro,micro)))));
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        // Occlude the floor beneath the gearbox and the carbon diffuser.
        float diffuser=smoothstep(1.34,1.9,gpPos.z)*(1.-smoothstep(.19,.31,gpPos.y));
        outgoingLight*=1.-diffuser*.83;
        #include <opaque_fragment>
      `,
        );
    if (coat) {
      coatShader(shader, coat, { formula: true });
      shader.vertexShader =
        'uniform vec4 roadScars;\n' +
        shader.vertexShader.replace(
          'gpPos=position;',
          `
        gpPos=position;
        vec2 endDamage=mix(roadScars.xy,roadScars.zw,step(0.,position.z));
        float wing=smoothstep(1.69,2.13,abs(position.z));
        float bend=wing*endDamage.y*smoothstep(.22,.85,abs(position.x))*
          smoothstep(-.5,.4,position.x*endDamage.x);
        transformed.z-=sign(position.z)*bend*(.12+.05*sin(25.*position.x));
        transformed.y+=bend*(.074+.059*sin(10.*position.z));
      `,
        );
    }
  };
  return paint;
}
export function tyreSurface(map, surface, coat) {
  wheel ??= properties(true);
  const tyre = new THREE.MeshStandardMaterial({
    map,
    normalMap: tireNormals(map),
    roughness: 1,
    roughnessMap: wheel,
    metalness: 1,
    metalnessMap: wheel,
  });
  tyre.customProgramCacheKey = () => (coat ? 'gp-rubber-contact' : 'gp-rubber-temperature');
  tyre.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceState = { value: surface };
    shader.fragmentShader =
      'uniform vec3 surfaceState;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
         #include <roughnessmap_fragment>
         vec2 atlas=vMapUv*512.;
         float resolved=1.-smoothstep(.91,2.77,fwidth(atlas.x));
         if (atlas.x>364. && atlas.y<397.) {
           float face=abs(atlas.x-438.)/66.;
           float band=sin(1.48*atlas.x+1.23*sin(atlas.y*.049))*resolved;
           float peel=smoothstep(.48,.97,.59*band+.31*cos(atlas.x*.91)+.42*sin(atlas.y*.162));
           float pickup=clamp(surfaceState.x,0.,1.)*(.29+peel*.76+.36*smoothstep(.6,.95,face));
           // Scuffed, warm rubber loses the smooth mould finish at the
           // shoulders. The bands follow the tread even while it rotates.
           float shoulders=smoothstep(.62,.98,face);
           float swept=.5+.25*cos(atlas.x*.425)+.17*band;
           diffuseColor.rgb*=(1.+pickup*1.35)*(.85+.42*swept+.29*shoulders);
           diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.155,.105,.069),surfaceState.z*(.08+.24*peel));
           roughnessFactor=mix(.76+.14*shoulders-.107*swept,.65,pickup);
           roughnessFactor=mix(roughnessFactor,.49,surfaceState.y*.91);
         }
       `,
      );
    if (coat) {
      flexShader(shader, coat);
      shader.uniforms.wearMask = coat.shared.wearMask;
      shader.uniforms.roadFilm = coat.shared.roadFilm;
      shader.fragmentShader =
        'uniform sampler2D wearMask; uniform vec4 roadFilm;\n' +
        shader.fragmentShader.replace(
          '#include <lights_physical_fragment>',
          `
        if(vMapUv.x>.711 && vMapUv.y<.775){
          vec2 uv=vec2((vMapUv.x-.725)*3.8,vMapUv.y*1.325);
          vec3 grain=texture2D(wearMask,uv*vec2(.73,2.)).rgb;
          float edge=smoothstep(.26,.495,abs(uv.x-.5));
          float balls=smoothstep(.52,.81,grain.r)*edge*roadFilm.z;
          float sand=roadFilm.w*clamp(grain.r+balls+.24*edge,0.,1.);
          diffuseColor.rgb*=1.+balls*1.8;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.182,.106,.064),sand*.81);
          roughnessFactor=mix(roughnessFactor,.91,balls);
        }
        #include <lights_physical_fragment>
      `,
        );
    }
  };
  return tyre;
}
export function lampSurface() {
  if (!diode) {
    const n = 96,
      h = 144,
      pixels = new Uint8Array(n * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < n; x++) {
        const r = ((x % 24) - 11.5) ** 2 + ((y % 24) - 11.5) ** 2;
        const v = r < 78 ? 255 : r < 95 ? 118 : 12;
        const i = (y * n + x) * 4;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
        pixels[i + 3] = 255;
      }
    diode = data(pixels, n, h);
  }
  return new THREE.MeshBasicMaterial({ map: diode, toneMapped: false });
}
