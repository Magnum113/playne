// Для обновления миниатюр в dev-версии:
// (await import('/armory-preview.js')).saveArmory().
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { equipment } from './battle-models.js';

export function renderArmory() {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  const w = 512,
    h = 236;
  renderer.setSize(3 * w, 2 * h);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  const scene = new T.Scene(),
    sky = new RoomEnvironment();
  const pmrem = new T.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(sky, 0.02);
  scene.environment = texture.texture;
  const armory = equipment();
  const camera = new T.OrthographicCamera(-1, 1, h / w, -h / w, 0.01, 100);
  camera.position.set(6, 1.48, -2.62);
  const light = (color, power, x, y, z) => {
    const l = new T.DirectionalLight(color, power);
    l.position.set(x, y, z);
    scene.add(l);
  };
  light(0xfff0d7, 3.8, 4, 5, -2);
  light(0x9caaff, 6, -3, 2, 3);
  light(0xff9951, 2.7, -1, 1, -4);
  scene.add(new T.HemisphereLight(0xfffaff, 0x443463, 0.82));
  renderer.setScissorTest(true);
  for (let n = 0; n < 6; n++) {
    const g = armory.gun(n);
    const center = new T.Box3().setFromObject(g).getCenter(new T.Vector3());
    g.position.copy(center).negate();
    scene.add(g);
    camera.zoom = 1;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    g.updateMatrixWorld(true);
    const bounds = new T.Box3(),
      pt = new T.Vector3();
    g.traverse((o) => {
      const a = o.geometry?.attributes.position;
      if (a)
        for (let k = 0; k < a.count; k++)
          bounds.expandByPoint(pt.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld).project(camera));
    });
    const radius = bounds.getSize(new T.Vector3());
    camera.zoom = 1.84 / Math.max(radius.x, radius.y);
    camera.updateProjectionMatrix();
    bounds.getCenter(pt);
    camera.projectionMatrix.elements[12] = -pt.x * camera.zoom;
    camera.projectionMatrix.elements[13] = -pt.y * camera.zoom;
    const x = (n % 3) * w,
      y = n < 3 ? h : 0;
    renderer.setScissor(x, y, w, h);
    renderer.setViewport(x, y, w, h);
    renderer.render(scene, camera);
    scene.remove(g);
  }
  const src = renderer.domElement.toDataURL('image/webp', 0.93);
  pmrem.dispose();
  texture.dispose();
  sky.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return src;
}
export function saveArmory() {
  const a = document.createElement('a');
  a.download = 'armory.webp';
  a.href = renderArmory();
  a.click();
}
