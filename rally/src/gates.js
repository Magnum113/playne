import * as THREE from 'three';
import { roadX, roadY, surf } from './course.js';
import { START, FINISH } from './plan.js';

function banner(finish) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#111b2b';
  g.fillRect(0, 0, 2048, 256);
  g.fillStyle = '#ff6414';
  g.fillRect(0, 0, 2048, 12);
  g.fillRect(0, 244, 2048, 12);
  for (const x of [0, 1536]) {
    g.save();
    g.translate(x, 0);
    if (finish) {
      g.fillStyle = '#fafafa';
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) g.fillRect(i * 64, j * 64, 64, 64);
    } else {
      g.transform(1, 0, -0.36, 1, 92, 0);
      for (let i = 0; i < 4; i++) g.fillRect(i * 115, 0, 88, 256);
    }
    g.restore();
  }
  g.translate(1024, 133);
  g.transform(1, 0, -0.14, 1, 0, 0);
  g.fillStyle = 'white';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 198px Rally, sans-serif';
  g.letterSpacing = '12px';
  g.fillText(finish ? 'ФИНИШ' : 'СТАРТ', 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(4, 4, 4) });
}

export function gates(scene) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x202938 });
  const orange = new THREE.MeshStandardMaterial({
    color: 0xff6611,
    emissive: 0xfd5206,
    emissiveIntensity: 1.5,
  });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const cube = new THREE.BoxGeometry(1, 1, 1);
  for (const s of [START + 25, FINISH]) {
    const gate = new THREE.Group();
    const parts = new Map();
    function box(m, x, y, z, w, h, d) {
      if (!parts.has(m)) parts.set(m, []);
      parts.get(m).push(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    }
    gate.position.set(roadX(s), roadY(s), -s);
    const finish = s === FINISH;
    for (const dir of [-1, 1]) {
      const x = dir * 4.85;
      box(steel, x, 2.1, 0, 0.8, 5.6, 0.8);
      box(orange, x, 1.05, 0, 0.91, 2.1, 0.91);
      box(white, x, 2.25, 0, 0.85, 0.17, 0.85);
      box(orange, x, 3.55, 0.41, 0.38, 1.8, 0.03);
      for (let i = 0; i < 5; i++) {
        const ds = -(i + 1) * 6;
        box(
          orange,
          roadX(s + ds) - roadX(s) + dir * 3.58,
          roadY(s + ds) - roadY(s) + 0.6,
          -ds,
          0.17,
          2.1,
          0.17,
        );
      }
    }
    box(steel, 0, 5.25, 0, 10.6, 1.36, 0.82);
    box(banner(finish), 0, 5.25, 0.43, 10.6, 1.33, 0.025);
    if (finish) {
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 20; i++) {
          const d = (i - 9.5) * 0.303;
          box(
            (i + j) % 2 ? white : steel,
            d,
            surf(d, s) - roadY(s) + 0.042,
            j * 0.3 - 0.15,
            0.303,
            0.035,
            0.3,
          );
        }
    }
    for (const [material, matrices] of parts) {
      const o = new THREE.InstancedMesh(cube, material, matrices.length);
      matrices.forEach((m, i) => o.setMatrixAt(i, m));
      o.castShadow = o.receiveShadow = true;
      gate.add(o);
    }
    scene.add(gate);
  }
}
