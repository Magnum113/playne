import * as THREE from 'three';
import { drivers } from './plan.js';
import { makeCar, place } from './car.js';
import { roadX, sm, clamp } from './course.js';
import { panelShape } from './crumple.js';
import { createVehicle } from './models.js';
import { progress, road } from './circuit.js';

// У призрака та же геометрия, но нет фар, тени и контакта с машинами.
// Подсветка по краям сохраняет силуэт на снегу и в тёмном лесу.
function makeGhost(parts, model) {
  const fade = { value: 1 };
  // У призрака остаётся полупрозрачная окраска. Геометрия помятых
  // панелей и ход подвески берутся из записи, без повторного столкновения.
  const shape = panelShape(model?.id ?? 0);
  const shader = (color, outer = true) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // В буфере сцены нулевая альфа помечает силуэт для прохода размытия.
      // Иначе через прозрачный кузов читается скорость дороги под ним.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.ZeroFactor,
      uniforms: { tint: { value: new THREE.Color(...color) }, fade, ...(outer ? shape.uniforms : {}) },
      vertexShader:
        (outer ? shape.header : '') +
        `
      varying float rim;
      void main(){
        vec3 transformed=position;
        ${outer ? shape.deform : ''}
        vec4 p=modelViewMatrix*vec4(transformed,1.);
        rim=pow(max(0.,1.-abs(dot(normalize(normalMatrix*normal),normalize(p.xyz)))),2.);
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader:
        (outer ? shape.header : '') +
        `
      uniform vec3 tint;
      uniform float fade;
      varying float rim;
      void main(){
        ${outer ? shape.cut : ''}
        float scan = smoothstep(.7,1.,sin(gl_FragCoord.y*1.35));
        vec3 light = vec3(.07,2.4,3.8)*(rim+.12*scan);
        gl_FragColor=vec4(tint+light, (.47+.29*rim)*fade);
      }`,
    });
  const body = shader([0.012, 1.05, 1.75]),
    glass = shader([0.01, 0.12, 0.19]);
  const beam = shader([0.15, 3.1, 4.7]),
    dark = shader([0.002, 0.048, 0.095]);
  const rubber = shader([0.002, 0.048, 0.095], false),
    hub = shader([0.08, 1.34, 2.1], false);
  const paint = (key, outer) => {
    if (!outer) return ['rim', 'alloy', 'steel'].includes(key) ? hub : rubber;
    if (['red', 'tail', 'lamp', 'white', 'rim', 'clear', 'amber'].includes(key)) return beam;
    if (key === 'glass') return glass;
    return ['paint', 'steel', 'flap', 'livery', 'aero', 'trim'].includes(key) ? body : dark;
  };
  const car = model ? createVehicle(model, paint) : makeCar(parts, '#00e9ff', 0, paint);
  const update = car.update;
  car.update = (p) => {
    update?.(p);
    shape.update(p);
  };
  car.root.traverse((object) => {
    object.castShadow = object.receiveShadow = false;
  });
  return {
    car,
    fade,
    source: model,
    release() {
      car.release?.();
      for (const m of [body, glass, beam, dark, rubber, hub]) m.dispose();
    },
  };
}

export function createGhost(scene, parts, camera) {
  let model,
    side = -1;
  const tag = document.getElementById('ghostTag');
  const label = tag.querySelector('span');
  const mobile = matchMedia('(pointer: coarse), (max-width: 760px)');
  const projected = new THREE.Vector3();
  const rivals = drivers.slice(1).map((driver) => {
    const item = document.createElement('span');
    item.className = 'rivalTag';
    item.style.setProperty('--paint', driver.color);
    item.hidden = true;
    tag.parentElement.append(item);
    return item;
  });
  const used = [];
  const order = [0, 1, 2],
    depth = [0, 0, 0];
  function ghost(race, small) {
    const p = race?.ghostPose;
    if (model) model.car.root.visible = false;
    if (!p) {
      if (model && !race?.ghost) {
        model.car.root.removeFromParent();
        model.release();
        model = null;
      }
      return;
    }
    if (!race.time) side = -1;
    const player = race.cars[0],
      gap = progress(p) - progress(player);
    if (gap < -5 || gap > 220 || race.time > race.ghost.ms / 1000 + 0.65) return;
    if (!model || model.source !== race.ghost.model) {
      if (model) {
        scene.remove(model.car.root);
        model.release();
      }
      model = makeGhost(parts, race.ghost.model);
      scene.add(model.car.root);
    }
    const { car, fade } = model;
    fade.value =
      sm(gap, -5, -1.3) * (1 - sm(gap, 140, 220)) * (1 - sm(race.time - race.ghost.ms / 1000, 0.1, 0.65));
    // Разводим силуэты, только когда они накладываются. Физика, карта,
    // измерение отрыва и часы всегда используют записанные координаты.
    const delta = race.city ? p.d - player.d : p.x - player.x;
    const overlap = (1 - sm(Math.abs(gap), 1, 4)) * (1 - sm(Math.abs(delta), 0.15, 1.95));
    if (overlap < 0.01 || !race.time) side = (race.city ? p.d : p.x - roadX(-p.z)) < 0 ? 1 : -1;
    const shift = overlap * side * (camera.aspect < 0.7 ? 1.54 : 2.26);
    const dir = race.city ? (race.circuit?.road ?? road)(p.s) : { cos: 1, sin: 0 };
    const x = p.x + shift * dir.cos,
      z = p.z + shift * dir.sin;
    car.root.visible = true;
    place(car, { ...p, x, z });
    projected.set(x, p.y + 1.94, z).project(camera);
    if (
      projected.z > 1 ||
      Math.abs(projected.x) > 1 ||
      Math.abs(projected.y) > 1 ||
      gap > 120 ||
      fade.value < 0.28
    )
      return;
    if (label.textContent !== race.ghost.nickname) label.textContent = race.ghost.nickname;
    // Учитываем одну и ту же ширину при выводе имени, у края и рядом с другими
    // машинами. Это обходится без чтения размеров DOM на каждом кадре.
    const width = Math.min(Math.floor(innerWidth * 0.32), small ? 124 : 232);
    if (tag.style.maxWidth !== width + 'px') tag.style.maxWidth = width + 'px';
    const inset = width / 2 + 6;
    const left = clamp(((projected.x + 1) * innerWidth) / 2, inset, innerWidth - inset);
    const top = ((1 - projected.y) * innerHeight) / 2;
    tag.style.transform = 'translate(' + left + 'px,' + top + 'px) translate(-50%, -100%)';
    used.push({ x: left, y: top, width });
  }
  return (race) => {
    used.length = 0;
    const small = mobile.matches || camera.aspect < 1.08 || innerHeight < 560;
    ghost(race, small);
    if (tag.hidden !== !used.length) tag.hidden = !used.length;
    const width = mobile.matches ? 82 : 106;
    // В узком окне оставляем в кадре до двух подписей вместе с призраком.
    // Бонус видимой подписи не даёт именам мигать, когда машины идут рядом.
    for (const k of order) {
      const pos = race?.cars[k + 1];
      depth[k] = !pos
        ? Infinity
        : Math.hypot(pos.x - camera.position.x, pos.z - camera.position.z) - (rivals[k].hidden ? 0 : 3);
    }
    order.sort((a, b) => depth[a] - depth[b]);
    for (const k of order) {
      const item = rivals[k];
      const driver = race?.rivals?.[k];
      const car = race?.cars[k + 1];
      if (
        !driver ||
        race.shot ||
        race.times[k + 1] !== null ||
        race.time < 0.96 ||
        (small && used.length >= 2)
      ) {
        if (!item.hidden) item.hidden = true;
        continue;
      }
      projected.set(car.x, car.y + (driver.vehicle === 10 ? 1.45 : 1.97), car.z);
      const distance = projected.distanceToSquared(camera.position);
      projected.project(camera);
      // Свободное место важнее подписи: при перекрытии имя остаётся в протоколе.
      const x = ((projected.x + 1) * innerWidth) / 2;
      const y = ((1 - projected.y) * innerHeight) / 2;
      const crowded =
        projected.z < -1 ||
        projected.z > 1 ||
        distance > 74 ** 2 ||
        y < innerHeight * 0.32 ||
        y > innerHeight * 0.61 ||
        x < width / 2 ||
        x > innerWidth - width / 2 ||
        used.some((b) => Math.abs(b.x - x) < (b.width + width) / 2 + 5 && Math.abs(b.y - y) < 27);
      if (item.hidden !== crowded) item.hidden = crowded;
      if (crowded) continue;
      if (item.textContent !== driver.nickname) item.textContent = driver.nickname;
      item.style.transform =
        'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%, -100%)';
      item.style.opacity = String(1 - 0.92 * sm(distance, 51 ** 2, 74 ** 2));
      used.push({ x, y, width });
    }
  };
}
