import * as THREE from 'three';
import { battle } from './mode.js';
import { battleView, frameGarage } from './battle-view.js';
import * as W from './world.js';
import { loadCar, makeCar, place, spray } from './car.js';
import { createGhost } from './ghost.js';
import { graphics } from './graphics.js';
import { finishCamera } from './finish-shot.js';
import { planarReflection } from './reflection.js';
import { trackLight } from './track-light.js';
import { gridModel, createVehicle, library } from './models.js';
import { damageEffects } from './wreckage.js';
import { drivers, Z } from './plan.js';
import { gates } from './gates.js';
import { newCar } from './drive.js';

const { V, U, sm, LAKE } = W;

export async function createView(stage, progress) {
  const { R, FX, scene, cam, resize, shot, effects, prepareEffects } = graphics(stage);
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
  const [light] = await Promise.all([
    trackLight('snow', W.LEN, (s) => W.V(W.roadX(s), W.surf(0, s), -s)),
    ...Object.entries(textures).map(async ([key, file]) => {
      const map = await W.tex(file + '.webp', key === 'tRockC');
      // Both terrain normals keep their original texel density in RG8.
      // mountains() reads the snow mask from the unmodified image first.
      if (key === 'tTrackN' || key === 'tMount') map.format = THREE.RGFormat;
      U[key].value = map;
    }),
  ]);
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
  const visible = W.visibility();
  const trees = await W.forest(scene),
    stones = W.rocks(effects);
  await progress(62, 'Горный перевал');
  const peaks = await W.mountains(scene);
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.68, 0.44), 17.5);
  sun.castShadow = true;
  const mobile = matchMedia('(pointer:coarse)').matches;
  const SMAP = Math.min(2048, R.capabilities.maxTextureSize);
  // A low sun stretches shadows across the snow. Keep extra samples vertically.
  sun.shadow.mapSize.set(SMAP, mobile ? 1024 : 1536);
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
  const [parts, damage, reduced] = await Promise.all([
    loadCar(),
    damageEffects(effects, true),
    library('rally-lod.glb').catch(() => []),
  ]);
  const distant = new Map(reduced.map(({ name, meshes }) => [name, meshes[0].geometry]));
  const CARS = drivers.map(({ paint }, i) => makeCar(parts, paint, i, null, i ? distant : null));
  CARS.forEach((c) => scene.add(c.root));
  const original = [...CARS];
  const dust = spray(scene);
  const ghost = createGhost(scene, parts, cam);
  const combat = battle ? battleView(effects, cam) : null;

  await document.fonts.load('900 32px Rally', 'СТАРТ ФИНИШ');
  gates(scene);
  await progress(90, 'Освещение');
  const NC = CARS.length;
  const BACK = battle ? 8.94 : 8.2,
    UP = battle ? 4.06 : 2.7,
    AIM = battle ? 0.61 : 0.25;
  const path = { h: 0, sl: 0, forward: 0, gy: 0 };
  function camera(who, t) {
    const n = 12;
    let hx = 0,
      hz = 0,
      y = 0;
    for (let i = 0; i < n; i++) {
      const q = who(0, t - i * 0.035, path);
      const direction = q.h + q.sl * 0.8 * W.sm(q.forward ?? q.v, 2, 11);
      hx += Math.sin(direction);
      hz -= Math.cos(direction);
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
  const reflection = planarReflection(R, scene, cam, ice);
  const { draw: mirror, target: RT, planePoint } = reflection;
  planePoint.y = LAKE.y;
  // The reflection target is half-size, blurred and viewed at grazing angles.
  // Lower only the reflected terrain mesh, never its on-screen counterpart.
  function lakeMirror() {
    land.lod(cam.position.z, true);
    try {
      mirror();
    } finally {
      land.lod(cam.position.z);
    }
  }
  // the shadow picture moves in whole dots, so shadows do not crawl
  const sx = V(0, 1, 0).cross(SUN).normalize(),
    sy = SUN.clone().cross(sx).normalize(),
    snap = (p) => {
      const u = 150 / SMAP,
        v = 44 / sun.shadow.mapSize.y,
        a = p.dot(sx),
        b = p.dot(sy);
      return p.addScaledVector(sx, Math.round(a / u) * u - a).addScaledVector(sy, Math.round(b / v) * v - b);
    };

  function portrait(car) {
    const narrow = cam.aspect < 1.08;
    const angle = car.h + 0.71;
    const distance = battle ? (CARS[0]?.vehicle === 10 ? 7.56 : 6.65) : narrow ? 5.2 : 5.45;
    const e = V(
      car.x - Math.sin(angle) * distance,
      car.y + (battle ? 1.94 : 1.24),
      car.z + Math.cos(angle) * distance,
    );
    const l = V(car.x, car.y + (battle ? 1.15 : 0.82), car.z);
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
  function picture(who, t, frameTime, hits, menu = false, race) {
    const dt = Math.max(1 / 120, frameTime);
    damage(race, CARS);
    fill.intensity = menu ? 46 : 0;
    fill.position.set(hero.x - 2.8, hero.y + 3.1, hero.z + 2.6);
    const film = race?.shot;
    const pose = (tt, previous = false) => {
      const playerZ = who(0, tt).z;
      for (let i = 0; i < NC; i++) {
        const p = who(i, tt);
        CARS[i].root.visible = (!i || (!menu && race.times[i] === null)) && Math.abs(p.z - playerZ) < 390;
        place(CARS[i], p);
        if (!previous && CARS[i].root.visible) light?.(CARS[i], -p.z);
        combat?.pose(CARS[i], i, race, tt);
      }
      if (film) {
        finishCamera(cam, who(0, tt), race, previous);
        cam.updateMatrixWorld();
        return;
      }
      const c = menu ? portrait(hero) : camera(who, tt);
      cam.fov = menu
        ? c.fov
        : cam.aspect < 1
          ? Math.max(50, THREE.MathUtils.radToDeg(2 * Math.atan(0.272 / cam.aspect)))
          : c.fov * (battle ? 0.956 : 0.86);
      cam.position.copy(c.e);
      cam.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
      cam.lookAt(c.l);
      cam.updateProjectionMatrix();
      if (battle && !menu && cam.aspect > 1) {
        cam.projectionMatrix.elements[9] = -0.092;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      if (menu && battle) frameGarage(cam, CARS[0]?.vehicle || 0, hero, 1.15);
      else if (menu) {
        cam.projectionMatrix.elements[8] = cam.aspect < 1.08 ? 0.1 : -0.34;
        cam.projectionMatrix.elements[9] = cam.aspect < 1.08 ? 0.04 : 0.11;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      cam.updateMatrixWorld();
    };
    pose(film?.previousTime ?? t - dt, true);
    FX.cam.pVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    FX.wheelMotion(CARS);
    pose(t);
    damage.discs(CARS, cam);
    for (let i = 1; i < CARS.length; i++) CARS[i].detail?.(cam.position, mobile ? 17 : 22);
    if (film) {
      fill.intensity = 42;
      fill.position.copy(cam.position).lerp(race.cars[0], 0.36);
      fill.position.y += 1.45;
    }
    combat?.frame(race, CARS, fill, t);
    FX.wheelMotion(CARS, dt);
    ghost(race);
    FX.MB.u.amt.value = (0.5 * (1 / 60)) / Math.max(0.001, dt);
    CARS.forEach((r, i) => U.cars.value[i].copy(r.root.matrix).invert());
    U.time.value = t;
    const c = cam.position,
      me = who(0, t),
      s = -me.z,
      dk = W.zone(s + 4, Z.dark, 24);
    U.night.value = dk;
    ice.visible = -c.z > LAKE.a - 330 && -c.z < LAKE.b + 12;
    U.iceMix.value = ice.visible ? W.sm(-c.z, LAKE.a - 165, LAKE.a - 106) : 0;
    visible.update(cam, U.iceMix.value > 0);
    trees.near(c, 95, visible, mobile);
    land.lod(c.z);
    stones.near(c, visible);
    peaks.position.set(120, 0.006 * s, -300 - 0.82 * s);
    peaks.focus?.(visible);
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
    dust.o.visible = !menu;
    dust.m.uniforms.dim.value = 1 - 0.62 * dk;
    dust.m.uniforms.lampK.value = 2.2 * dk;
    if (!menu) dust.set(who, NC, t, cam.position, 0.32, hits, race.grid, visible.includes);
    FX.FN.u.ex.value = 0.285 * (1 + 0.85 * dk);
    shot(sun, U.iceMix.value > 0 ? lakeMirror : undefined, menu || film ? 0 : frameTime);
  }
  return {
    warm: () => prepareEffects(damage.prepare(CARS), reflection, [ice]),
    async select(id, lineup = [id]) {
      const models = await Promise.all(lineup.map((key, i) => (key ? gridModel(key, i) : null)));
      models.forEach((model, i) => {
        const current = CARS[i];
        if ((current.vehicle || 0) === lineup[i]) return;
        const next = model ? createVehicle(model, null, true) : original[i];
        scene.remove(current.root);
        current.release?.();
        CARS[i] = next;
        if (next.bounds) FX.MX.u.bounds.value[i].copy(next.bounds);
        else FX.MX.u.bounds.value[i].set(1, 2.12);
        scene.add(next.root);
      });
    },
    menu() {
      resize(mobile ? 1200000 : 2400000, RT);
      picture(() => hero, 0, 1 / 60, [], true);
    },
    render(race, dt, budget) {
      resize(budget, RT);
      picture(race.sample, race.shot?.time ?? race.time, dt, race.hits, false, race);
    },
  };
}
