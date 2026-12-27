// Два материала для всех машин, оба собираются в батчи three.quarks.
// Источник облака движется вместе с шиной, испущенный дым остаётся в мире.
import * as THREE from 'three';
import { BatchedRenderer, ConstantValue, ParticleSystem, RenderMode } from 'three.quarks';
import { axles } from './tyres.js';
import { hash, clamp, noise } from './course.js';

function sprite(ember) {
  const n = 64,
    data = new Uint8Array(4 * n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1,
        v = ((y + 0.5) / n) * 2 - 1;
      const fuzz =
        noise(u * 2.7 + 4, v * 2.7) * 0.54 + noise(u * 8, v * 8) * 0.26 + noise(u * 16, v * 16) * 0.2;
      const a = ember
        ? clamp(1 - u * u - v * v) ** 3
        : clamp(1 - u * u - v * v) ** 1.92 * (0.43 + 0.88 * fuzz);
      const i = 4 * (y * n + x);
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = 255 * a;
    }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    side: THREE.DoubleSide,
    blending: ember ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  });
}

function effect(scene, batch, spark) {
  let queue = [];
  const shape = {
    update() {},
    initialize(p) {
      const o = queue.pop();
      p.position.set(o.x, o.y, o.z);
      p.velocity.set(o.vx, o.vy, o.vz);
      p.life = o.life;
      p.startColor.set(o.r, o.g, o.b, o.a);
      p.startSize.set(o.d, o.d, o.d);
      p.size.copy(p.startSize);
      p.color.copy(p.startColor);
      p.rotation = o.rotation;
      p.floor = o.floor;
    },
  };
  const evolve = {
    initialize() {},
    frameUpdate() {},
    reset() {},
    update(p, dt) {
      const u = p.age / p.life;
      if (spark) {
        p.velocity.y -= 17 * dt;
        if (p.position.y < p.floor && p.velocity.y < 0) {
          p.position.y = p.floor;
          p.velocity.y *= -0.39;
          p.velocity.x *= 0.56;
          p.velocity.z *= 0.56;
        }
        p.color.w = p.startColor.w * (1 - u * u);
        p.color.y = p.startColor.y * (1 - 0.66 * u);
      } else {
        const drag = Math.exp(-dt * 3.4);
        p.velocity.x *= drag;
        p.velocity.z *= drag;
        p.rotation += dt * 0.69;
        p.size.copy(p.startSize).multiplyScalar(1 + u * 3.85);
        p.color.w = p.startColor.w * (1 - u) ** 1.93;
      }
    },
  };
  const system = new ParticleSystem({
    duration: 8,
    looping: true,
    worldSpace: true,
    shape,
    emissionOverTime: new ConstantValue(0),
    renderMode: spark ? RenderMode.StretchedBillBoard : RenderMode.BillBoard,
    rendererEmitterSettings: spark ? { speedFactor: 0.2, lengthFactor: 3.85 } : {},
    material: sprite(spark),
    behaviors: [evolve],
    renderOrder: spark ? 4 : 3,
  });
  scene.add(system.emitter);
  batch.addSystem(system);
  return {
    add(record) {
      if (queue.length < (spark ? 140 : 152)) queue.push(record);
    },
    flush() {
      // Пакет точек контакта за прошедший кадр. Подсчёт частиц идёт по
      // времени гонки, а не по числу кадров рендерера.
      system.emissionState.waitEmiting = queue.length;
    },
    clear() {
      queue.length = 0;
      system.restart();
    },
  };
}

export function particleEffects(scene, winter) {
  const batch = new BatchedRenderer();
  scene.add(batch);
  const clouds = effect(scene, batch, false),
    sparks = effect(scene, batch, true);
  let emitted = 0,
    last = 0;
  const reduced = matchMedia('(pointer:coarse)').matches;
  const rate = reduced ? 48 : 72;
  function spray(race) {
    const frame = Math.floor(race.time * rate);
    const start = Math.max(emitted + 1, frame - 6);
    emitted = frame;
    for (let i = 0; i < 4; i++) {
      const me = race.cars[0],
        car = race.cars[i];
      if (race.times[i] !== null || Math.abs(car.x - me.x) + Math.abs(car.z - me.z) > 96) continue;
      const [front, back, , span] = axles[race.grid[i]];
      for (let j = start; j <= frame; j++) {
        const c = race.sample(i, j / rate);
        const cos = Math.cos(c.h),
          sin = Math.sin(c.h);
        if (c.skid > 0.09 && c.v > 6.8 && c.air < 0.03) {
          for (const k of [-1, 1]) {
            const seed = j * 427 + 51 * i + k;
            const y = k < 0 ? c.floorRL : c.floorRR;
            const contact = k < 0 ? c.touchRL : c.touchRR;
            if (contact < 0.5) continue;
            const power = clamp(0.19 + 0.76 * c.skid + 0.16 * c.lock);
            const x = k * span + (hash(seed) - 0.5) * 0.24;
            const velocity = 0.27 + hash(seed + 82) * 0.15;
            clouds.add({
              x: c.x + cos * x - sin * back,
              y: (y ?? c.gy) + 0.122,
              z: c.z + sin * x + cos * back,
              vx: c.vx * velocity + cos * k * 1.65,
              vy: 0.88 + hash(seed + 1) * 1.32,
              vz: c.vz * velocity + sin * k * 1.65,
              life: (winter ? 0.85 : 1.09) * (0.8 + hash(seed + 14) * 0.45),
              rotation: hash(seed + 61) * 6.28,
              r: winter ? 1.54 : 0.83,
              g: winter ? 1.78 : 0.87,
              b: winter ? 1.96 : 0.93,
              a: power * (winter ? 0.38 : 0.575) * (reduced ? 1.28 : 1),
              d: 0.81 + hash(seed + 3) * 0.51,
              floor: y,
            });
          }
        }
        const stress = Math.max(c.frontL, c.frontR, c.backL, c.backR);
        if (stress > 0.56 && j % 3 === 0) {
          const end = Math.max(c.frontL, c.frontR) > Math.max(c.backL, c.backR) ? -front : back;
          const side = (end < 0 ? c.frontL > c.frontR : c.backL > c.backR) ? -0.48 : 0.48;
          const v = 0.085 * hash(j + 31);
          const intensity = clamp((stress - 0.5) * 1.78);
          clouds.add({
            x: c.x + cos * side - sin * end,
            y: c.y + 0.65,
            z: c.z + sin * side + cos * end,
            vx: c.vx * v + hash(j) - 0.5,
            vy: 1.54 + hash(j + 3),
            vz: c.vz * v,
            life: 1.07,
            r: 0.18,
            g: 0.19,
            b: 0.21,
            rotation: hash(j) * 5,
            d: 0.48 + 0.4 * hash(j + 48),
            a: (0.156 + 0.16 * clamp(c.v / 14)) * intensity,
            floor: c.y,
          });
        }
      }
    }
  }
  function impact(hit) {
    const { energy: e, x, y, z, vx, vz, kind } = hit;
    if (kind === 'Cone' || !e) return;
    const hard = kind === 'Car' || kind === 'Wall' || kind === 'Sign' || kind === 'Drum';
    const count = Math.floor(6 + e * 67);
    for (let i = 0; i < count; i++) {
      const a = i * 11 + hit.time * 300;
      const v = 0.13 + 0.63 * hash(a + 1);
      const py = y + 0.34 + hash(a + 2) * 0.38;
      if (hard)
        sparks.add({
          x,
          y: py,
          z,
          vx: vx * v + (hash(a + 7) - 0.5) * 12,
          vy: 1.31 + hash(a + 3) * 6.65,
          vz: vz * v + (hash(a + 2) - 0.5) * 12,
          life: 0.27 + hash(a) * 0.56,
          rotation: 0,
          r: 11,
          g: 4.7,
          b: 0.72,
          a: 0.93,
          d: 0.032 + 0.024 * hash(a + 18),
          floor: y + 0.036,
        });
      if (i < 7)
        clouds.add({
          x,
          y: py,
          z,
          vx: vx * 0.18 + (hash(a + 48) - 0.5) * 7,
          vy: 0.71 + hash(a + 3) * 2.76,
          vz: vz * 0.18 + (hash(a + 8) - 0.5) * 7,
          life: 0.65 + hash(a + 1) * 0.52,
          rotation: hash(a + 21) * 5,
          r: winter ? 1.3 : 0.56,
          g: winter ? 1.49 : 0.53,
          b: winter ? 1.75 : 0.49,
          a: 0.106 + e * 0.29,
          d: 0.67 + hash(a),
          floor: y,
        });
    }
  }
  return {
    clear() {
      emitted = 0;
      last = 0;
      sparks.clear();
      clouds.clear();
      batch.visible = false;
    },
    impact,
    frame(race) {
      const dt = race.time - last;
      if (dt <= 0) return;
      last = race.time;
      batch.visible = true;
      spray(race);
      clouds.flush();
      sparks.flush();
      const elapsed = Math.min(dt, 0.25);
      const n = Math.ceil(elapsed / 0.063);
      for (let i = 0; i < n; i++) batch.update(elapsed / n);
    },
  };
}
