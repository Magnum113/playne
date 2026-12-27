// The picture chain after the 3D drawing: gaps get dark, lamps shine through fog, speed blurs, and the film look. Everything runs live in the game.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U } from './world.js';
const VS = 'varying vec2 uv_; void main() { uv_ = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  HF = THREE.HalfFloatType,
  NOISE =
    'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); } float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }',
  POS =
    'uniform sampler2D tD; uniform mat4 iVP, VP, pVP; uniform vec3 eye; vec3 wpos(vec2 u) { vec4 p = iVP * vec4(vec3(u, texture2D(tD, u).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }';
const pass = (uniforms, frag, extra = {}) => {
  const m = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VS,
      fragmentShader: 'varying vec2 uv_;\n' + frag,
      depthTest: false,
      depthWrite: false,
      ...extra,
    }),
    q = new FullScreenQuad(m);
  return {
    u: uniforms,
    m,
    go(r, t) {
      r.setRenderTarget(t);
      q.render(r);
    },
  };
};
export function chain(renderer, W, H) {
  const T = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: HF, depthBuffer: false, ...o });
  let hw = Math.ceil(W / 2),
    hh = Math.ceil(H / 2);
  const sc = new THREE.WebGLRenderTarget(W, H, { type: HF });
  sc.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  const ao = T(hw, hh),
    ao2 = T(hw, hh),
    vo = T(hw, hh),
    vo2 = T(hw, hh),
    mx = T(W, H),
    mb = T(W, H),
    B = [2, 4, 8, 16, 32].map((k) => [
      T(Math.ceil(W / k), Math.ceil(H / k)),
      T(Math.ceil(W / k), Math.ceil(H / k)),
    ]);
  const cam = {
      tD: { value: sc.depthTexture },
      iVP: { value: new THREE.Matrix4() },
      VP: { value: new THREE.Matrix4() },
      pVP: { value: new THREE.Matrix4() },
      eye: { value: new THREE.Vector3() },
    },
    px = { value: new THREE.Vector2(1 / W, 1 / H) },
    fr = { value: 0 };
  const AO = pass(
    {
      ...cam,
      iVP: { value: new THREE.Matrix4() },
      eye: { value: new THREE.Vector3() },
      px,
      fr,
      V_: { value: new THREE.Matrix4() },
      k: { value: H },
      nw: { value: 1 },
    },
    `${NOISE} ${POS} uniform vec2 px; uniform float fr, k, nw; void main() { vec2 uc = (floor(uv_ / px + 0.25) + 0.5) * px; float z = texture2D(tD, uc).x; if (z >= 0.99999) { gl_FragColor = vec4(1.0); return; } vec3 p = wpos(uc), dx1 = wpos(uc + vec2(px.x, 0)) - p, dx2 = p - wpos(uc - vec2(px.x, 0)), dy1 = wpos(uc + vec2(0, px.y)) - p, dy2 = p - wpos(uc - vec2(0, px.y)); vec3 nn = normalize(cross(dot(dx1, dx1) < dot(dx2, dx2) ? dx1 : dx2, dot(dy1, dy1) < dot(dy2, dy2) ? dy1 : dy2)); float dist = length(p - eye), s = 0.0, w = 0.0; float B_ = mix(0.07, 0.30, nw), Bk = mix(1.0, 1.4286, nw); float a0 = fract(ign(gl_FragCoord.xy) + fr * 0.6180340) * 6.2831853, j = fract(h21(gl_FragCoord.xy * 0.731 + 3.7) + fr * 0.7548777);
    for (int q = 0; q < 2; q++) { float R = q == 0 ? 0.42 : 2.2, rp = min(R / dist * 1.15, 0.16); for (int i = 0; i < 5; i++) { float f = (float(i) + j) / 5.0, a = a0 + float(i) * 2.39996 + float(q) * 1.3; vec2 o = vec2(cos(a), sin(a)) * f * rp * vec2(px.x / px.y, 1.0); vec3 v = wpos(uc + o) - p; float l2 = dot(v, v), fall = max(1.0 - l2 / (R * R), 0.0); s += max((dot(v, nn) - 0.05) / sqrt(l2 + 1e-5) - B_, 0.0) * Bk * fall * (q == 0 ? 1.45 : 1.08); w += 1.0; } } float o = clamp(1.0 - s / w * 3.1, 0.0, 1.0); gl_FragColor = vec4(mix(o, 1.0, smoothstep(60.0, 140.0, dist)), dist, 0.0, 1.0); }`,
  );
  const BL = pass(
    { t: { value: null }, d: { value: new THREE.Vector2() }, sharp: { value: 1 } },
    `uniform sampler2D t; uniform vec2 d; uniform float sharp; void main() { vec4 c = texture2D(t, uv_); float z = c.a > 0.99 && sharp > 0.5 ? c.g : 0.0; vec4 s = c * 0.24; float w = 0.24; for (int i = 1; i < 5; i++) { float g = exp(-float(i * i) / 9.0) * 0.24; for (int k = -1; k < 2; k += 2) { vec4 q = texture2D(t, uv_ + d * float(i * k)); float ww = sharp > 0.5 ? g * exp(-abs(q.g - z) * 3.0 / (1.0 + z * 0.12)) : g; s += q * ww; w += ww; } } gl_FragColor = s / w; }`,
  );
  const lamps = {
    lp: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    ld: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  };
  const VO = pass(
    {
      ...cam,
      fr,
      ...lamps,
      sunD: U.sunD,
      sunC: U.sunC,
      gy: { value: 0 },
      dk0: { value: 0 },
      dk1: { value: 0 },
      hasS: { value: 0 },
      SM: { value: new THREE.Matrix4() },
      sh: { value: null },
    },
    `${NOISE} ${POS} uniform float fr, gy, dk0, dk1, hasS; uniform vec4 lp[8], ld[8]; uniform vec3 sunD, sunC; uniform mat4 SM; uniform highp sampler2DShadow sh; float lit(vec3 q) { if (hasS < 0.5) return 1.0; vec4 c = SM * vec4(q, 1.0); vec3 u = c.xyz / c.w; if (u.x < 0.01 || u.x > 0.99 || u.y < 0.01 || u.y > 0.99 || u.z > 1.0) return 1.0; return texture(sh, vec3(u.xy, u.z - 0.0006)); } void main() { vec3 p = wpos(uv_), v = p - eye; float L = length(v); v /= L; L = min(L, 95.0); float j = fract(ign(gl_FragCoord.xy) + fr * 0.6180340), T = 1.0; vec3 s = vec3(0.0); float pr = 0.0; float back = pow(max(dot(v, sunD), 0.0), 8.0);
    for (int i = 0; i < 11; i++) { float f = (float(i) + j) / 11.0, z = L * f * f, dz = z - pr; pr = z; vec3 q = eye + v * z; float hgt = max(q.y - gy, 0.0), nn = vn(q.xz * 0.16 + q.y * 0.22) * 0.65 + vn(q.xz * 0.55 - q.y * 0.4) * 0.35, dk = smoothstep(dk0 - 30.0, dk0 + 30.0, -q.z) * (1.0 - smoothstep(dk1 - 20.0, dk1 + 30.0, -q.z)), den = mix(0.0075, 0.0165, dk) * exp(-hgt * mix(0.16, 0.11, dk)) * (0.35 + 1.35 * nn); vec3 li = mix(vec3(0.22, 0.28, 0.40), vec3(0.030, 0.046, 0.075), dk) + sunC * vec3(0.040, 0.044, 0.050) * (0.22 + 2.2 * back) * lit(q) * mix(1.0, 0.04, dk); for (int k = 0; k < 8; k++) { if (lp[k].w <= 0.0) continue; vec3 r = q - lp[k].xyz; float d2 = dot(r, r), d1 = sqrt(d2), c = dot(r / d1, ld[k].xyz); li += vec3(1.0, 0.79, 0.60) * lp[k].w * (1.0 + 4.6 * dk) * (0.16 * smoothstep(0.955, 0.99, c) + 1.5 * smoothstep(0.9885, 0.9985, c)) / (1.6 + d1 * mix(0.9, 0.50, dk) + d2 * mix(0.22, 0.012, dk)) * (0.25 + 0.75 * smoothstep(0.0, 2.5, d1)); } s += T * li * den * dz; T *= exp(-den * dz * 0.85); } gl_FragColor = vec4(s, T); }`,
  );
  const MX = pass(
    {
      ...cam,
      cars: U.cars,
      me: { value: new THREE.Vector3() },
      bounds: { value: Array.from({ length: 4 }, () => new THREE.Vector2(1, 2.12)) },
      t: { value: sc.texture },
      a: { value: ao2.texture },
      v: { value: vo2.texture },
    },
    `${POS} uniform sampler2D t, a, v;  uniform vec3 me; uniform vec2 bounds[4]; uniform mat4 cars[4]; void main() { vec3 c = texture2D(t, uv_).rgb; float z = texture2D(tD, uv_).x; vec3 wp = wpos(uv_); float far = z > 0.999995 ? 6000.0 + 9000.0 * max(normalize(wp - eye).y, 0.0) : length((wp - me).xz) + 0.6 * max(wp.y - me.y - 3.0, 0.0); if (z < 0.999995) { float pk = max(0.0, min(c.r, c.b * 1.05) - c.g); c.r -= 0.85 * pk; c.b -= 0.30 * pk; c.g += 0.10 * pk; float lu = dot(c, vec3(0.25, 0.65, 0.10)), vi = smoothstep(0.05, 0.42, (c.b - c.r) / max(c.b, 1e-4)); c = mix(c, lu * vec3(0.80, 0.985, 1.20), 0.50 * vi); } float oc = clamp(1.0 - texture2D(a, uv_).r, 0.0, 1.0); oc = oc * oc / (oc + 0.18) * 1.18; float o = 1.0 - oc; c *= mix(vec3(o), vec3(1.0), 0.0) * mix(vec3(1.0), mix(vec3(0.90, 0.95, 1.06), vec3(1.0), o), 1.0); vec4 f = texture2D(v, uv_); c = c * f.a + f.rgb; float isCar = 0.0; if (far < 120.0) for (int i = 0; i < 4; i++) { vec3 l = (cars[i] * vec4(wp, 1.0)).xyz; if (abs(l.x) < bounds[i].x && l.y > 0.05 && l.y < 1.95 && abs(l.z) < bounds[i].y) isCar = float(i + 1); } if (texture2D(t, uv_).a < .001) isCar = 5.0; gl_FragColor = vec4(min(c, vec3(60.0)), log2(far + 1.0) + 100.0 * isCar); }`,
  );
  const MB = pass(
    {
      t: { value: mx.texture },
      ...cam,
      fr,
      cars: U.cars,
      cwp: { value: [0, 1, 2, 3].map(() => new THREE.Matrix4()) },
      // По четыре колеса у каждой машины. xyz — центр, w — квадрат радиуса.
      hubs: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      spin: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },
      amt: { value: 0.45 },
    },
    `${NOISE} ${POS}
    uniform sampler2D t;
    uniform float fr, amt;
    uniform mat4 cars[4], cwp[4];
    uniform vec4 hubs[16];
    uniform vec3 spin[16];
    void main() {
      vec3 p = wpos(uv_), q = p;
      vec4 c0 = texture2D(t, uv_);
      float me = floor(c0.a / 100.0);
      if (me > 4.5) { gl_FragColor = vec4(c0.rgb, mod(c0.a, 100.0)); return; }
      vec4 radial = vec4(0.), tangent = vec4(0.);
      float arc = 0.;
      if (me > 0.5) {
        int i = int(me) - 1;
        vec4 local = cars[i] * vec4(p, 1.);
        q = (cwp[i] * local).xyz;
        // Выдержка камеры для каждой ступицы. Обод проходит дугу, кузов движется целиком.
        int k = i*4 + (local.x > 0. ? 1 : 0) + (local.z > 0. ? 2 : 0);
        vec3 v = local.xyz - hubs[k].xyz;
        vec3 axis = vec3(spin[k].x, 0., -spin[k].y);
        float lateral = dot(v,axis);
        vec3 r = v - lateral * axis;
        if (abs(lateral) < .202 && dot(r,r) < hubs[k].w && abs(spin[k].z) > .035) {
          arc = spin[k].z;
          radial = VP * vec4(r * mat3(cars[i]), 0.);
          tangent = VP * vec4(cross(axis,r) * mat3(cars[i]), 0.);
        }
      }
      vec4 c = VP * vec4(p, 1.), o = pVP * vec4(q, 1.);
      vec2 vel = (c.xy / c.w - o.xy / o.w) * 0.5 * amt;
      float m = length(vel);
      vel *= min(1., .085 / max(m, .00001));
      vec3 s = vec3(0.);
      float w = 0., j = fract(ign(gl_FragCoord.xy) + fr * .6180340);
      for (int i = 0; i < 9; i++) {
        float stepTime = (float(i)+j)/9.-.5;
        vec2 u = uv_ - vel * stepTime;
        if (arc != 0.) {
          float a = -stepTime * arc;
          vec4 wheel = c + radial * (cos(a)-1.) + tangent * sin(a);
          u += (wheel.xy/wheel.w - c.xy/c.w)*.5;
        }
        vec4 cu = texelFetch(t, ivec2(clamp(u, 0., .9999) * vec2(textureSize(t, 0))), 0);
        float it = floor(cu.a / 100.);
        float g = (it != me && (it > .5 || arc != 0.)) ? 0. : 1.;
        s += cu.rgb * g;
        w += g;
      }
      gl_FragColor = vec4(w > .5 ? s / w : c0.rgb, mod(c0.a, 100.));
    }`,
  );
  const DN = pass(
    { t: { value: null }, th: { value: 0 } },
    'uniform sampler2D t; uniform float th; void main() { vec3 c = texture2D(t, uv_).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * (th > 0.0 ? smoothstep(th, th * 2.2, l) : 1.0), 1.0); }',
  );
  const FN = pass(
    {
      t: { value: mb.texture },
      b0: { value: B[0][0].texture },
      b1: { value: B[1][0].texture },
      b2: { value: B[2][0].texture },
      b3: { value: B[3][0].texture },
      b4: { value: B[4][0].texture },
      px,
      seed: { value: 0 },
      ex: { value: 1 },
    },
    `${NOISE} uniform sampler2D t, b0, b1, b2, b3, b4; uniform float seed, ex; uniform vec2 px; vec3 film(vec3 x) { x *= 0.78; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); } vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    void main() { vec2 c = uv_ - 0.5; float r2 = dot(c, c); vec3 x = texture2D(t, uv_).rgb; { vec2 ca = c * r2 * 0.006; x.r = texture2D(t, uv_ + ca).r; x.b = texture2D(t, uv_ - ca).b; } vec3 b = texture2D(b0, uv_).rgb * 0.30 + texture2D(b1, uv_).rgb * 0.26 + texture2D(b2, uv_).rgb * 0.20 + texture2D(b3, uv_).rgb * 0.14 + texture2D(b4, uv_).rgb * 0.10; x += b * 0.55; x *= ex; x = mix(x, x * vec3(1.01, 1.015, 0.965), 1.0); vec3 plain = x / (1.0 + max(x - 0.75, 0.0) * 0.9); vec3 g = film(x * (1.0 - 0.42 * smoothstep(0.10, 0.60, r2))); float l = dot(g, vec3(0.2126, 0.7152, 0.0722)); g = mix(vec3(l), g, 1.10); g += (vec3(-0.014, 0.000, 0.016) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.028, 0.006, -0.026) * smoothstep(0.35, 0.95, l)); g = mix(g, g * g * (3.0 - 2.0 * g), 0.34); vec3 o = srgb(g); float gn = h21(floor(gl_FragCoord.xy) * 0.01373 + fract(seed * 0.6180) * 3.1 + 0.37) + h21(floor(gl_FragCoord.yx) * 0.01171 + fract(seed * 0.7548) * 2.7 + 0.11) - 1.0; o += gn * 0.028 * (1.0 - 0.6 * l); gl_FragColor = vec4(o, 1.0); }`,
  );
  return {
    MX,
    sc,
    cam,
    lamps,
    MB,
    VO,
    AO,
    FN,
    fr,
    // Вызываем после обеих поз кадра. Знак и путь поворота берём из реального
    // движения колеса, включая задний ход, пробуксовку и остановку ручником.
    wheelMotion(cars, dt) {
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (dt === undefined) MB.u.cwp.value[i].copy(car.root.matrix);
        for (const wheel of car.wheels) {
          const { z, s, spin, radius = 0.335 } = wheel.userData;
          const slot = i * 4 + Number(s > 0) + 2 * Number(z > 0);
          const roll = MB.u.spin.value[slot];
          if (dt === undefined) {
            roll.z = spin.rotation.x;
          } else {
            const angle = (spin.rotation.x - roll.z) * (0.011 / Math.max(dt, 0.001));
            roll.set(
              Math.cos(wheel.rotation.y),
              Math.sin(wheel.rotation.y),
              THREE.MathUtils.clamp(angle, -2.35, 2.35),
            );
            const p = wheel.position;
            MB.u.hubs.value[slot].set(p.x, p.y, p.z, (radius * 0.94) ** 2);
          }
        }
      }
    },
    resize(w, h) {
      W = w;
      H = h;
      hw = Math.ceil(w / 2);
      hh = Math.ceil(h / 2);
      px.value.set(1 / W, 1 / H);
      for (const rt of [sc, mx, mb]) rt.setSize(W, H);
      for (const rt of [ao, ao2, vo, vo2]) rt.setSize(hw, hh);
      B.forEach((pair, i) =>
        pair.forEach((rt) => rt.setSize(Math.ceil(w / (2 << i)), Math.ceil(h / (2 << i)))),
      );
    },
    draw() {
      AO.go(renderer, ao);
      BL.u.sharp.value = 1;
      BL.u.t.value = ao.texture;
      BL.u.d.value.set(1 / hw, 0);
      BL.go(renderer, ao2);
      BL.u.t.value = ao2.texture;
      BL.u.d.value.set(0, 1 / hh);
      BL.go(renderer, ao);
      MX.u.a.value = ao.texture;
      VO.go(renderer, vo);
      BL.u.sharp.value = 0;
      BL.u.t.value = vo.texture;
      BL.u.d.value.set(1.3 / hw, 0);
      BL.go(renderer, vo2);
      BL.u.t.value = vo2.texture;
      BL.u.d.value.set(0, 1.3 / hh);
      BL.go(renderer, vo);
      MX.u.v.value = vo.texture;
      MX.go(renderer, mx);
      MB.go(renderer, mb);
      let src = mb.texture;
      B.forEach(([a, b], i) => {
        DN.u.t.value = src;
        DN.u.th.value = i ? 0 : 1.7;
        DN.go(renderer, a);
        BL.u.sharp.value = 0;
        BL.u.t.value = a.texture;
        BL.u.d.value.set(1.2 / a.width, 0);
        BL.go(renderer, b);
        BL.u.t.value = b.texture;
        BL.u.d.value.set(0, 1.2 / a.height);
        BL.go(renderer, a);
        src = a.texture;
      });
      FN.go(renderer, null);
    },
  };
}
