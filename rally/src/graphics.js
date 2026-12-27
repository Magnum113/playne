import * as THREE from 'three';
import { chain } from './fx.js';

// Один WebGL-контекст и одна цепочка обработки для выбранной трассы.
export function graphics(stage, city = false) {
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
  const FX = chain(R, FW, FH, scene, cam, city);
  const effects = new THREE.Group();
  scene.add(effects);
  let warmed = false;
  function prepareEffects() {
    if (warmed) return;
    // Пускаем сборку скрытых материалов на стартовой решётке.
    R.compile(effects, cam, scene);
    warmed = true;
  }
  function resize(budget, mirrorTarget) {
    const ratio = Math.min(devicePixelRatio, Math.sqrt(budget / (innerWidth * innerHeight)));
    const w = Math.max(2, Math.round(innerWidth * ratio)),
      h = Math.max(2, Math.round(innerHeight * ratio));
    if (w === FW && h === FH) return;
    FW = w;
    FH = h;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    FX.resize(w, h);
    mirrorTarget?.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
  }
  function shot(sun, mirror) {
    FX.cam.VP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    FX.cam.iVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    FX.AO.u.iVP.value.copy(cam.projectionMatrixInverse);
    FX.cam.eye.value.copy(cam.position);
    FX.fr.value = 1;
    R.shadowMap.needsUpdate = true;
    mirror?.();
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

  return { R, FX, scene, cam, resize, shot, effects, prepareEffects };
}
