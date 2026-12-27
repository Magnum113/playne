import * as THREE from 'three';
import { makeCar, place } from './car.js';
import { roadX, sm, clamp } from './course.js';

// У призрака та же геометрия, но нет фар, тени и контакта с машинами.
// Подсветка по краям сохраняет силуэт на снегу и в тёмном лесу.
function makeGhost(parts) {
  const fade = { value: 1 };
  const shader = (color) =>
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
      uniforms: { tint: { value: new THREE.Color(...color) }, fade },
      vertexShader: `
      varying float rim;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        rim=pow(max(0.,1.-abs(dot(normalize(normalMatrix*normal),normalize(p.xyz)))),2.);
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `
      uniform vec3 tint;
      uniform float fade;
      varying float rim;
      void main(){
        float scan = smoothstep(.7,1.,sin(gl_FragCoord.y*1.35));
        vec3 light = vec3(.07,2.4,3.8)*(rim+.12*scan);
        gl_FragColor=vec4(tint+light, (.47+.29*rim)*fade);
      }`,
    });
  const body = shader([0.012, 1.05, 1.75]),
    glass = shader([0.01, 0.12, 0.19]);
  const beam = shader([0.15, 3.1, 4.7]),
    dark = shader([0.002, 0.048, 0.095]);
  const car = makeCar(parts, '#00e9ff', 0, (key) => {
    if (['red', 'tail', 'lamp', 'white', 'rim', 'clear', 'amber'].includes(key)) return beam;
    if (key === 'glass') return glass;
    return ['paint', 'steel', 'flap'].includes(key) ? body : dark;
  });
  car.root.traverse((object) => {
    object.castShadow = object.receiveShadow = false;
  });
  return { car, fade };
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
      gap = player.z - p.z;
    if (gap < -5 || gap > 220 || race.time > race.ghost.ms / 1000 + 0.65) return;
    if (!model) {
      model = makeGhost(parts);
      scene.add(model.car.root);
    }
    const { car, fade } = model;
    fade.value =
      sm(gap, -5, -1.3) * (1 - sm(gap, 140, 220)) * (1 - sm(race.time - race.ghost.ms / 1000, 0.1, 0.65));
    // Разводим силуэты, только когда они накладываются. Физика, карта,
    // измерение отрыва и часы всегда используют записанные координаты.
    const delta = p.x - player.x;
    const overlap = (1 - sm(Math.abs(gap), 1, 4)) * (1 - sm(Math.abs(delta), 0.15, 1.95));
    if (overlap < 0.01) side = p.x - roadX(-p.z) < 0 ? 1 : -1;
    const x = p.x + overlap * side * (camera.aspect < 0.7 ? 1.54 : 2.26);
    car.root.visible = true;
    place(car, { ...p, x });
    projected.set(x, p.y + 1.94, p.z).project(camera);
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
