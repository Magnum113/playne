import * as THREE from 'three';

// Для каждого столбца и строки экрана храним биты машин, попадающих в них.
// Пересечение двух масок даёт кандидатов. Точные проверки силуэта машины,
// глубины и теней под шинами остаются в шейдере.
export const bins = 32;
export function vehicleCoverage() {
  const projection = new THREE.Matrix4(),
    corner = new THREE.Vector4();
  const tiles = new Int32Array(2 * bins);
  // Запас в один процент в координатах NDC покрывает погрешности
  // восстановления точки в мировых координатах по буферу глубины.
  function mark(axis, lo, hi, bit) {
    const first = Math.max(0, Math.floor(0.5 * bins * (lo + 0.99)));
    const last = Math.min(bins - 1, Math.floor(0.5 * bins * (hi + 1.01)));
    for (let j = first; j <= last; j++) tiles[2 * j + axis] |= bit;
  }
  return function project(vp, inverses, bounds, circuit) {
    tiles.fill(0);
    for (let i = 0; i < inverses.length; i++) {
      projection.copy(inverses[i]).invert().premultiply(vp);
      // Включаем всю область контактных теней автодромов, даже за
      // пределами кузова, и запас 10 см на каждую грань.
      const width = Math.max(bounds[i].x, circuit ? 1.54 : 0) + 0.1;
      const length = Math.max(bounds[i].y, circuit ? 3.15 : 0) + 0.1;
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity,
        front = 0;
      for (let k = 0; k < 8; k++) {
        corner
          .set(k & 1 ? width : -width, k & 2 ? 2.05 : -0.48, k & 4 ? length : -length, 1)
          .applyMatrix4(projection);
        if (corner.w < 0.01) continue;
        front++;
        const x = corner.x / corner.w,
          y = corner.y / corner.w;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      if (!front) continue;
      // Когда камера пересекает машину, проекция углов больше не задаёт
      // границы силуэта. Оставляем проверку этой машины для всего экрана.
      if (front !== 8) {
        minX = minY = -1;
        maxX = maxY = 1;
      }
      mark(0, minX, maxX, 1 << i);
      mark(1, minY, maxY, 1 << i);
    }
    return tiles;
  };
}
