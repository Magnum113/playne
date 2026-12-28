// The picture chain after the 3D drawing: gaps get dark, lamps shine through fog, speed blurs, and the film look. Everything runs live in the game.
import * as THREE from 'three';
import { lightFormat } from './hdr.js';
import { bins, vehicleCoverage } from './vehicle-coverage.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { eveningFog, eveningGrade } from './evening.js';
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
// GTAO читает глубину основного кадра, без отдельной отрисовки нормалей.
// Для полупрозрачных частиц глубина остаётся глубиной дороги и машин.
class StreetAO extends GTAOPass {
  constructor(scene, camera, depth, mobile) {
    super(
      scene,
      camera,
      1,
      1,
      undefined,
      { radius: 1.5, thickness: 0.64, distanceExponent: 1.62, scale: 1.34, samples: mobile ? 4 : 8 },
      { samples: mobile ? 4 : 6, radius: 4.7, depthPhi: 0.86 },
    );
    this.setGBuffer(depth);
    // Оба прохода читают готовую глубину сцены. Своя карта глубины им не нужна.
    this.gtaoRenderTarget.depthBuffer = this.pdRenderTarget.depthBuffer = false;
    this.output = GTAOPass.OUTPUT.Off;
    this.needsSwap = false;
    const shader = this.gtaoMaterial;
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3 viewNormal = getViewNormal(vUv);',
      `
      if(dot(viewPos,viewPos)>6400.) {gl_FragColor=vec4(1.);return;}
      vec3 viewNormal = getViewNormal(vUv);`,
    );
  }
  setSize(w, h) {
    super.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
  }
}
// Снежная трасса сохраняет собственную экспозицию, цвет теней и свечение.
const snowGrade = `
  vec3 grade(vec3 rgb, float r) {
    vec3 glare = texture2D(b0,uv_).rgb*.30 + texture2D(b1,uv_).rgb*.26
      + texture2D(b2,uv_).rgb*.20 + texture2D(b3,uv_).rgb*.14 + texture2D(b4,uv_).rgb*.10;
    vec3 x = (rgb + glare*.38/(1.+.28*glare))*ex*vec3(1.01,1.015,.972);
    x *= .78*(1.-.42*smoothstep(.10,.60,r));
    vec3 c = clamp((x*(2.37*x+.048))/(x*(2.43*x+.71)+.131),0.,1.);
    float l = dot(c,vec3(.2126,.7152,.0722));
    c = mix(vec3(l),c,1.10);
    c += vec3(-.007,.002,.013)*(1.-smoothstep(0.,.45,l)) + vec3(.028,.006,-.026)*smoothstep(.35,.95,l);
    return mix(c,c*c*(3.-2.*c),.24);
  }`;

export function chain(renderer, W, H, scene, camera, city) {
  const mobile = matchMedia('(pointer:coarse)').matches;
  // Один проход размытия для всего поля. Последнее место зарезервировано для SC.
  const circuit = city === 'circuit';
  const count = circuit ? 12 : 4;
  const transforms = circuit ? { value: Array.from({ length: count }, () => new THREE.Matrix4()) } : U.cars;
  const T = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: HF, depthBuffer: false, ...o });
  let hw = Math.ceil(W / 2),
    hh = Math.ceil(H / 2);
  // Fog has no sharp contours. Keep all ray samples and the same blur
  // width in screen pixels. Ambient occlusion stays at half resolution.
  const fogScale = 3;
  const glowFormat = lightFormat(renderer);
  const sc = new THREE.WebGLRenderTarget(W, H, { type: HF });
  sc.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  const composer = new EffectComposer(renderer, T(W, H));
  const gtao = city ? new StreetAO(scene, camera, sc.depthTexture, mobile) : null;
  // Для мягкой окклюзии на снегу храним только освещённость и расстояние.
  const channels =
    mobile && renderer.extensions.has('EXT_color_buffer_float') ? { format: THREE.RGFormat } : {};
  const ao = T(hw, hh, channels),
    ao2 = T(hw, hh, channels),
    vo = T(Math.ceil(W / fogScale), Math.ceil(H / fogScale)),
    vo2 = T(vo.width, vo.height),
    mx = composer.renderTarget1,
    mb = composer.renderTarget2,
    B = [2, 4, 8, 16, 32].map((k) => T(Math.ceil(W / k), Math.ceil(H / k), glowFormat)),
    halo = T(hw, hh, glowFormat);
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
    `${NOISE} ${POS} uniform vec2 px; uniform float fr, k, nw; void main() { vec2 uc = (floor(uv_ / px + 0.25) + 0.5) * px; float z = texture2D(tD, uc).x; if (z >= 0.99999) { gl_FragColor = vec4(1.0); return; } vec3 p = wpos(uc);
    float dist = length(p - eye);
    if (dist >= 140.0) { gl_FragColor = vec4(1., dist, 0., 1.); return; }
    vec3 dx1 = wpos(uc + vec2(px.x, 0)) - p, dx2 = p - wpos(uc - vec2(px.x, 0)), dy1 = wpos(uc + vec2(0, px.y)) - p, dy2 = p - wpos(uc - vec2(0, px.y)); vec3 nn = normalize(cross(dot(dx1, dx1) < dot(dx2, dx2) ? dx1 : dx2, dot(dy1, dy1) < dot(dy2, dy2) ? dy1 : dy2)); float s = 0.0, w = 0.0; float B_ = mix(0.07, 0.30, nw), Bk = mix(1.0, 1.4286, nw); float a0 = fract(ign(gl_FragCoord.xy) + fr * 0.6180340) * 6.2831853, j = fract(h21(gl_FragCoord.xy * 0.731 + 3.7) + fr * 0.7548777);
    for (int q = 0; q < 2; q++) { float R = q == 0 ? 0.42 : 2.2, rp = min(R / dist * 1.15, 0.16); for (int i = 0; i < 5; i++) { float f = (float(i) + j) / 5.0, a = a0 + float(i) * 2.39996 + float(q) * 1.3; vec2 o = vec2(cos(a), sin(a)) * f * rp * vec2(px.x / px.y, 1.0); vec3 v = wpos(uc + o) - p; float l2 = dot(v, v), fall = max(1.0 - l2 / (R * R), 0.0); s += max((dot(v, nn) - 0.05) / sqrt(l2 + 1e-5) - B_, 0.0) * Bk * fall * (q == 0 ? 1.45 : 1.08); w += 1.0; } } float o = clamp(1.0 - s / w * 3.1, 0.0, 1.0); gl_FragColor = vec4(mix(o, 1.0, smoothstep(60.0, 140.0, dist)), dist, 0.0, 1.0); }`,
  );
  // Для окклюзии учитываем глубину каждого соседа. У тумана и свечения
  // веса постоянны, поэтому соседние выборки объединяем билинейным фильтром.
  const blur = { t: { value: null }, d: { value: new THREE.Vector2() } };
  const bilateral = pass(
    blur,
    `uniform sampler2D t;
    uniform vec2 d;
    void main() {
      vec4 c = texture2D(t, uv_);
      float z = c.a > 0.99 ? c.g : 0.;
      vec4 s = c;
      float w = 1.;
      for (int i = 1; i < 5; i++) {
        float g = exp(-float(i * i) / 9.);
        for (int k = -1; k < 2; k += 2) {
          vec4 q = texture2D(t, uv_ + d * float(i * k));
          float ww = g * exp(-abs(q.g - z) * 3. / (1. + z * 0.12));
          s += q * ww;
          w += ww;
        }
      }
      gl_FragColor = s / w;
    }`,
  );
  const gaussian = pass(
    blur,
    `uniform sampler2D t;
    uniform vec2 d;
    void main() {
      vec2 a = 1.417430 * d, b = 3.314799 * d;
      gl_FragColor = .194332 * texture2D(t, uv_)
        + .298498 * (texture2D(t, uv_ + a) + texture2D(t, uv_ - a))
        + .104336 * (texture2D(t, uv_ + b) + texture2D(t, uv_ - b));
    }`,
  );
  function soften(shader, source, tmp, target, step) {
    blur.t.value = source.texture;
    blur.d.value.set(step / target.width, 0);
    shader.go(renderer, tmp);
    blur.t.value = tmp.texture;
    blur.d.value.set(0, step / target.height);
    shader.go(renderer, target);
  }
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
    city
      ? NOISE + POS + eveningFog
      : `${NOISE} ${POS} uniform float fr, gy, dk0, dk1, hasS; uniform vec4 lp[8], ld[8]; uniform vec3 sunD, sunC; uniform mat4 SM; uniform highp sampler2DShadow sh; float lit(vec3 q) { if (hasS < 0.5) return 1.0; vec4 c = SM * vec4(q, 1.0); vec3 u = c.xyz / c.w; if (u.x < 0.01 || u.x > 0.99 || u.y < 0.01 || u.y > 0.99 || u.z > 1.0) return 1.0; return texture(sh, vec3(u.xy, u.z - 0.0006)); } void main() { vec3 p = wpos(uv_), v = p - eye; float L = length(v); v /= L; L = min(L, 95.0); float j = fract(ign(gl_FragCoord.xy) + fr * 0.6180340), T = 1.0; vec3 s = vec3(0.0); float pr = 0.0; float back = pow(max(dot(v, sunD), 0.0), 8.0);
    for (int i = 0; i < 11; i++) { float f = (float(i) + j) / 11.0, z = L * f * f, dz = z - pr; pr = z; vec3 q = eye + v * z; float hgt = max(q.y - gy, 0.0), nn = vn(q.xz * 0.16 + q.y * 0.22) * 0.65 + vn(q.xz * 0.55 - q.y * 0.4) * 0.35, dk = smoothstep(dk0 - 30.0, dk0 + 30.0, -q.z) * (1.0 - smoothstep(dk1 - 20.0, dk1 + 30.0, -q.z)), den = mix(0.0075, 0.0165, dk) * exp(-hgt * mix(0.16, 0.11, dk)) * (0.35 + 1.35 * nn); vec3 li = mix(vec3(0.22, 0.28, 0.40), vec3(0.030, 0.046, 0.075), dk) + sunC * vec3(0.040, 0.044, 0.050) * (0.22 + 2.2 * back) * lit(q) * mix(1.0, 0.04, dk);
    for (int k = 0; k < 8; k++) { if (lp[k].w <= 0.0) continue; vec3 r = q - lp[k].xyz; float d2 = dot(r, r), d1 = sqrt(d2), c = dot(r / d1, ld[k].xyz); li += vec3(1.0, 0.79, 0.60) * lp[k].w * (1.0 + 4.6 * dk) * (0.16 * smoothstep(0.955, 0.99, c) + 1.5 * smoothstep(0.9885, 0.9985, c)) / (1.6 + d1 * mix(0.9, 0.50, dk) + d2 * mix(0.22, 0.012, dk)) * (0.25 + 0.75 * smoothstep(0.0, 2.5, d1)); }
    s += T * li * den * dz; T *= exp(-den * dz * 0.85); } gl_FragColor = vec4(s, T); }`,
  );
  if (city) VO.m.defines.FOG_STEPS = mobile ? 16 : 30;
  if (circuit) VO.m.defines.CIRCUIT = 1;
  const hubs = { value: Array.from({ length: count * 4 }, () => new THREE.Vector4()) };
  const projectCars = vehicleCoverage();
  const MX = pass(
    {
      ...cam,
      cover: { value: null },
      cars: transforms,
      hubs,
      me: { value: new THREE.Vector3() },
      sunD: U.sunD,
      sunPower: U.sunC,
      bounds: { value: Array.from({ length: count }, () => new THREE.Vector2(1, 2.12)) },
      // В ралли и порту предыдущее положение для размытия рассчитывается
      // из физики заново. Для совмещения кадров нужна именно снятая матрица.
      pVP: { value: new THREE.Matrix4() },
      history: { value: mb.texture },
      feedback: { value: 0 },
      t: { value: sc.texture },
      a: { value: gtao?.pdRenderTarget.texture ?? ao.texture },
      v: { value: vo.texture },
    },
    `${POS}
    uniform sampler2D t, a, v;
    uniform vec3 me, sunD, sunPower;
    uniform ivec2 cover[${bins}];
    uniform vec2 bounds[${count}];
    uniform mat4 cars[${count}];
    #ifdef CIRCUIT
      uniform vec4 hubs[${count * 4}];
    #endif
    uniform sampler2D history;
    uniform float feedback;
    void main() {
      vec4 pixel = texture2D(t, uv_);
      vec3 c = pixel.rgb;
      float z = texture2D(tD, uv_).x;
      vec4 projected = iVP * vec4(vec3(uv_, z) * 2. - 1., 1.);
      vec3 wp = projected.xyz / projected.w;
      float far = z > .999995
        ? 6000. + 9000. * max(normalize(wp - eye).y, 0.)
        : length((wp - me).xz) + .6 * max(wp.y - me.y - 3., 0.);
      #ifndef CIRCUIT
        if (z < .999995) {
          float pk = max(0., min(c.r, c.b * 1.05) - c.g);
          c.r -= .85 * pk;
          c.b -= .30 * pk;
          c.g += .10 * pk;
          float lu = dot(c, vec3(.25, .65, .10));
          float vi = smoothstep(.05, .42, (c.b - c.r) / max(c.b, 1e-4));
          c = mix(c, lu * vec3(.80, .985, 1.20), .50 * vi);
        }
      #endif
      float oc = clamp(1. - texture2D(a, uv_).r, 0., 1.);
      #ifdef PORT
        float distanceToEye = length(wp - eye);
        oc *= 1. - smoothstep(54., 80., distanceToEye);
        if (z > .999995) oc = 0.;
        else {
          float look = max(0., dot(normalize(wp - eye), sunD));
          float haze = pow(look, 7.) * smoothstep(9., 255., distanceToEye);
          c = mix(c, vec3(1.91, 1.09, .66), .43 * haze * ${circuit ? 'smoothstep(.65, 9.25, sunPower.r)' : '1.'});
        }
      #endif
      float o = 1. - oc * oc / (oc + .18) * 1.18;
      c *= o * mix(vec3(.90, .95, 1.06), vec3(1.), o);
      vec4 f = texture2D(v, uv_);
      c = c * f.a + f.rgb;
      float isCar = 0.;
      ivec2 bin = min(ivec2(uv_ * ${bins}.), ivec2(${bins - 1}));
      int mask = cover[bin.x].x & cover[bin.y].y;
      if (mask != 0 && far < 120.) for (int i = 0; i < ${count}; i++) {
        if ((mask & (1 << i)) == 0) continue;
        vec3 l = (cars[i] * vec4(wp, 1.)).xyz;
        if (abs(l.x) < bounds[i].x && l.y > .05 && l.y < 1.95 && abs(l.z) < bounds[i].y)
          isCar = float(i + 1);
        #ifdef CIRCUIT
          // Work on the actual road depth, including banked kerbs. The same
          // inverse transform and hubs already drive the wheel motion pass.
          if(abs(l.y+.13)<.25 && abs(l.x)<1.54 && abs(l.z)<3.15) {
            int k = i*4 + (l.x>0.?1:0) + (l.z>0.?2:0);
            vec4 hub=hubs[k];
            vec2 tyre=(l.xz-hub.xz)*vec2(4.2,3.2);
            vec2 edge=max(abs(l.xz)-bounds[i]*vec2(.55,.57),vec2(0.))*vec2(2.42,1.9);
            float lift=max(0.,hub.y-l.y-sqrt(hub.w)/.94);
            float tread=exp2(-dot(tyre,tyre)*1.45-11.*lift);
            float floorAO=exp2(-dot(edge,edge)*1.45-3.*abs(l.y));
            float weight=(1.-smoothstep(.03,.12,l.y))*(1.-smoothstep(.23,.38,-l.y));
            c*=mix(1.,(1.-.72*floorAO)*(1.-.84*tread),weight);
          }
        #endif
      }
      if (pixel.a < .001) isCar = ${count + 1}.0;
      float logD = log2(far + 1.);
      // Сопоставляем только дальние неподвижные поверхности. Отрицательная
      // глубина в истории отмечает машину, в том числе уехавшую из кадра.
      if (isCar < .5 && far > 12. && far < 510. && feedback > 0.) {
        vec4 old = pVP * vec4(wp, 1.);
        vec2 uv = old.xy / max(.001, old.w) * .5 + .5;
        vec2 motion = uv - uv_;
        vec4 prev = textureLod(history, uv, 0.);
        float onScreen = step(max(abs(uv.x - .5), abs(uv.y - .5)), .499) * step(.001, old.w);
        float sameSurface = 1. - smoothstep(.06, .25, abs(prev.a - logD));
        float stable = 1. - smoothstep(.00017, .0014, dot(motion, motion));
        float weight = feedback * smoothstep(12., 36., far) * onScreen * stable * sameSurface;
        c = mix(c, min(prev.rgb, 1.9 * c + .12), weight);
      }
      gl_FragColor = vec4(min(c, vec3(60.)), logD + 100. * isCar);
    }`,
  );
  const MB = pass(
    {
      t: { value: mx.texture },
      ...cam,
      fr,
      cars: transforms,
      cwp: { value: Array.from({ length: count }, () => new THREE.Matrix4()) },
      // По четыре колеса у каждой машины. xyz — центр, w — квадрат радиуса.
      hubs,
      // xy — ось, z — угол за выдержку. w ограничивает размытие внешней
      // стороной открытого колеса (−1 слева, +1 справа, 0 для обычных машин).
      spin: { value: Array.from({ length: count * 4 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      amt: { value: 0.45 },
    },
    `${NOISE} ${POS}
    uniform sampler2D t;
    uniform float fr, amt;
    uniform mat4 cars[${count}], cwp[${count}];
    uniform vec4 hubs[${count * 4}];
    uniform vec4 spin[${count * 4}];
    void main() {
      vec3 p = wpos(uv_), q = p;
      vec4 c0 = texture2D(t, uv_);
      float me = floor(c0.a / 100.0);
      float depth = mod(c0.a, 100.);
      if (me > .5) depth = -depth;
      if (me > ${count}.5) { gl_FragColor = vec4(c0.rgb, depth); return; }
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
        if (abs(lateral) < .202 && lateral * spin[k].w >= 0. &&
            dot(r,r) < hubs[k].w && abs(spin[k].z) > .035) {
          arc = spin[k].z;
          radial = VP * vec4(r * mat3(cars[i]), 0.);
          tangent = VP * vec4(cross(axis,r) * mat3(cars[i]), 0.);
        }
      }
      vec4 o = pVP * vec4(q, 1.);
      vec2 here = uv_ * 2. - 1.;
      vec2 vel = (here - o.xy / o.w) * 0.5 * amt;
      vec4 c = arc != 0. ? VP * vec4(p, 1.) : vec4(0.);
      // Все выборки попадают в тот же тексель, когда смещение
      // меньше половины пикселя в обе стороны и колесо не вращается.
      vec2 shift = abs(vel) * vec2(textureSize(t, 0));
      if (arc == 0. && max(shift.x, shift.y) < .98) {
        gl_FragColor = vec4(c0.rgb, depth);
        return;
      }
      float m = length(vel);
      vel *= min(1., BLUR_LIMIT / max(m, .00001));
      vec3 s = vec3(0.);
      float w = 0., j = fract(ign(gl_FragCoord.xy) + fr * .6180340);
      int taps = BLUR_TAPS;
      // Не читаем один тексель многократно. На колёсах и длинных следах
      // сохраняем полный набор выборок (9 на снегу, 16 на асфальте).
      if (arc == 0.) taps = int(clamp(ceil(max(shift.x, shift.y) * 1.25), 4., float(BLUR_TAPS)));
      for (int i = 0; i < taps; i++) {
        float stepTime = (float(i)+j)/float(taps)-.5;
        vec2 u = uv_ - vel * stepTime;
        if (arc != 0.) {
          float a = -stepTime * arc;
          vec4 wheel = c + radial * (cos(a)-1.) + tangent * sin(a);
          u += (wheel.xy/wheel.w - here)*.5;
        }
        vec4 cu = texelFetch(t, ivec2(clamp(u, 0., .9999) * vec2(textureSize(t, 0))), 0);
        float it = floor(cu.a / 100.);
        float g = (it != me && (it > .5 || arc != 0.)) ? 0. : 1.;
        s += cu.rgb * g;
        w += g;
      }
      gl_FragColor = vec4(w > .5 ? s / w : c0.rgb, depth);
    }`,
  );
  MB.m.defines.BLUR_TAPS = city ? 16 : 9;
  MB.m.defines.BLUR_LIMIT = city ? 0.08 : 0.085;
  if (city) MX.m.defines.PORT = 1;
  const DN = pass(
    { t: { value: mb.texture } },
    `uniform sampler2D t; void main() { vec3 c = texture2D(t, uv_).rgb; float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(c * smoothstep(${city ? '2.2, 4.65' : '1.7, 3.74'}, l), 1.0); }`,
  );
  // Brighter lamps keep a full separable Gaussian on the first level.
  // Lower levels are already band-limited. Sample all four quadrants at
  // once so each level needs one target and one write on tile-based GPUs.
  const spread = pass(
    blur,
    `uniform sampler2D t;
    uniform vec2 d;
    void main() {
      vec2 p = d * 1.94;
      vec2 q = p * vec2(-1.,1.);
      gl_FragColor = .20 * (texture2D(t, uv_)
        + texture2D(t, uv_+p) + texture2D(t, uv_-p)
        + texture2D(t, uv_+q) + texture2D(t, uv_-q));
    }`,
  );
  const FN = pass(
    {
      t: { value: mb.texture },
      b0: { value: B[0].texture },
      b1: { value: B[1].texture },
      b2: { value: B[2].texture },
      b3: { value: B[3].texture },
      b4: { value: B[4].texture },
      px,
      ex: { value: 1 },
    },
    `${NOISE}
    uniform sampler2D t, b0, b1, b2, b3, b4;
    uniform vec2 px;
    uniform float ex;
    ${city ? eveningGrade : snowGrade}
    void main() {
      vec2 p = uv_ - .5;
      float r = dot(p,p);
      // Вблизи сохраняем резкость машины. Вдали три имеющиеся выборки
      // для цветной каймы сглаживают границы, занимающие доли пикселя.
      vec4 center = texture2D(t,uv_);
      float farMix = smoothstep(1.70,4.25,abs(center.a));
      float luma = dot(center.rgb,vec3(.2126,.7152,.0722));
      vec2 grad = vec2(dFdx(luma),dFdy(luma));
      float jump = dot(grad,grad);
      vec2 across = grad * inversesqrt(jump+.00001);
      float edge = smoothstep(.024,.47,jump/((.10+luma)*(.10+luma)));
      vec2 delta = px * mix(vec2(.43,.43),.64*across,edge);
      delta = mix(delta,px*(center.a < 0. ? .41 : .32), farMix);
      vec3 plus = texture2D(t,uv_+delta).rgb;
      vec3 minus = texture2D(t,uv_-delta).rgb;
      vec3 balanced = min(.5*(plus+minus),1.8*center.rgb+.9);
      // Edge softening and restrained local contrast share the same two
      // neighbours. Do not sharpen the distant, reprojected picture.
      vec3 contrast = clamp(center.rgb-balanced,-.085,.085);
      vec3 closeUp = mix(center.rgb+.54*contrast,.51*balanced+.49*center.rgb,edge);
      vec3 rgb = mix(max(closeUp,vec3(0.)), .69*balanced+.31*center.rgb, farMix);
      vec3 c = clamp(grade(rgb,r),0.,1.);
      vec3 screen = mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
      // Неподвижный шум в пределах одного уровня яркости убирает полосы в небе.
      gl_FragColor = vec4(screen + (ign(gl_FragCoord.xy)-.5)/255.,1.);
    }`,
  );
  if (circuit) MX.m.defines.CIRCUIT = 1;
  let hasPreviousFrame = false;
  const lastEye = new THREE.Vector3();
  // После двух обменов HDR-буферов mb хранит прошлый кадр до прохода MB.
  function stage(render, swap = false) {
    const p = new Pass();
    p.render = render;
    p.needsSwap = swap;
    composer.addPass(p);
  }
  if (gtao) composer.addPass(gtao);
  else
    stage(() => {
      AO.go(renderer, ao);
      soften(bilateral, ao, ao2, ao, 1);
    });
  stage(() => {
    VO.go(renderer, vo);
    soften(gaussian, vo, vo2, vo, 2.6 / fogScale);
  });
  stage((r, target) => MX.go(r, target), true);
  stage((r, target) => MB.go(r, target), true);
  stage(() => {
    DN.go(renderer, B[0]);
    soften(gaussian, B[0], halo, B[0], 1.2);
    for (let i = 1; i < B.length; i++) {
      blur.t.value = B[i - 1].texture;
      blur.d.value.set(1 / B[i].width, 1 / B[i].height);
      spread.go(renderer, B[i]);
    }
  });
  stage(() => FN.go(renderer, null));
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
              0,
            );
            const p = wheel.position;
            MB.u.hubs.value[slot].set(p.x, p.y, p.z, (radius * 0.94) ** 2);
          }
        }
      }
    },
    resize(w, h) {
      hasPreviousFrame = false;
      W = w;
      H = h;
      hw = Math.ceil(w / 2);
      hh = Math.ceil(h / 2);
      px.value.set(1 / W, 1 / H);
      sc.setSize(W, H);
      composer.setSize(W, H);
      for (const rt of [ao, ao2, halo]) rt.setSize(hw, hh);
      for (const rt of [vo, vo2]) rt.setSize(Math.ceil(w / fogScale), Math.ceil(h / fogScale));
      B.forEach((rt, i) => rt.setSize(Math.ceil(w / (2 << i)), Math.ceil(h / (2 << i))));
    },
    draw(frameTime) {
      const continuous = frameTime > 0 && frameTime <= 0.075;
      const reuse = continuous && hasPreviousFrame && lastEye.distanceToSquared(cam.eye.value) < 144;
      MX.u.feedback.value = reuse ? Math.min(0.57, 0.013 / frameTime) : 0;
      MX.u.cover.value = projectCars(cam.VP.value, transforms.value, MX.u.bounds.value, circuit);
      composer.render();
      MX.u.pVP.value.copy(cam.VP.value);
      lastEye.copy(cam.eye.value);
      hasPreviousFrame = continuous;
    },
  };
}
