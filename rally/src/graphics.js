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
  const warmed = new WeakSet();
  // compileAsync alone doesn't upload geometry, textures or shadow variants.
  // Draw the hidden kit once on the grid, using the race lights and framebuffer.
  async function prepareEffects(spares = []) {
    if (!spares.some((o) => !warmed.has(o)) && effects.children.every((o) => warmed.has(o))) return;
    const saved = [];
    const emptyPools = [];
    const target = R.getRenderTarget();
    const viewport = FX.sc.viewport.clone();
    const scissor = FX.sc.scissor.clone();
    const test = FX.sc.scissorTest;
    for (const o of spares) effects.add(o);
    try {
      await R.compileAsync(effects, cam, scene);
      effects.traverse((o) => {
        saved.push([o, o.visible, o.frustumCulled]);
        o.visible = true;
        o.frustumCulled = false;
        // An empty instance list makes Three skip the draw altogether.
        // Submit one priming instance in the 2px warm-up viewport so the
        // driver has seen the vertex layout before the first accident.
        if (o.isInstancedMesh && o.count === 0 && o.instanceMatrix.count > 0) {
          emptyPools.push(o);
          o.count = 1;
        }
      });
      FX.sc.viewport.set(0, 0, 2, 2);
      FX.sc.scissor.set(0, 0, 2, 2);
      FX.sc.scissorTest = true;
      R.setRenderTarget(FX.sc);
      R.shadowMap.needsUpdate = true;
      R.render(scene, cam);
      for (const o of effects.children) warmed.add(o);
    } finally {
      for (const o of emptyPools) o.count = 0;
      for (const [o, visible, cull] of saved) {
        o.visible = visible;
        o.frustumCulled = cull;
      }
      for (const o of spares) effects.remove(o);
      FX.sc.viewport.copy(viewport);
      FX.sc.scissor.copy(scissor);
      FX.sc.scissorTest = test;
      R.setRenderTarget(target);
    }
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
  // PCF and the light shafts sample only the depth texture. WebGLRenderer
  // still expects a colour attachment. Reserve one byte per texel for that
  // attachment while keeping the original depth resolution and PCF filter.
  function shadowTarget(shadow) {
    const { x, y } = shadow.mapSize;
    const depth = new THREE.DepthTexture(x, y, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    shadow.map = new THREE.WebGLRenderTarget(x, y, { format: THREE.RedFormat, depthTexture: depth });
    shadow.camera.updateProjectionMatrix();
  }
  function shot(sun, mirror, frameTime = 0) {
    if (!sun.shadow.map && R.shadowMap.type === THREE.PCFShadowMap) shadowTarget(sun.shadow);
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
    FX.draw(frameTime);
  }

  return { R, FX, scene, cam, resize, shot, effects, prepareEffects };
}
