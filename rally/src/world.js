// The place: noise, the road, snow, forest, rocks, mountains, sky. Everything is worked out from numbers, so the same race looks the same every time.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { LEN, Z } from './plan.js';
export { LEN };
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
import { clamp, lerp, sm, hash, rnd, noise, fbm, zone, roadX, LAKE, inLake, ground } from './course.js';
export { clamp, sm, hash, noise, zone, roadX, surf, LAKE } from './course.js';
export const at = (d, s) => V(d + roadX(s), ground(d, s), -s);
// ---- things all shaders share
export const U = {
  wa: { value: 0.7 },
  sunD: { value: V(0, 1, 0) },
  sunC: { value: V(1, 1, 1) },
  cars: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
  hazeA: { value: V(0.42, 0.56, 0.8) },
  hazeB: { value: V(1.55, 1.22, 1.02) },
  haze: { value: 1 },
  time: { value: 0 },
  night: { value: 0 },
  tRefl: { value: null },
  RM: { value: new THREE.Matrix4() },
};
for (const k of ['tSnow', 'tTrackN', 'tTrackM', 'tRockC', 'tRockN', 'tIce', 'tMount']) U[k] = { value: null };
const HEAD = `#define DARKA ${Z.dark[0].toFixed(1)}
#define PINA ${Z.pines[0].toFixed(1)}
#define PINB ${Z.pines[1].toFixed(1)}
uniform float wa;
#define DARKB ${Z.dark[1].toFixed(1)}
uniform mat4 cars[4];
// how much sky a car takes away from the ground under and beside it
float bandK(float s, float a, float b, float w) { return smoothstep(a - w, a + w, s) * (1.0 - smoothstep(b - w, b + w, s)); }
float darkK(float s) { return bandK(s, DARKA, DARKB, 26.0); }
float under(vec3 w) { float o = 1.0; for (int i = 0; i < 4; i++) { vec3 l = (cars[i] * vec4(w, 1.0)).xyz; if (abs(l.x) > 3.0 || abs(l.z) > 4.5) continue; float hi = exp(-max(-l.y - 0.10, 0.0) * 3.2); vec2 q = max(abs(l.xz) - vec2(0.62, 1.70), 0.0); float body = exp(-dot(q, q) * 5.5) * hi, wh = 0.0; for (int k = 0; k < 4; k++) { vec2 c = l.xz - vec2(k < 2 ? 0.805 : -0.805, (k == 0 || k == 2) ? 1.23 : -1.27); c.x /= 0.13; c.y /= 0.20; wh = max(wh, exp(-dot(c, c) * 0.9)); } o *= (1.0 - 0.80 * body) * (1.0 - 0.75 * wh * hi * hi); } return o; }
 uniform vec3 sunD, sunC, hazeA, hazeB; uniform float haze, time; uniform sampler2D tSnow, tTrackN, tTrackM, tRockC, tRockN, tIce, tMount; varying vec3 vW; varying vec3 vNW;
float h21(vec2 p) { p = mod(p, 1024.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return 0.5 * vn(p) + 0.27 * vn(p * 2.13 + 7.1) + 0.15 * vn(p * 4.7 + 3.3) + 0.08 * vn(p * 9.7 + 1.7); }
vec3 air(vec3 c, vec3 w) { vec3 r = w - cameraPosition; float l = length(r); vec3 v = r / max(l, 1e-3); float k = 1.0 - exp(-l * 0.000030 * haze - pow(l * 0.000135 * haze, 1.4)); float s = pow(max(dot(v, sunD), 0.0), 6.0); return mix(c, mix(hazeA, hazeB, clamp(s, 0.0, 1.0)), clamp(k, 0.0, 1.0)); }`;
// puts our own lines into a three.js material: col = colour, rough, nW = normal in the world, glow = light added at the end
export function dress(m, { vary = '', varyF = '', vert = '', frag = '', key }) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, m.userData.u || {});
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vW; varying vec3 vNW;  uniform float time; ${vary}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`)
      .replace(
        '#include <fog_vertex>',
        `vec4 w_ = vec4(transformed, 1.0); vec3 nw_ = objectNormal;\n#ifdef USE_INSTANCING\nw_ = instanceMatrix * w_; nw_ = mat3(instanceMatrix) * nw_;\n#endif\nvW = (modelMatrix * w_).xyz; vNW = normalize(mat3(modelMatrix) * nw_);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}\n${varyF || vary}`)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nfloat rough = roughnessFactor; vec3 col = diffuseColor.rgb; vec3 glow = vec3(0.0); float occ = 1.0;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>\nvec3 nW = normalize(inverseTransformDirection(normal, viewMatrix)); vec3 toC = normalize(cameraPosition - vW);\n${frag}\nnormal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); roughnessFactor = clamp(rough, 0.04, 1.0); diffuseColor.rgb = col;`,
      )
      .replace(
        '#include <opaque_fragment>',
        'float dk = darkK(-vW.z) * (1.0 - smoothstep(5.0, 22.0, vW.y + 0.006 * vW.z)); outgoingLight = air(outgoingLight * occ * mix(vec3(1.0), vec3(0.150, 0.190, 0.270), dk) + glow * (1.0 - 0.6 * dk), vW);\n#include <opaque_fragment>',
      );
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const files = import.meta.glob('./assets/*.{webp,png,glb,hdr}', {
  eager: true,
  query: '?url',
  import: 'default',
});
export const A = (name) => files['./assets/' + name];
const ld = new THREE.TextureLoader();
export const tex = async (f, srgb, rep = true) => {
  const t = await ld.loadAsync(A(f));
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};
// ================================================================ snow
const SNOW = `
  float d = vD, a = abs(d), s = -vW.z; vec2 q = vec2(vW.x, s); float road = 1.0 - smoothstep(2.62, 3.05, a + 0.35 * (fb(vec2(s * 0.8, d)) - 0.5));
  float big = fb(q * 0.05), mid = fb(q * 0.9); vec2 uvR = vec2(d / 6.4 + 0.5, s / 9.6); vec4 tm = texture2D(tTrackM, uvR), tn = texture2D(tTrackN, uvR), s1 = texture2D(tSnow, q / 2.5), s2 = texture2D(tSnow, q.yx / 9.1 + 0.37);
  float press = tm.r * road, dirt = tm.g * road, crumb = tm.b * road, icy = road * smoothstep(0.50 - 0.20 * vZ, 0.68 - 0.22 * vZ, fb(vec2(d * 0.35 + 3.0, s * 0.055))) * smoothstep(0.15, 0.7, tm.r + 0.35);
  vec3 c = mix(vec3(0.90, 0.92, 0.95), vec3(0.80, 0.85, 0.92), 0.55 * mid + 0.3 * (1.0 - s1.b)); c = mix(c, vec3(0.74, 0.78, 0.83), 0.55 * road); float rutK = 1.0 - smoothstep(0.10, 0.26, abs(a - 0.80 - 0.13 * sin(s / 17.0 + sign(d) * 2.4) * sign(d))); press = max(press, 0.85 * rutK * road); c = mix(c, vec3(0.42, 0.47, 0.54), (0.42 + 0.38) * press); c = mix(c, vec3(0.19, 0.16, 0.14), 0.70 * dirt); c = mix(c, vec3(0.90, 0.93, 0.97), 0.6 * crumb); c = mix(c, mix(vec3(0.60, 0.68, 0.75), vec3(0.20, 0.29, 0.37), 1.0), 0.80 * icy); c *= 0.94 + 0.12 * big; c *= mix(vec3(1.0), vec3(0.90, 0.985, 1.03), 1.0);
  col = c; float bankK = smoothstep(2.9, 3.4, a) * (1.0 - smoothstep(4.6, 7.0, a));
  vec3 p = vec3(0.0); p.xz += (s1.rg - 0.5) * (0.62 + 0.5 * bankK) * (1.0 - 0.55 * road); p.xz += (s2.rg - 0.5) * 0.55 * (1.0 - road); p.xz += (tn.rg - 0.5) * 2.5 * road * (1.0 - 0.96 * icy); nW = normalize(nW + p);
  float r = mix(0.80, 0.66, press); r = mix(r, 0.90, crumb * 0.8); r = mix(r, 0.09 + 0.10 * mid, icy); r = mix(r, 0.85, dirt * (1.0 - icy)); rough = r; occ = under(vW) * mix(1.0, 1.0 - 0.35 * rutK * road, 1.0); { float s_ = -vW.z, e_ = abs(vD) + 1.6 * (vn(vW.xz * 0.55) - 0.5); occ *= mix(1.0, 1.0 - 0.72 * smoothstep(4.6, 8.8, e_) * smoothstep(PINA - 30.0, PINA + 4.0, s_) * (1.0 - smoothstep(PINB - 4.0, PINB + 26.0, s_)), wa); }
  // light that goes into the snow comes out again: thin crests glow against the sun, shaded snow turns blue
  float back = pow(max(dot(-toC, sunD), 0.0), 3.0), thin = clamp(vCrest * 1.5 + 0.55 * (s1.b - 0.42) * (1.0 - 0.8 * road), 0.0, 1.0), wrap = 0.55 + 0.45 * clamp((dot(nW, sunD) + 0.55) / 1.55, 0.0, 1.0); glow += col * (sunC * vec3(1.0, 0.94, 0.74) * 0.25 * (0.30 + 1.7 * back) * thin * wrap + vec3(0.022, 0.055, 0.085) * (0.35 + 0.65 * thin) * (1.0 - 0.6 * road));
  // Грани отдельных кристаллов различимы только вблизи. На дальнем
  // участке не вычисляем случайные блики меньше пикселя.
  float dist = length(cameraPosition-vW);
  if (dist < 26.) {
    vec2 g = q * 42.;
    vec2 gi = mod(floor(g), 311.);
    float rn = h21(gi);
    vec3 fl = normalize(vec3(h21(gi+3.1)-.5, .75, h21(gi+7.7)-.5));
    float shine = pow(max(dot(fl,normalize(sunD+toC)),0.),220.);
    glow += sunC*.8*step(.86,rn)*shine*(1.-smoothstep(9.,26.,dist))*(1.-length(fract(g)-.5)*1.6);
  }`;

export function terrain() {
  const lods = [];
  const D = [],
    E = [];
  for (let x = 0; x < 2.4; x += 0.075) D.push(x);
  for (let x = 2.4; x < 6; x += 0.15) D.push(x);
  for (let x = 6; x <= 14.4; x += 0.4) D.push(x);
  for (let x = 13.8; x < 44; x += 1.3) E.push(x);
  for (let x = 44; x <= 330; x += 9) E.push(x);
  const root = new THREE.Group();
  const m = dress(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), {
    key: 'snow',
    vary: 'varying float vD, vCrest, vZ;',
    vert: 'vD = dd; vCrest = crest; vZ = iz;',
    frag: SNOW,
  });
  const f = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    f(sh);
    sh.vertexShader = sh.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute float dd, crest, iz;',
    );
  };
  const band = (d, ds, low) => {
    const per = Math.round(72 / ds),
      R = Math.floor((LEN + 30) / per / ds) * per + 1,
      C = d.length,
      H = new Float32Array(R * C);
    for (let i = 0, k = 0; i < R; i++) {
      const s = i * ds - 30;
      for (let j = 0; j < C; j++, k++) {
        H[k] = ground(d[j], s) - low;
      }
    }
    const I = [];
    for (let i = 0; i < per; i++)
      for (let j = 0; j < C - 1; j++) {
        const a = i * C + j;
        if (d[j + 1] - d[j] > 1.5 && d[j] < 0 && d[j + 1] > 0) continue;
        I.push(a, a + 1, a + C, a + 1, a + C + 1, a + C);
      }
    const net = (q) => {
      const J = [],
        cs = [];
      for (let j = 0; j < C - 1; j += q) cs.push(j);
      cs.push(C - 1);
      if (low)
        for (let j = 0; j < C - 1; j++)
          if (d[j] < 0 && d[j + 1] > 0) {
            cs.push(j, j + 1);
            break;
          }
      const c = [...new Set(cs)].sort((a, b) => a - b);
      for (let i = 0; i < per; i += q)
        for (let k = 0; k < c.length - 1; k++) {
          const j = c[k],
            j1 = c[k + 1],
            n = Math.min(per, i + q);
          if (d[j1] - d[j] > 1.5 && d[j] < 0 && d[j1] > 0) continue;
          const a = i * C + j,
            b = i * C + j1,
            e = n * C + j,
            f = n * C + j1;
          J.push(a, b, e, b, f, e);
        }
      J.push(...skirt);
      return new THREE.BufferAttribute(new Uint32Array(J), 1);
    };
    const M = (per + 1) * C,
      skirt = [];
    for (const [r, b] of [
      [0, M],
      [per * C, M + C],
    ])
      for (let j = 0; j < C - 1; j++) {
        if (d[j + 1] - d[j] > 1.5 && d[j] < 0 && d[j + 1] > 0) continue;
        const p = r + j,
          q = b + j;
        skirt.push(p, q, p + 1, p + 1, q, q + 1, p, p + 1, q, p + 1, q + 1, q);
      }
    I.push(...skirt);
    const ix = new THREE.BufferAttribute(new Uint32Array(I), 1),
      nets = [ix, net(2), net(4)],
      nrm = (A, i, j) => {
        const i0 = Math.max(0, i - 1),
          i1 = Math.min(R - 1, i + 1),
          j0 = Math.max(0, j - 1),
          j1 = Math.min(C - 1, j + 1),
          dx = d[j1] - d[j0],
          gx = (A[i * C + j1] - A[i * C + j0]) / dx,
          sl = (roadX(i1 * ds - 30) - roadX(i0 * ds - 30)) / ((i1 - i0) * ds),
          gs = (A[i1 * C + j] - A[i0 * C + j]) / ((i1 - i0) * ds) - gx * sl,
          l = Math.hypot(gx, 1, gs);
        return [-gx / l, 1 / l, gs / l];
      };
    for (let c = 0; c + per < R; c += per) {
      const N = (per + 1) * C + 2 * C,
        P = new Float32Array(N * 3),
        n1 = new Int8Array(N * 4),
        X = new Float32Array(N * 3);
      for (let i = 0, k = 0; i <= per; i++)
        for (let j = 0; j < C; j++, k++) {
          const g = (c + i) * C + j,
            s = (c + i) * ds - 30,
            y = H[g];
          P[k * 3] = d[j] + roadX(s);
          P[k * 3 + 1] = y;
          P[k * 3 + 2] = -s;
          const a = nrm(H, c + i, j);
          for (let q = 0; q < 3; q++) {
            n1[k * 4 + q] = a[q] * 127;
          }
          const u = Math.max(0, c + i - 3) * C + j,
            v = Math.min(R - 1, c + i + 3) * C + j,
            w = Math.min(2, j, C - 1 - j);
          X[k * 3] = d[j];
          const u2 = Math.max(0, c + i - 7) * C + j,
            v2 = Math.min(R - 1, c + i + 7) * C + j,
            w2 = Math.min(5, j, C - 1 - j);
          X[k * 3 + 1] =
            clamp(
              Math.max(
                (y - 0.25 * (H[u] + H[v] + H[g - w] + H[g + w])) * (low ? 1.5 : 9),
                low ? 0 : (y - 0.25 * (H[u2] + H[v2] + H[g - w2] + H[g + w2])) * 3.4,
              ),
              0,
              1,
            ) * (low ? 0.4 * sm(Math.abs(d[j]), 14, 30) : 1 - sm(Math.abs(d[j]), 8, 14));
          X[k * 3 + 2] = zone(s, Z.ice, 12);
        }
      for (const [r, b] of [
        [0, M],
        [per * C, M + C],
      ])
        for (let j = 0; j < C; j++) {
          const p = r + j,
            q = b + j;
          for (let e = 0; e < 3; e++) P[q * 3 + e] = P[p * 3 + e];
          P[q * 3 + 1] -= 0.45;
          for (let e = 0; e < 4; e++) {
            n1[q * 4 + e] = n1[p * 4 + e];
            if (e < 3) X[q * 3 + e] = X[p * 3 + e];
          }
        }
      const g = new THREE.BufferGeometry(),
        ib = new THREE.InterleavedBuffer(X, 3);
      g.setIndex(ix);
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(n1, 4, true));
      ['dd', 'crest', 'iz'].forEach((k, q) =>
        g.setAttribute(k, new THREE.InterleavedBufferAttribute(ib, 1, q)),
      );
      g.computeBoundingSphere();
      g.boundingSphere.radius += 3;
      const o = new THREE.Mesh(g, m);
      o.receiveShadow = true;
      root.add(o);
      {
        const G = nets.map((x, q) => {
          if (!q) return g;
          const h = new THREE.BufferGeometry();
          for (const k in g.attributes) h.setAttribute(k, g.attributes[k]);
          h.setIndex(x);
          h.boundingSphere = g.boundingSphere;
          return h;
        });
        lods.push([-((c + per / 2) * ds - 30), o, G]);
      }
    }
  };
  band(
    [
      ...D.slice(1)
        .reverse()
        .map((x) => -x),
      ...D,
    ],
    0.36,
    0,
  );
  band(
    [...E]
      .reverse()
      .map((x) => -x)
      .concat(E),
    1.44,
    0.03,
  );
  root.lod = (z) => {
    for (const [mid, o, G] of lods) {
      const q = Math.abs(mid - z),
        k = q < 64 ? 0 : q < 170 ? 1 : 2;
      if (o.geometry !== G[k]) o.geometry = G[k];
    }
  };
  return root;
}
// ================================================================ the frozen lake
export function lake() {
  const a = LAKE.a - 26,
    b = LAKE.b + 26,
    nx = 80,
    ny = 70,
    P = [],
    A = [],
    I = [];
  for (let i = 0; i <= ny; i++)
    for (let j = 0; j <= nx; j++) {
      const s = a + ((b - a) * i) / ny,
        d = -215 + (365 * j) / nx;
      P.push(d + roadX(s), LAKE.y, -s);
      A.push(d);
      if (i < ny && j < nx) {
        const k = i * (nx + 1) + j;
        I.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('dd', new THREE.Float32BufferAttribute(A, 1));
  g.setIndex(I);
  g.computeVertexNormals();
  const m = dress(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }), {
    key: 'lake',
    vary: 'varying float vD;',
    vert: 'vD = dd;',
    frag: `float s = -vW.z, a = abs(vD); vec2 q = vec2(vW.x, s); vec4 t1 = texture2D(tIce, q / 7.0), t2 = texture2D(tIce, q.yx / 23.0 + 0.3); float road = 1.0 - smoothstep(2.3, 3.6, a + 0.9 * (fb(q * 0.6) - 0.5)), scuff = road * fb(vec2(vD * 5.0, s * 0.35)); float drift = smoothstep(0.47, 0.62, fb(q * vec2(0.045, 0.10)) * 0.82 + 0.22 * t1.g + 0.10 * fb(q * 1.3)) * (1.0 - 0.96 * road), dust = 0.30 * t1.g * (1.0 - road); float crack = clamp(max(t1.r * 1.5, 1.2 * t2.r) + 0.5 * texture2D(tIce, q / 2.6 + 0.6).r, 0.0, 1.0), frost = smoothstep(0.42, 0.70, fb(q * 0.55) * 0.7 + 0.3 * t1.g);
    vec3 ic = mix(vec3(0.022, 0.060, 0.082), vec3(0.055, 0.125, 0.155), fb(q * 0.21)); ic = mix(ic, vec3(0.42, 0.56, 0.63), crack * 0.62); ic = mix(ic, vec3(0.55, 0.64, 0.72), clamp(0.30 * scuff + 0.35 * dust + 0.24 * frost, 0.0, 1.0)); vec3 cc = mix(ic, vec3(0.80, 0.88, 0.95), drift); col = mix(vec3(0.60, 0.79, 0.93), cc, 1.0); float e = 0.03; vec2 gr = vec2(texture2D(tIce, (q + vec2(e, 0.0)) / 7.0).b, texture2D(tIce, (q + vec2(0.0, e)) / 7.0).b) - t1.b; vec2 sg = texture2D(tSnow, q / 2.5).rg - 0.5; vec3 nn = normalize(vec3(-gr.x * 0.10, 1.0, gr.y * 0.10) + vec3(sg.x, 0.0, sg.y) * 0.7 * drift); nW = mix(vec3(0.0, 1.0, 0.0), nn, 1.0); nW = normalize(nW); float r = mix(0.07 + 0.22 * scuff + 0.25 * crack + 0.25 * dust + 0.26 * frost, 0.85, drift); rough = mix(0.55, r, 1.0);
    vec4 rp = RM * vec4(vW, 1.0); vec2 ru = rp.xy / rp.w + nW.xz * vec2(0.16, 0.10); vec3 rf = vec3(0.0); float rb = 0.0015 + 0.030 * r * r; for (int i = 0; i < 6; i++) { float f = (float(i) + h21(gl_FragCoord.xy + float(i))) / 6.0 - 0.5; rf += min(texture2D(tRefl, ru + vec2(f * 0.25 * rb, f * 2.0 * rb)).rgb, vec3(20.0)); } rf /= 6.0; float F = 0.05 + 0.95 * pow(1.0 - max(toC.y, 0.0), 5.0); F = min(F * 1.15 + 0.10, 0.96) * (1.0 - drift) * (1.0 - 0.60 * crack) * (1.0 - 0.35 * scuff) * (1.0 - 0.38 * frost) * (1.0 - 0.5 * dust); glow += rf * F; col *= 1.0 - 0.6 * F; rough = mix(rough, max(rough, 0.75), 1.0); occ = under(vW); glow += drift * vec3(0.012, 0.035, 0.055);`,
  });
  const f = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    f(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float dd;');
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform sampler2D tRefl; uniform mat4 RM;',
    );
  };
  const o = new THREE.Mesh(g, m);
  o.receiveShadow = true;
  o.frustumCulled = false;
  return o;
}

// ================================================================ spruces: a trunk and many drooping branches, the same branch pictures bent in 3D
function spruce(seed, H, slim, seg = 3) {
  const R = rnd(seed * 7919 + 13),
    P = [],
    N = [],
    UV = [],
    I = [],
    tri = (a, b, c) => I.push(a, b, c);
  const nb = Math.round((92 + H * 7.5) * 0.62);
  for (let i = 0; i < nb; i++) {
    const f = 0.07 + 0.93 * (i / nb) ** 0.92,
      y = f * H * 0.985,
      L = (slim * H * (1 - f) ** 0.92 + 0.1 + 0.22 * (1 - f)) * (0.62 + 0.62 * R()),
      az = i * 2.39996 + 0.5 * R(),
      up = lerp(-0.1, 0.75, f ** 2.2) + 0.12 * (R() - 0.5),
      dr = lerp(0.62, 0.22, f) * (0.8 + 0.4 * R()),
      W = (L * 0.8 + 0.05) * 1.28,
      k = Math.floor(R() * 4),
      ca = Math.cos(az),
      sa = Math.sin(az),
      twin = 2;
    for (let t = 0; t < twin; t++) {
      const base = P.length / 3,
        roll = t ? 1.15 * (R() < 0.5 ? 1 : -1) : 0.15 * (R() - 0.5),
        LL = t ? L * 0.86 : L;
      for (let a = 0; a <= seg; a++) {
        const u = a / seg,
          r = u * LL,
          h = y + r * up * (1 - 0.35 * u) - dr * LL * u * u * 0.62;
        for (let b = -1; b <= 1; b++) {
          const w = b * W * 0.5,
            fold = -Math.abs(b) * W * 0.16,
            wx = w * Math.cos(roll),
            wy = w * Math.sin(roll) + fold;
          P.push(ca * r - sa * wx, h + wy, sa * r + ca * wx);
          const nx = ca * 0.45 - sa * b * 0.35,
            nz = sa * 0.45 + ca * b * 0.35,
            l = Math.hypot(nx, 0.8, nz);
          N.push(nx / l, 0.8 / l, nz / l);
          UV.push((k + 0.5 + b * 0.49) / 4, u * 0.985 + 0.008);
        }
      }
      for (let a = 0; a < seg; a++)
        for (let b = 0; b < 2; b++) {
          const q = base + a * 3 + b;
          tri(q, q + 1, q + 3);
          tri(q + 1, q + 4, q + 3);
        }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  return g;
}
// Компактные списки для инстансов. В GPU отправляем только изменившийся
// участок буфера, а положение каждого объекта в мире остаётся постоянным.
export function batch(mesh) {
  const keys = new Int32Array(mesh.count).fill(-1);
  let count = 0,
    first = Infinity,
    last = -1;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return {
    add(index, matrix) {
      if (keys[count] !== index) {
        keys[count] = index;
        mesh.setMatrixAt(count, matrix);
        first = Math.min(first, count);
        last = count;
      }
      count++;
    },
    finish() {
      mesh.visible = count > 0;
      mesh.count = count;
      if (last >= 0) {
        const buffer = mesh.instanceMatrix;
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(first * 16, (last - first + 1) * 16);
        buffer.needsUpdate = true;
        first = Infinity;
        last = -1;
      }
      count = 0;
    },
  };
}

// Отражение в озере видит часть деревьев выше верхней границы кадра.
export function visibility() {
  const frustum = new THREE.Frustum(),
    reflected = new THREE.Frustum();
  const vp = new THREE.Matrix4();
  const flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * LAKE.y, 0);
  let mirror;
  return {
    update(camera, ice) {
      mirror = ice;
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(vp);
      if (mirror) reflected.setFromProjectionMatrix(vp.multiply(flip));
    },
    includes(sphere) {
      return frustum.intersectsSphere(sphere) || (mirror && reflected.intersectsSphere(sphere));
    },
  };
}

export async function forest(scene, SUN) {
  const bc = await tex('branch_c.webp', true, false),
    bn = await tex('branch_n.webp', false, false),
    needles = dress(
      new THREE.MeshStandardMaterial({
        map: bc,
        normalMap: bn,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.85,
        envMapIntensity: 0.8,
      }),
      {
        key: 'needle',
        vary: 'varying float vH;',
        vert: 'vH = transformed.y;',
        frag: 'float sn = smoothstep(0.35, 0.75, min(col.r, col.b)); float inn = vMapUv.y; col *= mix(0.30, 1.0, smoothstep(0.0, 0.75, inn)); col = mix(col, col * vec3(0.26, 0.62, 0.44), 1.0 - sn); rough = mix(0.6, 0.85, sn); col *= mix(0.85, 1.0, sn); float back = pow(max(dot(-toC, sunD), 0.0), 4.0); glow += sunC * back * (sn * vec3(0.042, 0.050, 0.062) + (1.0 - sn) * vec3(0.003, 0.010, 0.004)); occ *= mix(1.0, mix(0.13, 1.0, smoothstep(0.4, 9.0, vH)) * mix(0.42, 1.0, smoothstep(0.10, 0.95, inn)), wa);',
      },
    ),
    bark = dress(new THREE.MeshStandardMaterial({ color: '#4a3a2e', roughness: 0.95 }), {
      key: 'bark',
      vary: 'varying float vH;',
      vert: 'vH = transformed.y;',
      frag: 'float w = fb(vec2(atan(vNW.z, vNW.x) * 5.0, vW.y * 1.6)); col *= 0.55 + 0.9 * w; col = mix(col, vec3(0.86, 0.89, 0.94), smoothstep(0.35, 0.75, vNW.x * 0.7 + 0.3 * w + 0.1)); occ *= mix(1.0, mix(0.12, 0.62, smoothstep(0.5, 11.0, vH)), wa);',
    });
  // Та же карта хвои, что на автодромах. Учитываем размер ветки в кадре
  // до отсечения прозрачности, сохраняя плотность кроны на разных дистанциях.
  bc.anisotropy = bn.anisotropy = 4;
  needles.normalScale.setScalar(0.76);
  const decorate = needles.onBeforeCompile;
  needles.onBeforeCompile = (sh) => {
    decorate(sh);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `
      diffuseColor *= texture2D(map,vMapUv,.62);
      vec2 pixel = fwidth(vMapUv) * vec2(textureSize(map,0));
      diffuseColor.a *= 1. + clamp(log2(max(pixel.x,pixel.y)),0.,6.)*.31;
      `,
    );
  };
  const SHD = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    KIND = [
      [11, 0.25],
      [15.5, 0.185],
      [7.5, 0.29],
      [13, 0.225],
      [17, 0.165],
      [9, 0.215],
    ].map(([H, sl], i) => ({
      H,
      slim: sl,
      g: spruce(i + 1, H, sl),
      mid: spruce(i + 1, H, sl, 2),
      far: spruce(i + 1, H, sl, 1),
    })),
    R = rnd(4242);
  const CH = 90,
    NC = Math.ceil((LEN + 40) / CH),
    cell = Array.from({ length: NC }, () => ({ near: KIND.map(() => []), far: [] }));
  let nn = 0,
    nf = 0;
  for (let i = 0; i < 206000; i++) {
    const s = R() * (LEN - 40) - 26,
      side = R() < 0.5 ? -1 : 1,
      thick = Math.max(zone(s, Z.pines), zone(s, Z.dark, 20), zone(s, Z.avenue) * (side > 0 ? 0 : 0.6)),
      bare = Math.max(
        zone(s, Z.view, 20),
        zone(s, Z.open, 20) * 0.6,
        zone(s, Z.banks, 16) * (side > 0 ? 1 : 0.5),
        side > 0 ? zone(s, Z.avenue, 10) : 0,
        zone(s, [Z.last[0], 9e9], 24) * 0.72,
      ),
      a0 = 5.7 - thick,
      a = a0 + R() ** 1.7 * 250,
      p0 = R(),
      kd = R(),
      k = Math.floor(kd * 6),
      sc = 0.62 + 0.72 * R(),
      rot = R(),
      tall = R();
    let dens =
      sm(fbm((side * a + roadX(s)) * 0.022 + 9, s * 0.022, 3), 0.4, 0.56) * sm(a, 5.2, 12) +
      sm(a, 40, 90) * 0.6;
    dens =
      lerp(dens, 1, thick * (1 - sm(a, 40, 70))) *
      (1 -
        bare *
          (1 -
            (side > 0
              ? sm(a, 45 + 60 * zone(s, Z.avenue, 10), 110 + 60 * zone(s, Z.avenue, 10))
              : sm(a, 45, 110))));
    if (p0 > dens * (a < 60 ? 0.22 + 0.16 * thick : 0.75)) continue;
    if (a < 3.9 + KIND[k].H * KIND[k].slim * sc * 0.92) continue;
    if (s > LAKE.a - 40 && s < LAKE.b + 40 && inLake(side * a, s) > -7) continue;
    const p = at(side * a, s),
      c = cell[clamp(Math.floor((s + 30) / CH), 0, NC - 1)];
    if (a < 62) {
      c.near[k].push([p, sc, rot * 6.28, tall]);
      nn++;
    } else {
      c.far.push([p, sc * (0.9 + 0.3 * rot), k, tall]);
      nf++;
    }
  }
  for (let s = Z.avenue[0] - 8, i = 0; s < Z.avenue[1] + 40; s += 8 + 7 * R(), i++) {
    const k = [1, 4, 3][i % 3],
      sc = 0.62 + 0.3 * R(),
      a = 5.2 + KIND[k].H * KIND[k].slim * sc * 0.6 + 2.4 * R();
    if (inLake(a, s) > -3) continue;
    cell[clamp(Math.floor((s + 30) / CH), 0, NC - 1)].near[k].push([at(a, s), sc, R() * 6.28, R()]);
    nn++;
  }
  const real = new THREE.Group(),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    Y = V(0, 1, 0),
    S = V(1, 1, 1),
    GT = KIND.map((k) => ({
      bark: new THREE.CylinderGeometry(0.003 * k.H, 0.016 * k.H, k.H * 0.97, 9, 1).translate(
        0,
        k.H * 0.485 - 0.2,
        0,
      ),
      cone: mergeGeometries(
        [0, 1, 2].map((q) =>
          new THREE.ConeGeometry(k.H * (0.23 - 0.05 * q), k.H * 0.42, 9).translate(
            0,
            k.H * (0.34 + 0.23 * q),
            0,
          ),
        ),
      ),
    }));
  cell.forEach((c, ci) => {
    c.crowns = [];
    c.R = new THREE.Group();
    c.B = new THREE.Group();
    c.mid = -(ci * CH - 30 + CH / 2);
    real.add(c.R, c.B);
    KIND.forEach((k, ki) => {
      const L = c.near[ki],
        n = L.length;
      if (!n) return;
      const b = new THREE.InstancedMesh(GT[ki].bark, bark, n);
      if (!k.g.boundingSphere) k.g.computeBoundingSphere();
      const crowns = [];
      // Те же ветки, текстуры и край кроны. Вдали меньше сегментов на ветку.
      const levels = [k.g, k.mid, k.far].map((geometry) => {
        const a = new THREE.InstancedMesh(geometry, needles, n);
        a.receiveShadow = true;
        c.R.add(a);
        return batch(a);
      });
      c.crowns.push({ crowns, levels });
      L.forEach(([p, s, r, z], i) => {
        Q.setFromAxisAngle(Y, r);
        S.set(s, s * (0.92 + 0.2 * z), s);
        M.compose(p, Q, S);
        b.setMatrixAt(i, M);
        crowns.push({ matrix: M.clone(), bounds: k.g.boundingSphere.clone().applyMatrix4(M) });
      });
      b.castShadow = b.receiveShadow = true;
      b.computeBoundingSphere();
      // Упрощённая тень кроны не зависит от того, попала ли хвоя в кадр.
      const shadow = new THREE.InstancedMesh(GT[ki].cone, SHD, n);
      shadow.instanceMatrix = b.instanceMatrix;
      shadow.castShadow = true;
      shadow.computeBoundingSphere();
      c.R.add(b, shadow);
    });
  });
  scene.add(real);
  return {
    real,
    KIND,
    cell,
    needles,
    count: [nn, nf],
    near(eye, r, view) {
      const z = eye.z;
      for (const c of cell) {
        const f = Math.abs(c.mid - z) < r;
        if (c.B2) c.B2.visible = !f;
        c.R.visible = f && c.mid < z + 90;
        c.B.visible = c.mid < z + 90;
        if (!c.R.visible) continue;
        for (const { crowns, levels } of c.crowns) {
          for (let i = 0; i < crowns.length; i++) {
            const tree = crowns[i];
            if (!view.includes(tree.bounds)) continue;
            const distance = eye.distanceToSquared(tree.bounds.center);
            levels[distance < 34 ** 2 ? 0 : distance < 68 ** 2 ? 1 : 2].add(i, tree.matrix);
          }
          for (const level of levels) level.finish();
        }
      }
    },
  };
}
// far trees are flat pictures of the near ones, taken once at the start
export function farForest(f, renderer, scene, sunSide) {
  const W = 256,
    H = 512,
    rt = new THREE.WebGLRenderTarget(W * 6, H, {
      samples: 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    }),
    sc = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-4.5, 4.5, 18, 0, 0.1, 60);
  cam.position.set(0, 0, 30);
  const mat = new THREE.MeshBasicMaterial({ map: f.needles.map, alphaTest: 0.35, side: THREE.DoubleSide }),
    old = renderer.getRenderTarget(),
    ca = new THREE.Color();
  renderer.getClearColor(ca);
  const al = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x1c261d, 0);
  renderer.clear();
  f.KIND.forEach((k, i) => {
    const m = new THREE.Mesh(k.g, mat);
    sc.clear();
    sc.add(m);
    rt.viewport.set(i * W, 0, W, H);
    rt.scissor.set(i * W, 0, W, H);
    rt.scissorTest = true;
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
  });
  rt.scissorTest = false;
  rt.viewport.set(0, 0, W * 6, H);
  renderer.setRenderTarget(old);
  renderer.setClearColor(ca, al);
  const g = new THREE.PlaneGeometry(9, 18).translate(0, 9, 0),
    m = dress(
      new THREE.MeshStandardMaterial({
        map: rt.texture,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.9,
      }),
      {
        key: 'farwood',
        vary: 'varying float vK;',
        frag: 'float sn = smoothstep(0.35, 0.75, min(col.r, col.b)); vec2 uu = vMapUv; float sx = (fract(uu.x * 6.0) - 0.5) * 2.0; nW = normalize(vec3(sx * 0.8, 0.55, 0.45)); col *= mix(vec3(0.26, 0.54, 0.42), vec3(0.85), sn); float back = pow(max(dot(-toC, sunD), 0.0), 4.0); glow += sunC * back * sn * vec3(0.020, 0.024, 0.030); occ *= mix(1.0, mix(0.15, 1.0, smoothstep(0.02, 0.52, uu.y)), wa);',
      },
    ),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    S = V(1, 1, 1),
    Y = V(0, 1, 0);
  const q = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    q(sh);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      'diffuseColor *= texture2D(map,vMapUv,.6);',
    );
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kind;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + kind) / 6.0;');
  };
  const cards = (L, into) => {
    if (!L.length) return null;
    const gg = g.clone(),
      kind = new Float32Array(L.length),
      o = new THREE.InstancedMesh(gg, m, L.length);
    L.forEach(([p, s, k, r], i) => {
      Q.setFromAxisAngle(Y, (r - 0.5) * 0.7);
      S.set(r > 0.5 ? s : -s, s, s);
      M.compose(V(p.x, p.y - 0.3, p.z), Q, S);
      o.setMatrixAt(i, M);
      kind[i] = k;
    });
    gg.setAttribute('kind', new THREE.InstancedBufferAttribute(kind, 1));
    o.computeBoundingSphere();
    into.add(o);
    return o;
  };
  for (const c of f.cell) {
    cards(c.far, c.B);
    c.B2 = cards(
      c.near.flatMap((L, k) => L.map(([p, s, r, z]) => [p, s, k, z])),
      c.B,
    );
  }
}
// ================================================================ boulders with snow on their backs
export function rocks(scene) {
  const real = new THREE.Group(),
    m = dress(new THREE.MeshStandardMaterial({ color: '#8d8c90', roughness: 0.8 }), {
      key: 'rock',
      frag: `vec3 b = pow(abs(vNW), vec3(4.0)); b /= b.x + b.y + b.z; vec3 q = vW / 5.0 * 1.6; vec3 cc = texture2D(tRockC, q.zy).rgb * b.x + texture2D(tRockC, q.xz).rgb * b.y + texture2D(tRockC, q.xy).rgb * b.z; vec3 nx = texture2D(tRockN, q.zy).rgb, ny = texture2D(tRockN, q.xz).rgb, nz = texture2D(tRockN, q.xy).rgb; float hh = nx.b * b.x + ny.b * b.y + nz.b * b.z; vec3 pn = vec3(0.0, -(nx.g - 0.5), nx.r - 0.5) * b.x + vec3(ny.r - 0.5, 0.0, -(ny.g - 0.5)) * b.y + vec3(nz.r - 0.5, -(nz.g - 0.5), 0.0) * b.z; float sn = smoothstep(0.50, 0.68, vNW.y + 0.55 * (hh - 0.42) + 0.30 * (fb(vW.xz * 1.6) - 0.5)); col = mix(vec3(0.44, 0.44, 0.47), mix(cc * 0.95, vec3(0.88, 0.91, 0.95), sn), 1.0); nW = normalize(nW + pn * 2.0 * (1.0 - sn)); rough = mix(0.62, mix(0.55 + 0.35 * hh, 0.85, sn), 1.0); glow += sn * vec3(0.03, 0.06, 0.11);`,
    }),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    S = V(1, 1, 1),
    R = rnd(777),
    mk = (D) =>
      [0, 1, 2, 3].map((k) => {
        const g = new THREE.IcosahedronGeometry(1, D),
          p = g.attributes.position,
          v = V(0, 0, 0);
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          let r = 1;
          for (let c = 0; c < 9; c++) {
            const a = hash(k * 31 + c) * 6.28,
              z = hash(k * 57 + c * 3) * 2 - 1,
              q = Math.sqrt(1 - z * z),
              e = v.x * q * Math.cos(a) + v.y * z + v.z * q * Math.sin(a);
            r = Math.min(r, (0.72 + 0.25 * hash(k * 91 + c * 7)) / Math.max(e, 0.35));
          }
          r *= 0.94 + 0.16 * fbm(v.x * 2 + k * 9 + v.z, v.y * 2 + v.z * 1.3, 4);
          v.multiplyScalar(r);
          p.setXYZ(i, v.x, v.y * 0.82, v.z);
        }
        g.computeVertexNormals();
        return g;
      }),
    // Сохраняем исходную сетку у камеры. Для мелких силуэтов вдали
    // выбираем детализацию по отношению размера валуна к расстоянию.
    levels = [24, 9, 4, 2, 1].map(mk),
    groups = [];
  const L = [[], [], [], []];
  for (let i = 0; i < 1150; i++) {
    const many = i > 1000,
      s = many ? Z.rocks[0] + R() * (Z.rocks[1] - Z.rocks[0]) : R() * (LEN - 60) - 20,
      side = R() < 0.5 ? -1 : 1,
      a = many ? 5.2 + R() ** 1.5 * 16 : 4.9 + R() ** 2 * 40,
      z = (0.35 + 1.7 * R() ** 3 * sm(a, 5, 9) + 0.25) * (many ? 1.5 : 1);
    if (s > LAKE.a - 40 && s < LAKE.b + 40 && inLake(side * a, s) > -3) {
      R();
      continue;
    }
    L[i % 4].push([at(side * a, s), z, R()]);
  }
  const put = ([p, z, r]) => {
    E.set(r * 0.5, r * 6.28, r * 0.4);
    Q.setFromEuler(E);
    S.set(z * (1 + 0.5 * r), z, z);
    M.compose(V(p.x, p.y + z * 0.12, p.z), Q, S);
    return M;
  };
  L.forEach((list, k) => {
    const batches = levels.map((level, i) => {
      const o = new THREE.InstancedMesh(level[k], m, list.length);
      o.castShadow = i < 4;
      o.receiveShadow = true;
      real.add(o);
      return batch(o);
    });
    const rocks = list.map((item) => {
      const matrix = put(item).clone();
      const bounds = new THREE.Sphere(V(0, 0, 0), 1.2).applyMatrix4(matrix);
      return { matrix, bounds, size: item[1] };
    });
    groups.push({ rocks, batches });
  });
  scene.add(real);
  return {
    real,
    near(eye, view) {
      for (const { rocks, batches } of groups) {
        for (let i = 0; i < rocks.length; i++) {
          const { matrix, bounds, size } = rocks[i];
          const distance = eye.distanceToSquared(bounds.center);
          let level;
          if (!view.includes(bounds)) {
            // До края карты теней оставляем дешёвую геометрию даже за камерой.
            if (distance > 175 ** 2) continue;
            level = 3;
          } else {
            const ratio = distance / (size * size);
            level =
              ratio < 11 ** 2 ? 0 : ratio < 38 ** 2 ? 1 : ratio < 100 ** 2 ? 2 : ratio < 265 ** 2 ? 3 : 4;
          }
          batches[level].add(i, matrix);
        }
        for (const b of batches) b.finish();
      }
    },
  };
}
// ================================================================ mountains: 12 km of worn-down peaks around the valley
export async function mountains(scene) {
  const im = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = A('mount_h8.png');
    }),
    c = document.createElement('canvas'),
    N = (c.width = c.height = im.width),
    x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const px = x.getImageData(0, 0, N, N).data,
    // Дальняя горная гряда. Сохраняем исходную карту нормалей, высоты
    // читаем с шагом в два текселя и доходим точно до края текстуры.
    segments = Math.ceil((N - 1) / 2),
    g = new THREE.PlaneGeometry(12000, 12000, segments, segments).rotateX(-Math.PI / 2),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = Math.min(N - 1, 2 * (i % (segments + 1)));
    const y = Math.min(N - 1, 2 * Math.floor(i / (segments + 1)));
    const q = 4 * (y * N + x);
    p.setY(i, ((px[q] * 256 + px[q + 1]) / 65535) * 4000 * 0.42 - 40);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = dress(new THREE.MeshStandardMaterial({ color: '#dfe6ee', roughness: 0.9 }), {
    key: 'mount',
    vary: 'varying vec2 vM;',
    vert: `
    vM = uv;
    // Опускаем край гор под долину, чтобы на уровне льда не было видно небо под склоном.
    vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
    float bank = max(abs(wp.x) - 225.0, max(wp.z - 60.0, -wp.z - 2780.0));
    transformed.y = mix(-45.0, transformed.y, smoothstep(0.0, 330.0, bank));`,
    frag: `vec4 t = texture2D(tMount, vM); vec2 nt = (t.rg - 0.5) * 2.0; float ny = sqrt(max(1.0 - dot(nt, nt), 0.01)); vec3 nn = normalize(vec3(nt.x * 0.55, ny, nt.y * 0.55)); float hi = smoothstep(80.0, 500.0, vW.y), sl = length(nt) / ny * 0.47, sn = 1.0 - smoothstep(0.78, 1.10, sl + 0.40 * (fb(vW.xz * 0.012) - 0.5) + 0.10 * (1.0 - t.b) - 0.10 * hi); float wood = (1.0 - smoothstep(60.0, 220.0, vW.y + 160.0 * (fb(vW.xz * 0.004) - 0.5))) * (1.0 - smoothstep(0.75, 0.95, 1.0 - vNW.y + 0.3)); vec3 rock = mix(vec3(0.070, 0.082, 0.105), vec3(0.135, 0.150, 0.180), fb(vW.xz * 0.02 + vW.y * 0.03)); vec3 cc = mix(rock, vec3(0.86, 0.90, 0.95), sn); cc *= mix(vec3(1.0), vec3(0.86, 0.97, 1.12), 1.0); cc = mix(cc, mix(vec3(0.045, 0.06, 0.055), vec3(0.36, 0.41, 0.46), 0.65 * fb(vW.xz * 0.05)), wood * 0.85); col = mix(vec3(0.80, 0.86, 0.93), cc, 1.0); nn.xz = mat2(0.9394, -0.3429, 0.3429, 0.9394) * nn.xz; nW = normalize(mix(vNW, normalize(mix(vNW, nn, 0.45)), 1.0)); rough = 0.9;`,
  });
  const o = new THREE.Mesh(g, m);
  o.position.set(120, 0, -300);
  o.rotation.y = -0.35;
  if (matchMedia('(pointer:coarse)').matches) {
    // Раскладываем исходные треугольники по плиткам. У полосы один буфер
    // индексов, диапазон первого и последнего видимого блока меняется без загрузки.
    const group = new THREE.Group();
    group.position.copy(o.position);
    group.rotation.copy(o.rotation);
    const rows = [];
    const size = 32;
    for (let y = 0; y < segments; y += size) {
      const blocks = [];
      const end = Math.min(segments, y + size);
      const indices = new Uint32Array(6 * segments * (end - y));
      let offset = 0;
      for (let x = 0; x < segments; x += size) {
        const right = Math.min(segments, x + size);
        const first = offset;
        let low = -45,
          high = -45;
        for (let j = y; j <= end; j++) {
          for (let i = x; i <= right; i++) {
            const h = p.getY(j * (segments + 1) + i);
            high = Math.max(high, h);
            low = Math.min(low, h);
          }
          if (j === end) break;
          const start = 6 * (j * segments + x);
          const n = 6 * (right - x);
          indices.set(g.index.array.subarray(start, start + n), offset);
          offset += n;
        }
        // Вершинный шейдер опускает край до -45 м.
        const cell = 12000 / segments;
        const bounds = new THREE.Box3(
          V(x * cell - 6000, low, y * cell - 6000),
          V(right * cell - 6000, high, end * cell - 6000),
        ).getBoundingSphere(new THREE.Sphere());
        blocks.push({ bounds, first, last: offset });
      }
      const band = new THREE.BufferGeometry();
      for (const k in g.attributes) band.setAttribute(k, g.attributes[k]);
      band.setIndex(new THREE.BufferAttribute(indices, 1));
      band.boundingSphere = g.boundingSphere;
      const mesh = new THREE.Mesh(band, m);
      mesh.frustumCulled = false;
      group.add(mesh);
      rows.push({ blocks, mesh });
    }
    const sphere = new THREE.Sphere();
    group.focus = (view) => {
      group.updateMatrix();
      for (const { blocks, mesh } of rows) {
        let start = Infinity,
          stop = 0;
        for (const tile of blocks) {
          sphere.copy(tile.bounds).applyMatrix4(group.matrix);
          if (!view.includes(sphere)) continue;
          start = Math.min(start, tile.first);
          stop = tile.last;
        }
        mesh.visible = stop > start;
        if (mesh.visible) mesh.geometry.setDrawRange(start, stop - start);
      }
    };
    scene.add(group);
    return group;
  }
  scene.add(o);
  return o;
}
// ================================================================ sky
export async function sky(scene, renderer, az) {
  const hdr = await new HDRLoader().loadAsync(A('sky.hdr'));
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer),
    env = pm.fromEquirectangular(hdr).texture,
    map = await tex('sky.webp', false, false);
  map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      uniforms: { map: { value: map }, az: { value: az }, night: U.night, sunD: U.sunD, sunC: U.sunC },
      vertexShader:
        'varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform sampler2D map; uniform float az; uniform float night; uniform vec3 sunD, sunC; void main() { vec3 v = normalize(d); float lon = atan(v.x, -v.z) - az, lat = degrees(asin(v.y)); vec2 uv = vec2(lon / 6.2831853 + 0.5, clamp((lat + 4.0) / 67.0, 0.001, 0.999)); vec3 c = texture2D(map, uv).rgb; c = (exp2(c * 8.5) - 1.0) / 4.0; float k = max(dot(v, sunD), 0.0); vec3 sun = sunC * (12.0 * smoothstep(0.99995, 0.99998, k) + 0.30 * pow(k, 900.0) + 0.05 * pow(k, 60.0)); gl_FragColor = vec4((c + sun) * mix(vec3(1.0), vec3(0.27, 0.37, 0.43), night), 1.0); }`,
    }),
    o = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), m);
  o.frustumCulled = false;
  o.renderOrder = 100;
  scene.add(o);
  pm.dispose();
  hdr.dispose();
  return { env, dome: o };
}
