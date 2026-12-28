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
  // The scene and its effects container always have identity transforms.
  // Leave their children free to update independently.
  scene.matrixAutoUpdate = effects.matrixAutoUpdate = false;
  scene.add(effects);
  const warmed = new WeakSet();
  // compileAsync alone doesn't upload geometry, textures or shadow variants.
  // Draw the hidden kit once on the grid, using the race lights and framebuffer.
  function prime(target, draw) {
    const viewport = target.viewport.clone();
    const scissor = target.scissor.clone();
    const test = target.scissorTest;
    target.viewport.set(0, 0, 2, 2);
    target.scissor.set(0, 0, 2, 2);
    target.scissorTest = true;
    try {
      draw();
    } finally {
      target.viewport.copy(viewport);
      target.scissor.copy(scissor);
      target.scissorTest = test;
    }
  }
  async function prepareEffects(spares = [], mirror, surfaces = []) {
    const ready = (o) => warmed.has(o);
    if (spares.every(ready) && surfaces.every(ready) && effects.children.every(ready)) return;
    const saved = [];
    const emptyPools = [];
    const target = R.getRenderTarget();
    for (const o of spares) effects.add(o);
    try {
      await R.compileAsync(effects, cam, scene);
      function reveal(o) {
        saved.push([o, o.visible, o.frustumCulled]);
        o.visible = true;
        o.frustumCulled = false;
        // An empty instance list makes Three skip the draw altogether.
        // Submit one priming instance in the 2px warm-up viewport so the
        // driver has seen the vertex layout before the first accident.
        if (o.isInstancedMesh && o.count === 0 && o.instanceMatrix.count > 0) {
          emptyPools.push([o, 'count']);
          o.count = 1;
        }
        const g = o.geometry;
        if (g?.isInstancedBufferGeometry && g.instanceCount === 0) {
          emptyPools.push([g, 'instanceCount']);
          g.instanceCount = 1;
        }
        if (g?.drawRange.count === 0 && g.attributes.position?.count >= 3) {
          emptyPools.push([g.drawRange, 'count']);
          g.drawRange.count = o.isLine ? 2 : 3;
        }
      }
      effects.traverse(reveal);
      // A bend can reveal a new material while an accident is still on
      // screen. Prime one real mesh per material, in its original parent.
      for (const o of surfaces) reveal(o);
      prime(FX.sc, () => {
        R.setRenderTarget(FX.sc);
        R.shadowMap.needsUpdate = true;
        R.render(scene, cam);
      });
      // Metal can create a separate pipeline for the packed RGB reflection
      // target on the first frame with glass, skid marks and smoke.
      if (mirror && mirror.target.texture.type !== FX.sc.texture.type)
        prime(mirror.target, () => mirror.render(cam));
      for (const o of effects.children) warmed.add(o);
      for (const o of surfaces) warmed.add(o);
    } finally {
      for (const [o, key] of emptyPools) o[key] = 0;
      for (const [o, visible, cull] of saved) {
        o.visible = visible;
        o.frustumCulled = cull;
      }
      for (const o of spares) effects.remove(o);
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
    // The planar mirror already updated the entire scene, even the road
    // meshes hidden in that pass. Only the camera and draw ranges change.
    const auto = scene.matrixWorldAutoUpdate;
    if (mirror) scene.matrixWorldAutoUpdate = false;
    try {
      R.render(scene, cam);
    } finally {
      scene.matrixWorldAutoUpdate = auto;
    }
    if (sun.shadow.map) {
      FX.VO.u.hasS.value = 1;
      FX.VO.u.sh.value = sun.shadow.map.depthTexture;
      FX.VO.u.SM.value.copy(sun.shadow.matrix);
    }
    FX.draw(frameTime);
  }

  return { R, FX, scene, cam, resize, shot, effects, prepareEffects };
}
