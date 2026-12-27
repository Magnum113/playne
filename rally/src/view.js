import * as THREE from 'three';
import * as W from './world.js';
import { loadCar, makeCar, place, spray } from './car.js';
import { createGhost } from './ghost.js';
import { chain } from './fx.js';
import { drivers, Z } from './plan.js';
import { gates } from './gates.js';
import { newCar } from './drive.js';

const { V, U, sm, LAKE } = W;

export async function createView(stage, progress) {
  const R = new THREE.WebGLRenderer({ canvas: stage, antialias: false, powerPreference: 'high-performance' });
  if (!R.extensions.has('EXT_color_buffer_float') && !R.extensions.has('EXT_color_buffer_half_float'))
    throw new Error('float framebuffer');
  R.toneMapping = THREE.NoToneMapping;
  R.outputColorSpace = THREE.LinearSRGBColorSpace;
  R.shadowMap.enabled = true;
  R.shadowMap.autoUpdate = false;
  R.shadowMap.type = THREE.PCFShadowMap;
  let FW = 1,
    FH = 1;
  const scene = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(50, 1, 0.15, 14000);
  const FX = chain(R, FW, FH);
  await progress(12, 'Снег и лёд');
  const textures = {
    tSnow: 'snow',
    tTrackN: 'track_n',
    tTrackM: 'track_m',
    tRockN: 'rock_n',
    tIce: 'ice',
    tMount: 'mount',
    tRockC: 'rock_c',
  };
  await Promise.all(
    Object.entries(textures).map(async ([key, file]) => {
      U[key].value = await W.tex(file + '.webp', key === 'tRockC');
    }),
  );
  const AZ = 0.37,
    EL = (11 * Math.PI) / 180,
    SUN = V(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL));
  U.sunD.value.copy(SUN);
  U.sunC.value.set(1.0, 0.58, 0.32).multiplyScalar(12);
  const { env } = await W.sky(scene, R, AZ);
  scene.environmentRotation.y = Math.atan2(-SUN.z, SUN.x);
  scene.environment = env;
  scene.environmentIntensity = 0.62;
  await progress(25, 'Трасса');
  const land = W.terrain(),
    ice = W.lake();
  scene.add(land, ice);
  await progress(48, 'Зимний лес');
  const trees = await W.forest(scene, SUN),
    stones = W.rocks(scene);
  await progress(62, 'Горный перевал');
  const peaks = await W.mountains(scene);
  W.farForest(trees, R, scene, 1);
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.68, 0.44), 17.5);
  sun.castShadow = true;
  const SMAP = 2048;
  sun.shadow.mapSize.set(SMAP, SMAP);
  {
    const c = sun.shadow.camera;
    c.left = -75;
    c.right = 75;
    c.bottom = -16;
    c.top = 28;
    c.near = 1;
    c.far = 520;
  }
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  const lampL = [0, 1].map(() => {
    const l = new THREE.SpotLight(new THREE.Color(1.0, 0.86, 0.66), 130, 95, 0.3, 0.6, 1.5);
    scene.add(l, l.target);
    return l;
  });
  await progress(76, 'Машины');
  const parts = await loadCar(),
    CARS = drivers.map(({ paint }, i) => makeCar(parts, paint, i));
  CARS.forEach((c) => scene.add(c.root));
  const dust = spray(scene);
  const ghost = createGhost(scene, parts, cam);

  await document.fonts.load('900 32px Rally', 'СТАРТ ФИНИШ');
  gates(scene);
  await progress(90, 'Освещение');
  const NC = CARS.length;
  const BACK = 8.2,
    UP = 2.7,
    AIM = 0.25;
  function camera(who, t) {
    const n = 12;
    let hx = 0,
      hz = 0,
      y = 0;
    for (let i = 0; i < n; i++) {
      const q = who(0, t - i * 0.035);
      hx += Math.sin(q.h + q.sl * 0.8);
      hz -= Math.cos(q.h + q.sl * 0.8);
      y += q.gy;
    }
    const l = Math.hypot(hx, hz);
    hx /= l;
    hz /= l;
    y /= n;
    const q = who(0, t),
      kick = sm(q.v, 48, 62),
      b = BACK + 0.5 * kick,
      ex = q.x - hx * b,
      ez = q.z - hz * b,
      s = -ez,
      gy = W.surf(ex - W.roadX(s), s),
      sh = (0.006 + 0.012 * kick) * (q.air > 0.05 ? 0.3 : 1),
      sx = (W.noise(t * 9, 3) - 0.5) * sh,
      sy = (W.noise(t * 11, 8) - 0.5) * sh;
    return {
      e: V(ex, Math.max(y * 0.65 + gy * 0.35 + UP, gy + 0.9), ez),
      l: V(q.x + hx * 9 + sx * 25, y * 0.7 + q.y * 0.3 + AIM + sy * 25, q.z + hz * 9),
      fov: 50 + 5 * kick,
      roll: -q.q * 0.25 - q.st * 0.1,
    };
  }
  // ---- the mirror: the same world from under the ice
  const RT = new THREE.WebGLRenderTarget(Math.ceil(FW * 0.5), Math.ceil(FH * 0.5), {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
    }),
    rc = new THREE.PerspectiveCamera();
  U.tRefl.value = RT.texture;
  rc.matrixAutoUpdate = false;
  const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1),
    pl = new THREE.Plane(),
    cp = new THREE.Vector4(),
    qv = new THREE.Vector4();
  function mirror() {
    const e = cam.position,
      f = cam.getWorldDirection(V(0, 0, 0)),
      up = V(0, 1, 0).applyQuaternion(cam.quaternion);
    rc.position.set(e.x, 2 * LAKE.y - e.y, e.z);
    rc.up.set(up.x, -up.y, up.z).multiplyScalar(-1);
    rc.matrixAutoUpdate = true;
    rc.lookAt(e.x + f.x, 2 * LAKE.y - (e.y + f.y), e.z + f.z);
    rc.near = cam.near;
    rc.far = cam.far;
    rc.updateMatrixWorld();
    rc.matrixWorldInverse.copy(rc.matrixWorld).invert();
    rc.projectionMatrix.copy(cam.projectionMatrix);
    U.RM.value.copy(BIAS).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    pl.setFromNormalAndCoplanarPoint(V(0, 1, 0), V(0, LAKE.y + 0.01, 0)).applyMatrix4(rc.matrixWorldInverse);
    cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const P = rc.projectionMatrix,
      E = P.elements;
    qv.set((Math.sign(cp.x) + E[8]) / E[0], (Math.sign(cp.y) + E[9]) / E[5], -1, (1 + E[10]) / E[14]);
    cp.multiplyScalar(2 / cp.dot(qv));
    E[2] = cp.x;
    E[6] = cp.y;
    E[10] = cp.z + 1;
    E[14] = cp.w;
    rc.projectionMatrixInverse.copy(P).invert();
    ice.visible = false;
    R.setRenderTarget(RT);
    R.setClearColor(0, 1);
    R.clear();
    R.render(scene, rc);
    ice.visible = true;
  }
  // the shadow picture moves in whole dots, so shadows do not crawl
  const sx = V(0, 1, 0).cross(SUN).normalize(),
    sy = SUN.clone().cross(sx).normalize(),
    snap = (p) => {
      const u = 150 / SMAP,
        v = 44 / SMAP,
        a = p.dot(sx),
        b = p.dot(sy);
      return p.addScaledVector(sx, Math.round(a / u) * u - a).addScaledVector(sy, Math.round(b / v) * v - b);
    };

  function resize(budget) {
    const ratio = Math.min(devicePixelRatio, Math.sqrt(budget / (innerWidth * innerHeight)));
    const w = Math.max(2, Math.round(innerWidth * ratio)),
      h = Math.max(2, Math.round(innerHeight * ratio));
    if (w === FW && h === FH) return;
    FW = w;
    FH = h;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    FX.resize(w, h);
    RT.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
  }
  function shot() {
    const s = -cam.position.z;
    ice.visible = s > LAKE.a - 330 && s < LAKE.b + 12;
    FX.cam.VP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    FX.cam.iVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    FX.AO.u.iVP.value.copy(cam.projectionMatrixInverse);
    FX.cam.eye.value.copy(cam.position);
    FX.fr.value = 1;
    R.shadowMap.needsUpdate = true;
    if (ice.visible) mirror();
    R.setRenderTarget(FX.sc);
    R.setClearColor(0, 1);
    R.render(scene, cam);
    if (sun.shadow.map) {
      FX.VO.u.hasS.value = 1;
      FX.VO.u.sh.value = sun.shadow.map.depthTexture;
      FX.VO.u.SM.value.copy(sun.shadow.matrix);
    }
    FX.draw();
  }

  function portrait(car) {
    const narrow = cam.aspect < 1.08;
    const angle = car.h + 0.71;
    const distance = narrow ? 5.2 : 5.45;
    const e = V(car.x - Math.sin(angle) * distance, car.y + 1.24, car.z + Math.cos(angle) * distance);
    const l = V(car.x, car.y + 0.82, car.z);
    const fov = THREE.MathUtils.radToDeg(
      2 *
        Math.atan(
          (narrow ? Math.max(0.455, cam.aspect * 0.68) : Math.max(0.77, cam.aspect * 0.398)) / cam.aspect,
        ),
    );
    return { e, l, fov: Math.max(28, fov), roll: 0 };
  }

  const fill = new THREE.PointLight(0xfff0d7, 0, 9);
  scene.add(fill);
  const hero = newCar(1010, 0, 0);
  function picture(who, t, dt, hits, menu = false, race) {
    fill.intensity = menu ? 46 : 0;
    fill.position.set(hero.x - 2.8, hero.y + 3.1, hero.z + 2.6);
    const pose = (tt) => {
      const playerZ = who(0, tt).z;
      for (let i = 0; i < NC; i++) {
        const p = who(i, tt);
        CARS[i].root.visible = (!menu || i === 0) && Math.abs(p.z - playerZ) < 390;
        place(CARS[i], p);
      }
      const c = menu ? portrait(hero) : camera(who, tt);
      cam.fov = menu
        ? c.fov
        : cam.aspect < 1
          ? Math.max(50, THREE.MathUtils.radToDeg(2 * Math.atan(0.272 / cam.aspect)))
          : c.fov * 0.86;
      cam.position.copy(c.e);
      cam.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
      cam.lookAt(c.l);
      cam.updateProjectionMatrix();
      if (menu) {
        cam.projectionMatrix.elements[8] = cam.aspect < 1.08 ? 0.1 : -0.34;
        cam.projectionMatrix.elements[9] = cam.aspect < 1.08 ? 0.04 : 0.11;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      cam.updateMatrixWorld();
    };
    pose(t - dt);
    FX.cam.pVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    CARS.forEach((c, i) => FX.MB.u.cwp.value[i].copy(c.root.matrix));
    pose(t);
    ghost(race);
    FX.MB.u.amt.value = (0.5 * (1 / 60)) / dt;
    CARS.forEach((r, i) => U.cars.value[i].copy(r.root.matrix).invert());
    U.time.value = t;
    const c = cam.position,
      me = who(0, t),
      s = -me.z,
      dk = W.zone(s + 4, Z.dark, 24);
    U.night.value = dk;
    trees.near(c.z, 95);
    land.lod(c.z);
    stones.near(c.z, 60);
    peaks.position.set(120, 0.006 * s, -300 - 0.82 * s);
    sun.target.position.copy(snap(V(c.x, me.gy, c.z - 42)));
    sun.position.copy(sun.target.position).addScaledVector(SUN, 330);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    const lp = FX.lamps.lp.value,
      ld = FX.lamps.ld.value;
    let j = 0;
    CARS.forEach((r, i) => {
      for (const e of [1, -1]) {
        const m = r.root.matrix,
          o = V(e * 0.6, 0.62, -1.98).applyMatrix4(m),
          d = V(e * 0.115, -0.022, -1).transformDirection(m);
        lp[j].set(
          o.x,
          o.y,
          o.z,
          (menu && i ? 0 : i ? 1.5 * THREE.MathUtils.smoothstep(c.z - o.z, 0, 7) : 3.0) * (1 + 0.8 * dk),
        );
        ld[j].set(d.x, d.y, d.z, 0.972);
        j++;
        if (!i) {
          const l = lampL[e > 0 ? 0 : 1];
          l.intensity = 130 * (1 + 2.2 * dk);
          l.position.copy(o);
          l.target.position.copy(o).addScaledVector(d, 20);
          l.target.updateMatrixWorld();
          if (e > 0) {
            dust.m.uniforms.lampP.value.copy(o);
            dust.m.uniforms.lampD.value.copy(d);
          }
        }
      }
    });
    FX.VO.u.gy.value = me.gy;
    FX.VO.u.dk0.value = Z.dark[0];
    FX.VO.u.dk1.value = Z.dark[1];
    FX.MX.u.me.value.set(me.x, me.gy, me.z);
    FX.FN.u.seed.value = Math.round(t * 60) % 997;
    dust.o.visible = !menu;
    dust.m.uniforms.dim.value = 1 - 0.62 * dk;
    dust.m.uniforms.lampK.value = 2.2 * dk;
    if (!menu) dust.set(who, NC, t, cam.position, 0.32, hits);
    FX.FN.u.ex.value = 0.285 * (1 + 0.85 * dk);
    shot();
  }
  return {
    menu() {
      resize(2400000);
      picture(() => hero, 0, 1 / 60, [], true);
    },
    render(race, dt, budget) {
      resize(budget);
      picture(race.sample, race.time, Math.max(1 / 120, dt), race.hits, false, race);
    },
  };
}
