import * as THREE from 'three';
import { lightFormat } from './hdr.js';
import { U } from './world.js';

// Обе трассы используют один и тот же способ зеркального отражения.
// Косая ближняя плоскость отсекает всё подо льдом или под водой.
export function planarReflection(renderer, scene, camera, surface) {
  const target = new THREE.WebGLRenderTarget(1, 1, { ...lightFormat(renderer), generateMipmaps: false });
  U.tRefl.value = target.texture;
  const reflected = new THREE.PerspectiveCamera();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const clip = new THREE.Plane(),
    c = new THREE.Vector4(),
    far = new THREE.Vector4();
  const forward = new THREE.Vector3(),
    planePoint = new THREE.Vector3(),
    normal = new THREE.Vector3(0, 1, 0);
  const frustum = new THREE.Frustum(),
    vp = new THREE.Matrix4();
  function prepare() {
    clip.setFromNormalAndCoplanarPoint(normal, planePoint);
    const distance = clip.distanceToPoint(camera.position);
    reflected.position.copy(camera.position).addScaledVector(normal, -2 * distance);
    reflected.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal).negate();
    camera.getWorldDirection(forward).reflect(normal).add(reflected.position);
    reflected.lookAt(forward);
    reflected.near = camera.near;
    reflected.far = camera.far;
    reflected.updateMatrixWorld();
    const P = reflected.projectionMatrix.copy(camera.projectionMatrix);
    U.RM.value.copy(bias).multiply(P).multiply(reflected.matrixWorldInverse);
    clip.constant -= 0.01;
    clip.applyMatrix4(reflected.matrixWorldInverse);
    c.set(clip.normal.x, clip.normal.y, clip.normal.z, clip.constant);
    const e = P.elements;
    far.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(far));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1;
    e[14] = c.w;
    reflected.projectionMatrixInverse.copy(P).invert();
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(P, reflected.matrixWorldInverse));
  }
  function render(view = reflected) {
    const visible = surface.visible;
    surface.visible = false;
    try {
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 1);
      renderer.render(scene, view);
    } finally {
      surface.visible = visible ?? true;
    }
  }
  return {
    prepare,
    render,
    frustum,
    draw() {
      prepare();
      render();
    },
    target,
    planePoint,
    normal,
  };
}
