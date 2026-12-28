import { selectDetail } from './rivals.js';
// The cars: our own model, dirt and snow on it, lamps, and the snow the wheels throw. Every flake is a formula of the road already driven, so any second can be drawn on its own.
import * as THREE from 'three';
import { modelReader } from './model-reader.js';
import { occlusion, shadeMaterial } from './occlusion.js';
import { vehicleShadows } from './shadows.js';
import { axles, steering } from './tyres.js';
import { bodywork } from './crumple.js';
import { tyreShader } from './road-detail.js';
import { A, V, U, dress, hash, clamp, LAKE } from './world.js';
export const WR = 0.335,
  WZ = [1.23, -1.27],
  WX = 0.805;
const CAKE = (
  amount,
) => `vec3 nl = normalize(vNL); vec2 uu = abs(nl.z) > max(abs(nl.x), abs(nl.y)) ? vL.xy : abs(nl.x) > abs(nl.y) ? vL.zy + 7.3 : vL.xz + 3.1; float f1 = fb(uu * 5.0 + 2.0), f2 = fb(uu * 26.0), f3 = fb(uu * 90.0); float rear = smoothstep(0.15, 0.85, nl.z) * (1.0 - smoothstep(0.50, 1.22, vL.y)), side = smoothstep(0.3, 0.9, abs(nl.x)) * (1.0 - smoothstep(0.20, 0.72, vL.y)) * 0.8, top = smoothstep(0.55, 0.95, nl.y) * (0.34 + 0.30 * step(vL.y, 0.7)), low = 1.0 - smoothstep(0.12, 0.42, vL.y);
  float want = clamp(max(max(rear * 0.95, side), max(top, low * 0.85)), 0.0, 1.0) * ${amount.toFixed(2)} * (.27+.83*snowFilm.x), cakeH = f1 * 0.62 + f2 * 0.30 + f3 * 0.08, cake = smoothstep(1.02 - want * 0.95, 1.16 - want * 0.95, cakeH + 0.30) * step(0.02, want), dust = clamp(want * 0.75 + 0.10, 0.0, 0.8) * (0.55 + 0.6 * f2); float run = fb(vec2(uu.x * 16.0, uu.y * 1.7)); dust *= 0.65 + 0.7 * run;
  col = mix(col, vec3(0.52, 0.55, 0.60), dust * 0.55 * (1.0 - cake)); col = mix(col, vec3(0.86, 0.90, 0.95) * (0.86 + 0.2 * f2), cake); vec3 bx = normalize(cross(nW, vec3(0.31, 0.90, 0.20))), by = cross(nW, bx); float e = 0.004; vec2 gr = vec2(fb((uu + vec2(e, 0.0)) * 26.0) - f2, fb((uu + vec2(0.0, e)) * 26.0) - f2) / e * 0.022; nW = normalize(nW - (bx * gr.x + by * gr.y) * (0.25 * dust + cake));`;
const P = {
  paint: ['#ee7a10', 0.24, 0, 1],
  white: ['#eceae4', 0.32, 0, 0.6],
  black: ['#15161a', 0.58, 0, 0],
  glass: ['#0a0f16', 0.05, 0, 1],
  steel: ['#b4b8bd', 0.24, 1, 0],
  dark: ['#0b0b0d', 0.92, 0, 0],
  rubber: ['#17181a', 0.86, 0, 0],
  rim: ['#e2dfd8', 0.36, 0.15, 0.3],
  red: ['#a80f0b', 0.12, 0, 0.8],
  amber: ['#d9730c', 0.12, 0, 0.8],
  clear: ['#cdd2d6', 0.1, 0, 0.8],
  flap: ['#d2cec4', 0.75, 0, 0],
  ink: ['#101012', 0.5, 0, 0],
  n56: ['#101012', 0.5, 0, 0],
  n17: ['#101012', 0.5, 0, 0],
  n08: ['#101012', 0.5, 0, 0],
  n31: ['#101012', 0.5, 0, 0],
  stud: ['#c9ccd0', 0.22, 1, 0],
  tail: ['#ff2a1c', 0.3, 0, 0],
  lamp: ['#fff3da', 0.2, 0, 0],
};
import { drivers } from './plan.js';
export async function loadCar() {
  const [g, shade] = await Promise.all([modelReader().loadAsync(A('car.glb')), occlusion('car.glb')]),
    parts = {};
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.name.replace(/\.\d+$/, '');
    shade(name, o.geometry);
    parts[name] = o.geometry;
  });
  return parts;
}
export function makeCar(parts, paint, id, material, distant) {
  const root = new THREE.Group(),
    wheels = [],
    mats = [],
    M = {};
  const shell = material ? null : bodywork(0, root, true);
  const mat = (k, body = false) => {
    if (material) return material(k, body);
    const tag = (body ? 'body-' : 'wheel-') + k;
    if (M[tag]) return M[tag];
    let [c, r, me, cc] = P[k];
    if (k === 'paint') c = paint;
    const m = new THREE.MeshPhysicalMaterial({
      color: c,
      metalness: me,
      roughness: r,
      clearcoat: cc,
      clearcoatRoughness: 0.1,
      ior: k === 'glass' ? 2.1 : 1.5,
    });
    m.userData = {
      r,
      me,
      cc,
      k,
      u: { rT: { value: r }, on: { value: 1 }, snowFilm: shell.coat.shared.roadFilm },
    };
    const lit =
      k === 'tail'
        ? 'glow += vec3(7.5, 0.30, 0.12) * on * (1.0 - 0.75 * cake);'
        : k === 'lamp'
          ? 'glow += vec3(6.0, 5.2, 4.0) * on;'
          : k === 'red'
            ? 'glow += vec3(0.55, 0.018, 0.010) * on * (1.0 - cake);'
            : '';
    dress(m, {
      key: 'car_' + k,
      vary: 'varying vec3 vL, vNL;',
      varyF: 'varying vec3 vL, vNL; uniform float rT, on; uniform vec4 snowFilm;',
      vert: 'vL = transformed; vNL = objectNormal;',
      frag: `${k === 'glass' ? CAKE(0.4) : k === 'paint' ? CAKE(0.42) + 'float fk = h21(floor(uu * 900.0)); col *= 0.93 + 0.16 * fk;' : k === 'dark' || k === 'stud' ? 'float cake = 0.0, dust = 0.0;' : k === 'rubber' ? 'vec3 nl = vNL; float cake = 0.0, dust = 0.0; float ff = fb(vL.xz * 34.0 + vL.y * 21.0); float rr = length(vL.xz); cake = smoothstep(0.42, 0.62, ff + 0.18 * (1.0 - smoothstep(0.300, 0.327, rr))) * (.25+.38*snowFilm.x+.35*snowFilm.w); col = mix(col, vec3(0.80, 0.84, 0.90), cake);' : /^(white|n\d+)$/.test(k) ? CAKE(0.22) : CAKE(0.42)} rough = mix(0.5, mix(rT, 0.85, max(cake, dust * 0.6)), 1.0); ${lit}`,
    });
    if (body) shell.paint(m, k);
    else if (k === 'rubber' || k === 'stud') tyreShader(m, shell.coat, true);
    if (!k.startsWith('n')) shadeMaterial(m);
    mats.push(m);
    return (M[tag] = m);
  };
  // Keep the material, bodywork, steering and wheel pivots on the same
  // objects. Only swap the shared Blender buffers beyond overtaking range.
  const shapes = [],
    studs = [];
  function piece(key, material) {
    const mesh = new THREE.Mesh(parts[key], material);
    if (distant?.has(key)) shapes.push([mesh, parts[key], distant.get(key)]);
    if (key === 'wheel_stud') studs.push(mesh);
    return mesh;
  }
  for (const k in parts) {
    const [w, m] = k.split('_');
    if (w !== 'car') continue;
    const o = piece(k, mat(m, true));
    if (/^n\d+$/.test(m) && m !== 'n' + drivers[id].number) continue;
    o.castShadow = m !== 'glass';
    if (shell) o.customDepthMaterial = shell.depth;
    o.receiveShadow = true;
    root.add(o);
  }
  for (const z of WZ)
    for (const s of [1, -1]) {
      const w = new THREE.Group(),
        i = new THREE.Group();
      for (const k in parts) {
        const [a, m] = k.split('_');
        if (a !== 'wheel') continue;
        const o = piece(k, mat(m));
        o.castShadow = o.receiveShadow = true;
        i.add(o);
      }
      i.rotation.z = (-s * Math.PI) / 2;
      const spin = new THREE.Group();
      spin.add(i);
      w.add(spin);
      w.position.set(s * WX, WR, z);
      w.userData = { s, z, spin };
      root.add(w);
      wheels.push(w);
    }
  vehicleShadows(root, 0, shell, wheels);
  return {
    root,
    wheels,
    mats,
    id,
    shell,
    coat: shell?.coat,
    finishes: [M['body-paint'], M['body-glass']],
    update: shell?.update,
    detail: selectDetail(root, shapes, studs),
  };
}
// puts a car where the race says it is
export function place(c, p) {
  const m = c.root.matrix;
  m.makeRotationFromEuler(new THREE.Euler(p.p, -p.h, p.q, 'YXZ'));
  m.setPosition(p.x, p.y - (c.vehicle ? 0 : 0.012), p.z);
  c.root.matrixAutoUpdate = false;
  const drop = clamp(p.gy - p.y, -0.13, 0.07);
  const [f, r, track] = axles[c.vehicle || 0];
  for (const w of c.wheels) {
    const front = w.userData.z < 0,
      side = w.userData.s;
    w.rotation.y = front ? -steering(p.st, side, track, f + r) : 0;
    const radius = w.userData.radius ?? WR;
    const distance = front ? (side < 0 ? p.rollFL : p.rollFR) : side < 0 ? p.rollRL : p.rollRR;
    w.userData.spin.rotation.x = -(distance ?? p.dist) / radius;
    const movement = front ? (side < 0 ? p.travelFL : p.travelFR) : side < 0 ? p.travelRL : p.travelRR;
    w.position.y = radius + (movement ?? drop) - (c.coat?.state.compression(side, front) ?? 0);
    if (movement !== undefined) w.rotation.z = -p.q * 0.7 + side * movement * 0.105;
    else w.rotation.z = 0;
  }
  c.coat?.update(m);
  c.update?.(p);
  // matrix задаётся вручную. Потомки обновятся при отрисовке текущей
  // позы, предыдущая нужна только для размытия в движении.
  c.root.matrixWorldNeedsUpdate = true;
}
// ---------------------------------------------------------------- snow from the wheels
export function spray(scene, moisture, capacity = 4) {
  const N = moisture ? 12000 : 16000,
    g = new THREE.InstancedBufferGeometry(),
    q = new THREE.PlaneGeometry(1, 1);
  g.index = q.index;
  g.setAttribute('position', q.attributes.position);
  g.setAttribute('uv', q.attributes.uv);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4),
    B = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4),
    C = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  for (const attr of [A, B, C]) attr.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('a', A);
  g.setAttribute('b', B);
  g.setAttribute('c', C);
  const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        sunD: U.sunD,
        sunC: U.sunC,
        dim: { value: 1 },
        lampP: { value: V(0, 0, 0) },
        lampD: { value: V(0, 0, -1) },
        lampK: { value: 0 },
      },
      vertexShader:
        'attribute vec4 a, b; attribute vec3 c; varying vec2 vU; varying vec4 vB; varying vec3 vW; void main() { vU = uv; vB = b; vec4 p = viewMatrix * vec4(a.xyz, 1.0); vec2 q = position.xy; if (b.w > 0.5 && b.w < 1.5) { vec3 v = (viewMatrix * vec4(c, 0.0)).xyz; vec2 d = v.xy; float l = length(d); d = l > 0.01 ? d / l : vec2(1.0, 0.0); q = d * q.x * (1.0 + min(l * 0.25, 2.2)) + vec2(-d.y, d.x) * q.y; } else { float k = cos(b.y), s = sin(b.y); q = mat2(k, s, -s, k) * q; } p.xy += q * a.w; vW = a.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying vec2 vU; varying vec4 vB; varying vec3 vW; uniform vec3 sunD, sunC, lampP, lampD; uniform float dim, lampK; float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    void main() { vec2 q = vU * 2.0 - 1.0; float r = length(q); vec3 v = normalize(vW - cameraPosition); float back = pow(max(dot(v, sunD), 0.0), 5.0); vec3 amb = vec3(0.60, 0.70, 0.86) * dim, su = vec3(3.2, 2.7, 2.3) * dim; vec3 lr = vW - lampP; float ld = length(lr); vec3 lamp = vec3(1.0, 0.86, 0.66) * lampK * smoothstep(0.86, 0.97, dot(lr / ld, lampD)) / (1.0 + 0.05 * ld * ld);
      #ifdef ROAD_SPRAY
        float water=step(.0,vB.z);
        vec3 base=mix(vec3(.24,.17,.12),vec3(.66,.83,1.08),water);
        vec3 scatter=vec3(1.44,.95,.53)*back;
        float fall=1.-smoothstep(.22,1.,r);
        if(vB.w<.5) {
          float turbulence=vn(vU*5.+abs(vB.z)*23.);
          float grains=vn(vU*36.+abs(vB.z)*63.);
          float a=fall*vB.x*smoothstep(.22,.81,turbulence+grains*.42);
          gl_FragColor=vec4(base+scatter,a*(.29+grains));return;
        }
        float glint=vB.w<1.5?water:0.;
        gl_FragColor=vec4(base*(.52+2.41*glint)+scatter*(.34+glint),fall*vB.x);
        return;
      #endif
      if (vB.w > 1.5) { float e = 0.80 + 0.25 * vn(vU * 4.0 + vB.z * 19.0); float a = smoothstep(e, e - 0.18, r); vec3 nn = normalize(vec3(q, sqrt(max(1.0 - r * r, 0.05)))); float up = 0.5 + 0.5 * nn.y, rim = pow(r, 3.0) * back; gl_FragColor = vec4((amb * (0.45 + 0.9 * up) + su * (0.10 + rim) + lamp) * (0.75 + 0.4 * vn(vU * 9.0 + vB.z)), a * vB.x); return; }
      if (vB.w > 0.5) { float a = smoothstep(1.0, 0.45, r) * vB.x; gl_FragColor = vec4(amb * 1.25 + su * (0.12 + 0.9 * back) + lamp, a); return; }
      float body = vn(vU * 2.6 + vB.z * 31.0) * 0.6 + vn(vU * 6.0 + vB.z * 17.0) * 0.4, grain = smoothstep(0.52, 0.86, vn(vU * 34.0 + vB.z * 7.0) * 0.65 + 0.35 * vn(vU * 71.0 + vB.z * 3.0)), a = smoothstep(1.0, 0.30, r + (body - 0.5) * 1.3) * smoothstep(0.32, 0.70, body + 0.15 * (1.0 - r)); a *= (0.16 + 1.25 * grain) * vB.x; gl_FragColor = vec4(amb * (0.85 + 0.6 * body) + su * (0.12 + 0.85 * back) * (0.4 + 0.9 * body) + lamp, clamp(a, 0.0, 1.0)); }`,
    }),
    o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = 10;
  if (moisture) m.defines.ROAD_SPRAY = 1;
  scene.add(o);
  const p = V(0, 0, 0);
  const touched = ['touchRR', 'touchRL', 'touchFR', 'touchFL'];
  const floors = ['floorRR', 'floorRL', 'floorFR', 'floorFL'];
  const sources = floors.map((floor, i) => ({
    x: 0,
    z: 0,
    v: 0,
    sl: 0,
    h: 0,
    air: 0,
    ...(moisture ? { s: 0, d: 0, offAngle: 0, rub: 0, st: 0 } : {}),
    [floor]: 0,
    [touched[i]]: 0,
  }));
  const pool = [],
    L = [];
  const jobs = moisture
    ? [
        [0, 157, 0.54],
        [1, 570, 0.46],
        [2, 34, 0.39],
      ]
    : [
        [0, 330, 0.85],
        [1, 1150, 0.6],
        [2, 120, 0.62],
      ];
  const clouds = Array.from({ length: capacity }, () => []);
  const singleSeater = [1.7, 1.7, 0.804, 0.765];
  const spare = [];
  let previousRace,
    previousTime = -1;
  // race(i, t) = car i at second t; lands = [[second, car, how hard], ...]; k = share of the flakes (1 = film)
  return {
    o,
    m,
    set(race, cars, t, cam, k, lands, grid) {
      L.length = 0;
      if (previousRace !== race || t < previousTime) {
        for (const cloud of clouds) while (cloud.length) spare.push(cloud.pop());
        previousRace = race;
        previousTime = -1;
      }
      const put = (c, angle, spin, seed, a, kind, x0, y0, z0, vx, vy, vz, size, al) => {
        const drag = kind === 0 ? 3.4 : kind === 1 ? 1.3 : 0.5,
          gr = kind === 0 ? 1.9 : 9.8,
          e = Math.exp(-drag * a),
          q = (1 - e) / drag;
        p.set(x0 + vx * q, y0 + vy * q - 0.5 * gr * a * a, z0 + vz * q);
        if (p.y < y0 - 0.12) return;
        const d2 = p.distanceToSquared(cam);
        if (d2 < 2.2) return;
        const row = (pool[L.length] ??= new Float64Array(12));
        row[0] = d2;
        row[1] = p.x;
        row[2] = p.y;
        row[3] = p.z;
        row[4] = size;
        row[5] = al;
        row[6] = angle + a * spin;
        row[7] = seed;
        row[8] = kind;
        row[9] = vx * e - c.vx * 0.85;
        row[10] = vy * e - gr * a;
        row[11] = vz * e - c.vz * 0.85;
        L.push(row);
      };
      for (let ci = 0; ci < cars; ci++) {
        const now = race(ci, t);
        const [front, back, ft, rt] = grid[ci] >= 11 ? singleSeater : axles[grid[ci]];
        if (!now || (moisture ? (now.x - cam.x) ** 2 + (now.z - cam.z) ** 2 > 65 ** 2 : now.z > cam.z + 6))
          continue;
        const far = Math.max(1, Math.hypot(now.x - cam.x, now.z - cam.z) / 14),
          cv = { vx: Math.sin(now.h) * now.v, vz: -Math.cos(now.h) * now.v };
        const cloud = clouds[ci];
        // Начальные условия каждой частицы вычисляем один раз в момент
        // отрыва от колеса. При смене расстояния до соперника уже поднятый
        // снег не прыгает между разными точками его траектории.
        for (let w = 0; w < 4; w++)
          for (const [kind, rate0, life] of jobs) {
            const rate = rate0 * k * (w < 2 ? 1 : 0.45);
            const first = Math.max(0, Math.floor(Math.max(previousTime, t - life) * rate));
            for (let i = first; i <= t * rate; i++) {
              const id = i * 7 + w * 3 + ci * 1009 + kind * 511,
                r = (q) => hash(id * 1.37 + q * 17.7),
                tb = (i + 0.3 * r(9)) / rate;
              if (tb <= previousTime || tb > t || (far > 1 && r(10) * far > 1)) continue;
              const q = race(ci, tb, sources[w]);
              if (q.v < 1 || q.air > 0.02 || q[touched[w]] < 0.5) continue;
              const s = -q.z,
                ice = s > LAKE.a && s < LAKE.b;
              if (!moisture && ice && r(12) > 0.35) continue;
              const rear = w < 2,
                h = q.h,
                sx = (w % 2 ? -1 : 1) * (rear ? rt : ft) + (r(1) - 0.5) * 0.24,
                sz = rear ? back : -front,
                fx = Math.sin(h),
                fz = -Math.cos(h),
                rx = Math.cos(h),
                rz = Math.sin(h),
                slide = Math.min(1, Math.abs(q.sl) * 7),
                x0 = q.x + fx * -sz + rx * sx,
                z0 = q.z + fz * -sz + rz * sx,
                y0 = q[floors[w]] + 0.02;
              const fwd =
                  q.v *
                  (kind === 0 ? 0.62 + 0.22 * r(2) : kind === 1 ? 0.5 + 0.32 * r(2) : 0.45 + 0.35 * r(2)),
                up =
                  kind === 0
                    ? 0.6 + 2.6 * r(3) ** 1.6
                    : kind === 1
                      ? 0.8 + 5.2 * r(3) ** 1.9
                      : 1.2 + 4.0 * r(3) ** 1.4,
                sd =
                  (r(4) - 0.5) * (kind === 1 ? 4.2 : 2.6) +
                  (w % 2 ? -1 : 1) * 0.8 -
                  Math.sign(q.sl) * slide * 8 * r(5);

              let water = 0,
                force = 1;
              if (moisture) {
                // Контакт шины при повёрнутом кузове, в координатах покрытия.
                const c = Math.cos(q.offAngle),
                  s = Math.sin(q.offAngle);
                const d = q.d + sx * c - sz * s;
                water = moisture(q.s - sz * c - sx * s, d);
                const shoulder = clamp((Math.abs(d) - 6.3) * 0.84);
                const splash = water * 0.94 + shoulder * 0.34 + q.rub * 2.8;
                force =
                  clamp(q.v / 21) *
                  clamp(splash * (0.88 + 0.67 * slide + Math.abs(q.st) * 0.44) + 0.026 + 0.1 * slide);
                if (r(14) > force || (kind === 2 && !shoulder && water < 0.3)) continue;
              }
              const flake = spare.pop() ?? {};
              flake.birth = tb;
              flake.life = life;
              flake.kind = kind;
              flake.angle = r(7) * 6.28;
              flake.spin = (kind === 2 ? 14 : 2) * (r(8) - 0.5);
              flake.seed = r(5);
              flake.x = x0;
              flake.y = y0;
              flake.z = z0;
              flake.vx = fx * fwd + rx * sd;
              flake.vy = up;
              flake.vz = fz * fwd + rz * sd;
              flake.growth = kind === 0 ? (rear ? 1 : 0.7) * Math.sqrt(far) : 0;
              flake.size =
                kind === 0
                  ? (0.14 + 0.14 * r(6)) * flake.growth
                  : kind === 1
                    ? (0.012 + 0.034 * r(6) ** 3) * Math.min(2.4, far)
                    : (0.018 + 0.075 * r(6) ** 4) * Math.min(2, far);
              flake.opacity = (rear ? 0.62 : 0.25) * (0.5 + 0.8 * r(8));
              if (moisture) {
                flake.seed = (0.01 + flake.seed) * (water > 0.18 ? 1 : -1);
                const fan = (w % 2 ? -1 : 1) * water * (0.62 + r(16) * 1.41);
                flake.vx += rx * fan;
                flake.vz += rz * fan;
                flake.vy *= 0.46 + 0.52 * force;
                flake.growth *= 0.53 + 0.63 * water;
                flake.size *= kind === 2 ? 0.65 : kind === 0 ? 0.73 + 0.78 * water : 0.84 + 0.44 * water;
                flake.opacity =
                  (kind === 0 ? 0.32 + 0.29 * water : kind === 1 ? 0.91 : 0.54) * (0.76 + 0.24 * force);
              }
              cloud.push(flake);
            }
          }
        let live = 0;
        for (const flake of cloud) {
          const a = t - flake.birth;
          if (a > flake.life) {
            spare.push(flake);
            continue;
          }
          cloud[live++] = flake;
          const f = a / flake.life;
          const opacity =
            flake.kind === 0
              ? Math.min(1, a / 0.03) * (1 - f) ** 1.2 * flake.opacity
              : flake.kind === 1
                ? 0.95 * (1 - f ** 4)
                : 1;
          put(
            cv,
            flake.angle,
            flake.spin,
            flake.seed,
            a,
            flake.kind,
            flake.x,
            flake.y,
            flake.z,
            flake.vx,
            flake.vy,
            flake.vz,
            flake.size + 1.05 * f * flake.growth,
            moisture && flake.kind !== 0 ? opacity * flake.opacity : opacity,
          );
        }
        cloud.length = live;
        for (const [tl, cl, hard] of lands) {
          const a = t - tl;
          if (cl !== ci || a < 0 || a > 1.1) continue;
          const q = race(ci, tl),
            n = Math.floor((900 * k * Math.min(1, hard / 5)) / far);
          for (let i = 0; i < n; i++) {
            const id = i * 13 + tl * 7919 + ci,
              r = (z) => hash(id * 1.71 + z * 13.3),
              kind = i % 9 < 2 ? 0 : i % 9 < 7 ? 1 : 2,
              life = 0.55 + 0.5 * r(1);
            if (a > life) continue;
            const th = r(2) * 6.28,
              sp = 2 + 5 * r(3),
              sx = (i % 2 ? 1 : -1) * (i % 4 < 2 ? rt : ft),
              sz = i % 4 < 2 ? back : -front,
              fx = Math.sin(q.h),
              fz = -Math.cos(q.h),
              f = a / life;
            put(
              cv,
              r(7) * 6.28,
              (kind === 2 ? 14 : 2) * (r(8) - 0.5),
              r(5),
              a,
              kind,
              q.x - fx * sz + Math.cos(q.h) * sx,
              q.gy + 0.03,
              q.z - fz * sz + Math.sin(q.h) * sx,
              fx * q.v * (0.6 + 0.3 * r(4)) + Math.cos(th) * sp,
              1 + 4.5 * r(6) ** 1.5,
              fz * q.v * (0.6 + 0.3 * r(4)) + Math.sin(th) * sp,
              kind === 0 ? 0.3 + 1.5 * f : kind === 1 ? 0.014 + 0.04 * r(5) ** 3 : 0.02 + 0.09 * r(5) ** 3,
              kind === 0 ? 0.6 * (1 - f) : 0.95,
            );
          }
        }
      }
      previousTime = t;
      L.sort((a, b) => b[0] - a[0]);
      const n = Math.min(N, L.length),
        off = L.length - n;
      for (let i = 0; i < n; i++) {
        const e = L[i + off];
        A.setXYZW(i, e[1], e[2], e[3], e[4]);
        B.setXYZW(i, e[5], e[6], e[7], e[8]);
        C.setXYZ(i, e[9], e[10], e[11]);
      }
      g.instanceCount = n;
      if (n)
        for (const attr of [A, B, C]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, n * attr.itemSize);
          attr.needsUpdate = true;
        }
      return n;
    },
  };
}
