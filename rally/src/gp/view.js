import * as THREE from 'three';
import { venues } from './venues.js';
import { nightSky, lightsAtNight } from './districts.js';
import { graphics } from '../graphics.js';
import { trackLight } from '../track-light.js';
import { evening, harbor } from '../harbor.js';
import { createVehicle, gridModel, library } from '../models.js';
import { brakeSet } from '../brakes.js';
import { V, U } from '../world.js';
import { resolution } from '../resolution.js';
import { loadCars, createCar, warmTyres, hubs as hubPositions } from './cars.js';
import { NOSE_OFF, NOSE_ON, pitMotion } from './pit.js';
import { raceMarkers } from './markers.js';
import { makeTrack } from './scenery.js';
import { brakeLine, debris, rain, reflections, rolling } from './effects.js';
import { clamp, ease, mix, angle, sample, port, types } from './spec.js';
import { equipment, roadEquipment, paddock, poseGT } from './paddock.js';

const direction = (v, h, across, up, forward) =>
  v.set(Math.cos(h) * across + Math.sin(h) * forward, up, Math.sin(h) * across - Math.cos(h) * forward);
const mobile = matchMedia('(pointer:coarse)').matches;

async function buildVehicle(c, low = false, ghost = false) {
  let object;
  if (c.single) {
    await loadCars();
    object = createCar(c.vehicle - 11, { number: c.number, tyre: c.tyre, low });
  } else {
    await roadEquipment();
    object = createVehicle(await gridModel(c.vehicle, low));
  }
  object.id = c.vehicle;
  const tinted = new Set();
  object.root.traverse((o) => {
    if (!o.isMesh) return;
    if (ghost) {
      o.castShadow = false;
      if (tinted.has(o.material)) return;
      if (o.material.transparent && o.material.depthWrite === false) {
        o.visible = false;
        return;
      }
      tinted.add(o.material);
      o.material.transparent = true;
      o.material.opacity = 0.35;
      o.material.depthWrite = false;
      const prepare = o.material.onBeforeCompile;
      const key = o.material.customProgramCacheKey();
      o.material.customProgramCacheKey = () => key + '-duel';
      o.material.onBeforeCompile = function (shader, renderer) {
        prepare.call(this, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          float line=.5+.5*cos(gl_FragCoord.y*2.15);
          outgoingLight=mix(outgoingLight*.34,vec3(.11,.88,1.22),.57+.17*line);
          #include <opaque_fragment>
        `,
        );
      };
    }
  });
  object.remove = () => {
    object.root.removeFromParent();
    object.dispose?.();
    object.release?.();
  };
  return object;
}

function applyPose(car, c, p, t, weather, menu = false) {
  if (!c.single) {
    poseGT(car, c, p);
    return;
  }
  const service = c.pitting?.phase === 'stop' ? pitMotion(c.pitting) : null;
  const up = service?.lift ?? 0;
  const repair = service?.repair ?? 0;
  const rumble = c.rumble ?? 0;
  car.root.position.set(p.x, p.y + 0.014 + up + rumble, p.z);
  car.root.rotation.set(Math.atan(p.grade) * Math.cos(c.yaw), -p.h - c.yaw, 0, 'YXZ');
  car.root.updateMatrix();
  car.update({
    distance: c.distance,
    steer: menu ? -0.07 : c.steerAngle,
    tyre: c.tyre,
    front: repair >= NOSE_ON ? 0 : c.front,
    changeNose: repair >= NOSE_OFF && repair < NOSE_ON,
    rear: c.rear,
    wheel: c.wheel,
    service: c.service,
    aero: c.aero,
    flap: c.flap,
    roll: c.lat * 0.00077,
    pitch: c.acc * 0.00062,
    wear: c.service >= 0.57 ? 0 : c.wear,
    wet: weather,
    grime: car.coat.state.dust,
    brake: weather > 0.16 && Math.sin(t * 21) > 0.1 ? 1 : c.brake,
  });
}

function motion(FX, car, c, idx, dt) {
  const { hubs, spin, cars } = FX.MB.u;
  cars.value[idx].copy(car.root.matrix).invert();
  for (let i = 0; i < 4; i++) {
    const slot = idx * 4 + i;
    let yaw, radius;
    if (c.single) {
      const pos = hubPositions[i];
      yaw = i < 2 ? -c.steerAngle : 0;
      radius = pos[1];
      // На слике вращается рисунок боковины, а блик на протекторе остаётся
      // на месте. Ограничиваем дугу диском и надписями на внешней стороне.
      hubs.value[slot].set(...pos, (radius * 0.94) ** 2);
    } else {
      const wheel = car.wheels.find((w) => +!!(w.position.x > 0) + 2 * (w.position.z > 0) === i);
      if (!wheel) continue;
      yaw = wheel.rotation.y;
      radius = wheel.userData.radius;
      hubs.value[slot].set(wheel.position.x, wheel.position.y, wheel.position.z, radius * radius);
    }
    spin.value[slot].set(
      Math.cos(yaw),
      Math.sin(yaw),
      dt ? clamp((-c.v * 0.011) / radius, -2.35, 2.35) : 0,
      c.single ? Math.sign(hubPositions[i][0]) : 0,
    );
  }
  if (c.single) FX.MX.u.bounds.value[idx].set(1.03, 2.74);
  else FX.MX.u.bounds.value[idx].copy(car.bounds);
}

// Project only named Playne opponents and the explicitly selected ghost.
// The nearest names have priority. There are no DOM size reads per frame.
function captions(camera) {
  const ghostLabel = document.getElementById('ghostTag');
  if (!ghostLabel) return () => {};
  const nodes = [],
    point = new THREE.Vector3(),
    used = [];
  const tagAt = (slot, team) => {
    if (!nodes[slot]) {
      const node = document.createElement('span');
      node.className = 'rivalTag';
      node.hidden = true;
      ghostLabel.parentElement.append(node);
      nodes[slot] = node;
    }
    nodes[slot].style.setProperty('--paint', team?.color || '#bc9cfa');
    return nodes[slot];
  };
  return (r, models, ghost) => {
    const compact = mobile || innerWidth <= 760;
    const maxTags = compact ? 2 : 4,
      width = compact ? 82 : 106;
    used.length = 0;
    function put(node, model, name, w) {
      if (!model?.root.visible || !name || used.length >= maxTags) return;
      point.copy(model.root.position);
      point.y += 1.67;
      point.project(camera);
      if (point.z > 1 || point.z < 0 || Math.abs(point.x) > 1 || Math.abs(point.y) > 0.68) return;
      const x = clamp(((point.x + 1) * innerWidth) / 2, w / 2 + 6, innerWidth - w / 2 - 6);
      const y = ((1 - point.y) * innerHeight) / 2;
      if (y < Math.min(innerHeight * 0.35, 140) || y > innerHeight * 0.72) return;
      if (used.some((p) => Math.abs(p.y - y) < (compact ? 23 : 27) && Math.abs(p.x - x) < (p.w + w) / 2 + 4))
        return;
      used.push({ x, y, w });
      const label = node === ghostLabel ? node.querySelector('span') : node;
      if (label.textContent !== name) label.textContent = name;
      node.style.maxWidth = w + 'px';
      node.style.transform =
        'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%, -100%)';
      node.hidden = false;
    }
    ghostLabel.hidden = true;
    for (const node of nodes) node.hidden = true;
    if (!r || r.me.pitting?.phase === 'stop') return;
    if (ghost) put(ghostLabel, ghost, r.ghost?.name, Math.min(innerWidth * 0.32, compact ? 122 : 204));
    for (let i = r.order.length - 1, slot = 0; i >= 0 && used.length < maxTags; i--) {
      const c = r.order[i];
      if (!c.recorded || c.s < r.me.s - 1 || c.s > r.me.s + (compact ? 55 : 82) || c.dnf) continue;
      put(tagAt(slot++, c.team), models[c.id], c.name, width);
    }
  };
}

export async function makeView(stage, initial, progress) {
  const track = initial.track,
    city = track === port;
  const { R, FX, scene, cam, resize, shot, effects, prepareEffects } = graphics(
    stage,
    city ? true : 'circuit',
  );
  const budget = resolution(mobile);
  const tags = captions(cam);
  const night = venues[track.key]?.night;
  const dir = (night ? V(-0.397, 1, -0.28) : V(0.295, Math.tan((13 * Math.PI) / 180), -0.955)).normalize();
  U.sunD.value.copy(dir);
  U.sunC.value.set(9.4, 5.9, 3.8);
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.7, 0.46), 10.7);
  const sky = new THREE.HemisphereLight(0xfffbff, 0xa1adba, 0.84);
  const fill = new THREE.PointLight(0xfff5e1, 0, 13);
  sun.castShadow = true;
  const texels = Math.min(R.capabilities.maxTextureSize, mobile ? 2048 : 4096);
  // Coverage is 150 × 56 m. Match the map aspect to the shadow camera:
  // 4096 × 1536 on desktop, with the same useful detail on both axes.
  sun.shadow.mapSize.set(texels, Math.ceil((texels * 3) / 8));
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 28, bottom: -28, near: 1, far: 460 });
  sun.shadow.camera.updateProjectionMatrix();
  Object.assign(sun.shadow, { bias: -0.000135, normalBias: 0.032, radius: 2 });
  const sx = V(0, 1, 0).cross(dir).normalize(),
    sy = dir.clone().cross(sx).normalize();
  scene.add(sun, sun.target, sky, fill);
  const lamps = night ? lightsAtNight(scene, track) : null;
  if (night) {
    sun.color.set(0xd0e3ff);
    sky.color.set(0x9caef8);
    sky.groundColor.set(0x765996);
    fill.color.set(0xecfaff);
  }
  cam.far = 2400;
  cam.near = 0.102;
  await progress(14, track.name);
  const [world, parts, light, discs] = await Promise.all([
    city
      ? harbor(scene, R, FX, effects)
      : makeTrack(scene, track, { mobile, team: Math.max(0, initial.me.vehicle - 11) }),
    equipment(),
    trackLight(track.key, track.length, (s) => sample(track, s), night),
    brakeSet(effects, library),
    !city && evening(scene, R, night ? nightSky : true),
    initial.me.single && loadCars(),
  ]);
  if (!city) {
    scene.fog.density = 0.0029;
    scene.environmentIntensity = 0.94;
  }
  await progress(62, 'Свет и отражения');
  const reflection = reflections(R, scene, cam, track, world);
  light?.pavement(world.roadMaterial);
  const wheels = rolling(effects, track, world, mobile);
  const particles = debris(effects, track, parts);
  const drops = rain(effects, mobile);
  const guidance = brakeLine(effects, track);
  const markers = raceMarkers(effects, track);
  const beams = [-1, 1].map(() => {
    const light = new THREE.SpotLight(0xffe6c6, 0, 63, 0.26, 0.56, 1.56);
    scene.add(light, light.target);
    return light;
  });
  let models = [],
    current = null,
    shake = 0,
    pit = null,
    ghost = null,
    lastS = NaN,
    lastTime = 0;
  const temp = V(0, 0, 0),
    aim = V(0, 0, 0),
    target = V(0, 0, 0),
    tmp = V(0, 0, 0);
  const previous = new THREE.Matrix4();
  const lastCam = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const off = new THREE.Matrix4().makeTranslation(0, 999, 0);
  let generation = 0,
    viewAngle = 0;
  const lampsAt = V(0, 0, 0),
    lightDir = V(0, 0, 0);
  function headlamps(car, slot, on, wet) {
    for (let i = 0; i < 2; i++) {
      const index = slot * 2 + i;
      const pos = FX.lamps.lp.value[index],
        direction = FX.lamps.ld.value[index];
      if (!on) {
        pos.w = 0;
        if (!slot) beams[i].intensity = 0;
        continue;
      }
      lampsAt.set((i ? 1 : -1) * 0.65, 0.53, -2.05).applyMatrix4(car.root.matrix);
      lightDir.set((i ? 1 : -1) * 0.07, -0.052, -1).transformDirection(car.root.matrix);
      pos.set(lampsAt.x, lampsAt.y, lampsAt.z, 78 + wet * 82);
      direction.set(lightDir.x, lightDir.y, lightDir.z, 0.975);
      if (!slot) {
        beams[i].position.copy(lampsAt);
        beams[i].intensity = 124 + wet * 46;
        beams[i].target.position.copy(lampsAt).addScaledVector(lightDir, 20);
      }
    }
  }
  async function select(r, menu = false) {
    const id = ++generation;
    const lineup = menu ? [r.me] : r.cars;
    const compiled = await Promise.all(
      lineup.map((c, i) => (models[i]?.id === c.vehicle ? models[i] : buildVehicle(c, i > 0))),
    );
    if (id !== generation) {
      for (const m of compiled) if (!models.includes(m)) m.remove();
      return false;
    }
    for (const m of models) if (!compiled.includes(m)) m.remove();
    models = compiled;
    for (const m of models) if (!m.root.parent) scene.add(m.root);
    if (ghost) {
      ghost.remove();
      ghost = null;
    }
    if (r.ghost && !menu) {
      ghost = await buildVehicle(r.ghost.car, false, true);
      scene.add(ghost.root);
    }
    if (r.formula && current?.me.vehicle !== r.me.vehicle) {
      pit?.dispose();
      pit = null;
    }
    if (!menu && r.formula && !pit) {
      pit = await paddock(effects, track, r.me.team, models[0]);
      // Compile exactly the paint and glass used on deployment. Attaching
      // the probes on the first crash would invalidate both warmed shaders.
      light?.(pit.pace, r.me.s, r.water);
      warmTyres(R, types);
    }
    world.setTeam?.(Math.max(0, r.me.vehicle - 11));
    for (const model of models) model.coat?.state.reset();
    current = r;
    lastTime = shake = 0;
    lastS = NaN;
    viewAngle = 0;
    budget.reset();
    return true;
  }
  const position = (p, h, x, y, z) => direction(temp, h, x, y, z).add(p);
  function camera(p, c, dt, menu, film, t) {
    const width = innerWidth,
      height = innerHeight;
    const ratio = width / height;
    if (menu) {
      const horizontal = ratio >= 1.08,
        tight = horizontal && height < 560;
      const x = horizontal ? (tight ? 0.742 : 0.716) : 0.551;
      const y = horizontal ? 0.54 : height < 650 ? 0.432 : 0.453;
      const extent = horizontal ? (ratio < 1.38 ? 0.55 : 0.532) : 0.967;
      const f = clamp(
        (2 * Math.atan((c.single ? 5.83 : 5.09) / (2 * 7.9 * extent * ratio)) * 180) / Math.PI,
        19,
        88,
      );
      const zoom = horizontal && ratio > 2.13 ? ratio / 2.13 : 1;
      const spin = viewAngle + 0.92;
      cam.position.copy(
        position(p, p.h, -Math.sin(spin) * 7.9 * zoom, 1.87 * zoom, Math.cos(spin) * 7.9 * zoom),
      );
      aim.set(p.x, p.y + (c.single ? 0.49 : 0.66), p.z);
      cam.fov = f;
      cam.setViewOffset(width, height, width * (0.5 - x), height * (0.5 - y), width, height);
      cam.lookAt(aim);
    } else {
      if (cam.view?.enabled) cam.clearViewOffset();
      cam.aspect = ratio;
      const fast = ease(c.v, 49.17, 89);
      const narrow = ease(1 / ratio, 0.94, 2.1);
      const h = p.h + c.yaw;
      if (film) {
        const f = clamp(film.time / 4.5);
        const pass = ease(f, 0.06, 0.58);
        const wide = mix(1, 0.78, ease(f, 0.55, 1));
        const x = -Math.sin(Math.PI * pass) * 4.5 + mix(0.15, 1.5, pass);
        cam.position.copy(
          position(p, h, x + 1.12 * pass, mix(1.95, 0.72, pass) + narrow * 0.42, mix(-6.5, 5.9, pass) * wide),
        );
        aim.copy(p);
        aim.y += 0.53;
        cam.fov = 52 + 9 * narrow;
        if (!narrow) cam.setViewOffset(width, height, -0.104 * width, 0, width, height);
        cam.lookAt(aim);
      } else {
        const height = (c.single ? 1.63 : 1.94) + 0.36 * narrow + 0.12 * fast;
        const back = (c.single ? 6.76 : 6.25) + 0.53 * fast + 1.55 * narrow;
        const rot = p.h + angle(c.yaw) * 0.82;
        cam.position.copy(position(p, rot, 0, height - p.grade * back, -back));
        const next = sample(track, c.s + 11, c.d);
        aim.copy(position(p, h, 0, 0.62 + mix(p.grade * 10, clamp(next.y - p.y, -2.1, 2.1), 0.72), 10));
        const rumble = shake + Math.abs(c.rumble || 0);
        if (rumble) {
          cam.position.y += Math.sin(t * 69) * rumble;
          cam.position.x += Math.cos(t * 97) * rumble * 0.8;
        }
        cam.fov = (c.single ? 50 : 52) + 5 * fast + 9 * narrow;
        // Blend into an elevated pit-wall view during the final approach.
        // On a phone, look along the car so both jacks remain in frame.
        const pit = c.pitting;
        if (pit && Math.abs(pit.box - c.s) < 22) {
          const gap = pit.box - c.s;
          const enter = ease(gap, 22, 0.45) * ease(gap, -19, -0.3);
          const f = pit.phase === 'stop' ? ease(pit.time, 0, pit.pen + pit.duration) : +(pit.phase === 'out');
          const side = -track.pitSide * mix(5.25 + 0.12 * f, 0.98, narrow);
          const back = mix(4.75 - 1.67 * f, 9.18, narrow);
          const up = mix(4.12 + 0.49 * f, 6.1, narrow);
          const wide = ease(ratio, 1.15, 1.8);
          aim.lerp(cam.position, 0.59);
          cam.position.lerp(position(p, p.h, side, up, -back), enter);
          // Keep the focus close to the car as the lens orbits.
          aim.lerp(position(p, p.h, 0, 0.32, 0.03), 1 - (1 - enter) ** 2);
          cam.fov = mix(cam.fov, mix(72 - 16 * wide, 69, narrow), enter);
        }
        cam.lookAt(aim);
        cam.rotateZ(0.00046 * c.lat + rumble * Math.sin(t * 29) * 0.031);
      }
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
  let wetReflection;
  const seesSpray = (bounds) => frustum.intersectsSphere(bounds) || wetReflection?.intersectsSphere(bounds);
  function picture(r, dt = 0, menu = false, film = null) {
    if (!models.length) return;
    resize(menu ? (mobile ? 960000 : 2300000) : budget.pixels, reflection.target);
    const c = r.me,
      t = r.time + (film?.time || 0);
    const water = r.water;
    const s = menu ? -12 : c.s;
    const player = sample(track, s, menu ? 0 : c.d);
    const skipMotion = !dt || !Number.isFinite(lastS) || Math.abs(lastS - s) > 12 || t < lastTime;
    lastS = s;
    lastTime = t;
    U.time.value = t;
    sun.intensity = 10.4 - 8.3 * water;
    U.sunC.value.set(9.44, 6.12, 3.45).multiplyScalar(1 - 0.8 * water);
    scene.fog.color.setRGB(0.86 - water * 0.39, 0.89 - water * 0.32, 1.03 - water * 0.27);
    scene.fog.density = (city ? 0.0042 : 0.00268) + water * 0.0046;
    scene.backgroundIntensity = 1.05 - 0.62 * water;
    scene.environmentIntensity = 0.88 - 0.22 * water;
    sky.intensity = 0.59 + 0.59 * water;
    fill.intensity = menu ? 33 : film ? 14 : 0;
    if (night) {
      sun.intensity = 2.61 - 0.84 * water;
      U.sunC.value.set(0.31, 0.44, 0.69);
      scene.fog.color.setRGB(0.043 + 0.046 * water, 0.055 + 0.054 * water, 0.126 + 0.086 * water);
      scene.fog.density = 0.00254 + water * 0.00268;
      scene.backgroundIntensity = 1.04 - 0.19 * water;
      scene.environmentIntensity = 2.44;
      sky.intensity = 0.93 + water * 0.27;
      fill.intensity = menu ? 54 : film ? 32 : 4;
      lamps(s);
    }
    for (let i = 0; i < FX.MB.u.cars.value.length; i++) FX.MB.u.cars.value[i].copy(off);
    for (let i = 0; i < models.length; i++) {
      const car = models[i],
        state = r.cars[i];
      const p = i === 0 ? player : sample(track, state.s, state.d);
      const tooFar = tmp.set(p.x, p.y, p.z).distanceToSquared(player) > (mobile ? 184 : 265) ** 2;
      car.root.visible = i === 0 || (!state.finish && !tooFar && (!state.dnf || r.time - state.outAt < 10));
      if (!car.root.visible) {
        if (i < 4) headlamps(car, i, false, water);
        continue;
      }
      previous.copy(car.root.matrix);
      // Suspension travel over serrated kerbs. Keep tyre contact in the shader.
      state.rumble =
        (menu || state.pitting ? 0 : 1) *
        0.021 *
        ease(state.v, 5, 52) *
        (1 - ease(Math.abs(Math.abs(state.d) - track.width * 0.5 - 0.52), 0.4, 0.74)) *
        Math.abs(Math.sin(state.s * 7));
      applyPose(car, state, p, t, water, menu);
      car.detail?.(cam.position, mobile ? 21 : 29);
      light?.(car, i ? state.s : s, water);
      FX.MB.u.cwp.value[i].copy(skipMotion ? car.root.matrix : previous);
      motion(FX, car, state, i, skipMotion ? 0 : dt);
      if (i < 4) headlamps(car, i, !state.single, water);
    }
    for (let i = models.length; i < 4; i++) headlamps(null, i, false, 0);
    if (ghost) {
      const pose = r.ghost.at(t);
      const competitor = Object.assign(r.ghost.car, pose, { distance: pose.s });
      // Separate overlapping silhouettes without changing replay coordinates.
      const overlap =
        (1 - ease(Math.abs(pose.s - c.s), 1, 4.6)) * (1 - ease(Math.abs(pose.d - c.d), 0.14, 1.98));
      if (!ghost.side || overlap < 0.01) ghost.side = pose.d < 0 ? 1 : -1;
      const p = sample(track, pose.s, pose.d + ghost.side * overlap * (mobile ? 1.84 : 2.22));
      ghost.root.visible = !menu && !film && t < r.ghost.ms / 1000;
      if (ghost.root.visible) applyPose(ghost, competitor, p, t, water);
    }
    if (pit) {
      const paceCut = skipMotion || !pit.pace.root.visible;
      previous.copy(pit.pace.root.matrix);
      pit.update(menu ? null : r);
      if (!menu && r.sc && pit.pace.root.visible) {
        light?.(pit.pace, r.sc.s, water);
        FX.MB.u.cwp.value[11].copy(paceCut ? pit.pace.root.matrix : previous);
        motion(FX, pit.pace, { single: false, v: r.sc.v }, 11, paceCut ? 0 : dt);
      }
    }
    camera(player, c, dt, menu, film, t);
    fill.position.copy(cam.position).lerp(player, 0.58);
    fill.position.y += 2;
    const point = sample(track, s + (menu ? 0 : 27));
    target.set(point.x, point.y + 2, point.z);
    // Snap to actual texels on both axes of the rectangular shadow map.
    const u = 150 / sun.shadow.mapSize.x,
      v = 56 / sun.shadow.mapSize.y,
      a = target.dot(sx),
      b = target.dot(sy);
    target.addScaledVector(sx, Math.round(a / u) * u - a).addScaledVector(sy, Math.round(b / v) * v - b);
    sun.target.position.copy(target);
    sun.position.copy(target).addScaledVector(dir, 213);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    FX.FN.u.ex.value = (menu ? 0.87 : 0.815) * (1 + water * 0.14) * (night ? 1.09 : 1);
    FX.MB.u.amt.value = menu || skipMotion ? 0 : 0.0069 / Math.max(0.001, dt);
    FX.VO.u.gy.value = player.y;
    FX.MX.u.me.value.set(player.x, player.y, player.z);
    FX.cam.pVP.value.copy(lastCam);
    lastCam.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (skipMotion) FX.cam.pVP.value.copy(lastCam);
    drops(water, c.v);
    markers(menu ? null : r);
    guidance(menu ? null : r);
    particles.frame(menu ? null : r, cam.position);
    frustum.setFromProjectionMatrix(lastCam);
    const reflect = reflection.prepare(s, c.d, water, menu, frustum);
    sun.shadow.updateMatrices(sun);
    const mirror = reflect ? reflection.mirror.frustum : null;
    wetReflection = mirror;
    const cars = wheels.render(menu ? null : r, cam.position, seesSpray);
    if (city) world.near(cam.position, frustum, mirror, sun.shadow.getFrustum());
    else world.update(s, frustum, mirror, sun.shadow.getFrustum());
    discs(models, cam);
    shot(sun, reflect, menu || film || skipMotion ? 0 : dt);
    tags(menu || film ? null : r, models, ghost);
    if (!menu && dt && !film && r.tick) budget.sample(dt, innerWidth * innerHeight * devicePixelRatio ** 2);
    shake *= Math.exp(-dt * 9.6);
    return cars;
  }
  await progress(78, 'Гараж');
  await select(initial, true);
  await progress(91, 'Подготовка камеры');
  picture(initial, 0, true);
  return {
    select,
    warm: () =>
      prepareEffects(
        models.flatMap((m) => m.shell?.prepare(false) ?? []),
        reflection.mirror,
        world.surfaces,
      ),
    lights: (n) => world.setLights?.(n),
    menu: (r) => picture(r, 0, true),
    render: (r, dt, film) => picture(r, dt, false, film),
    rotate(dx) {
      viewAngle = clamp(viewAngle + dx, -3.9, 2.15);
      picture(current, 0, true);
    },
    tick(r) {
      // Visual state lives outside the timing model. A tyre change clears
      // rubber wear while dust on the sidepods slowly washes off in rain.
      for (let i = 0; i < models.length; i++) {
        const c = r.cars[i];
        models[i].coat.state.advance(c, r.time, r.water, c.off > 0 ? 1 : 0);
      }
      for (const e of r.events) if (e.kind === 'crash') models[e.id]?.coat.state.mark(e);
      wheels.tick(r);
      particles.tick(r);
      for (const e of r.events) if (e.kind === 'crash' && !e.id) shake = clamp(e.impact * 0.013, 0, 0.41);
    },
  };
}
