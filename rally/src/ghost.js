import * as THREE from 'three';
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
    release: () => [body, glass, beam, dark, rubber, hub].forEach((m) => m.dispose()),
  };
}

export function createGhost(scene, parts, camera) {
  let model,
    side = -1;
  const tag = document.getElementById('ghostTag');
  const label = tag.querySelector('span');
  const projected = new THREE.Vector3();
  return (race) => {
    const p = race?.ghostPose;
    if (model) model.car.root.visible = false;
    tag.hidden = true;
    if (!p) return;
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
    const dir = race.city ? road(p.s) : { cos: 1, sin: 0 };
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
    const left = clamp(
      ((projected.x + 1) * innerWidth) / 2,
      Math.min(104, innerWidth * 0.16 + 6),
      innerWidth - Math.min(104, innerWidth * 0.16 + 6),
    );
    const top = ((1 - projected.y) * innerHeight) / 2;
    tag.style.transform = 'translate(' + left + 'px,' + top + 'px) translate(-50%, -100%)';
    tag.hidden = false;
  };
}
