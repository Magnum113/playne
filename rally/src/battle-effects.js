import { cloudShape } from './cloud-shape.js';
import * as T from 'three';
import { HZ } from './race.js';
import { sm, rnd } from './course.js';
import { exhaustHeight, exhaustZ, plume } from './battle-body.js';

// Сгруппированные инстансы. Сколько бы ни было попаданий, для облаков,
// горячего газа и снопов искр нужно только по одному вызову на слой.
function plumes(scene, fire, max) {
  const geo = new T.InstancedBufferGeometry();
  const quad = cloudShape();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const stride = 10;
  const stream = new T.InstancedInterleavedBuffer(new Float32Array(max * stride), stride);
  stream.setUsage(T.DynamicDrawUsage);
  const location = new T.InterleavedBufferAttribute(stream, 4, 0);
  const shade = new T.InterleavedBufferAttribute(stream, 4, 4);
  const state = new T.InterleavedBufferAttribute(stream, 2, 8);
  geo.setAttribute('origin', location);
  geo.setAttribute('shade', shade);
  geo.setAttribute('state', state);
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: fire ? T.AdditiveBlending : T.NormalBlending,
    vertexShader: `
      attribute vec4 origin,shade;
      attribute vec2 state;
      varying vec4 tint;
      varying vec2 uv0,flow;
      void main(){
        tint=shade;
        uv0=position.xy*2.;
        flow=state;
        vec4 v=modelViewMatrix*vec4(origin.xyz,1.);
        v.xy+=position.xy*origin.w;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      varying vec4 tint;
      varying vec2 uv0,flow;
      float hash(vec2 p) {
        vec3 a=fract(vec3(p.xyx)*.1031);
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float noise2(vec2 xy) {
        vec2 i=floor(xy),f=fract(xy);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
      }
      void main() {
        float d=dot(uv0,uv0);
        if(d>=1.) {gl_FragColor=vec4(0.);return;}
        float a=1.-d;
        if(flow.x<0.) {
          gl_FragColor=vec4(tint.rgb,tint.a*a*a*a);
          return;
        }
        vec2 p=uv0*3.54+vec2(flow.x,flow.y);
        // The remaining layers are non-negative. Skip them if this
        // fragment is already certain to have zero opacity.
        float n=noise2(p)*.56;
        if(1.36-d*1.52-1.11*n<=0.) {gl_FragColor=vec4(0.);return;}
        n+=noise2(p*2.08-flow.y)*.31;
        n+=noise2(p*5.13)*.13;
        float body=clamp(1.36-d*1.52-1.11*n,0.,1.);
        gl_FragColor=vec4(tint.rgb*(.54+n),tint.a*a*body);
      }`,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = fire ? 9 : 7;
  scene.add(mesh);
  let count = 0;
  return {
    add(x, y, z, size, r, g, b, alpha, seed = -1, time = 0) {
      if (count >= max || alpha < 0.003) return;
      location.setXYZW(count, x, y, z, size);
      shade.setXYZW(count, r, g, b, alpha);
      state.setXY(count, seed % 997, time);
      count++;
    },
    flush() {
      mesh.visible = count > 0;
      if (count) {
        geo.instanceCount = count;
        stream.clearUpdateRanges();
        stream.addUpdateRange(0, count * stride);
        stream.needsUpdate = true;
      }
      count = 0;
    },
  };
}

const up = new T.Vector3(0, 0, -1),
  v = new T.Vector3(),
  pos = new T.Vector3(),
  rot = new T.Quaternion();
const mat4 = new T.Matrix4(),
  size = new T.Vector3(),
  rgb = new T.Color(),
  euler = new T.Euler();
function batch(scene, geometry, mat, max) {
  const mesh = new T.InstancedMesh(geometry, mat, max);
  // Keep the vertex layout stable from warm-up to the first explosion.
  mesh.setColorAt(0, rgb);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = mat.isMeshStandardMaterial === true;
  mesh.receiveShadow = mesh.castShadow;
  scene.add(mesh);
  return {
    mark(x, y, z, w, h, d, quaternion, r, g, b) {
      if (mesh.count >= max) return;
      mesh.setMatrixAt(mesh.count, mat4.compose(pos.set(x, y, z), quaternion, size.set(w, h, d)));
      mesh.setColorAt(mesh.count, rgb.setRGB(r, g, b));
      mesh.count++;
    },
    clear() {
      mesh.count = 0;
      mesh.visible = false;
    },
    flush() {
      if (!mesh.count) return;
      mesh.visible = true;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    },
  };
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PI = Math.PI,
  TAU = 2 * PI;
export function battleEffects(scene, models) {
  const gas = plumes(scene, true, 270),
    soot = plumes(scene, false, 190);
  const box = new T.BoxGeometry(1, 1, 1),
    g = new T.MeshBasicMaterial();
  const metal = new T.MeshStandardMaterial({ roughness: 0.46, metalness: 0.37 });
  const darts = batch(scene, box, g, 490),
    scrap = batch(scene, box, metal, 98);
  const tyres = batch(scene, new T.TorusGeometry(0.244, 0.102, 6, 16), metal, 10);
  const rings = batch(
    scene,
    new T.RingGeometry(0.963, 1, 44).rotateX(-PI / 2),
    new T.MeshBasicMaterial({ side: T.DoubleSide, transparent: true, opacity: 0.66, depthWrite: false }),
    16,
  );
  const missiles = batch(scene, models.missile.geometry, models.missile.material, 16);
  const all = [darts, scrap, tyres, rings, missiles];
  const burstProfiles = new WeakMap();
  const still = new T.Quaternion(),
    temp = new T.Vector3(),
    lamp = new T.Vector3();
  const boost = [0, 1, 2].map((n) => new T.Color(plume(n)).multiplyScalar(5));
  let light = 0;
  const flash = (x, y, z, lumens) => {
    if (!reduced && lumens > light) {
      lamp.set(x, y, z);
      light = lumens;
    }
  };

  function streak(x, y, z, vx, vy, vz, length, width, r, g, b) {
    rot.setFromUnitVectors(up, v.set(vx, vy, vz).normalize());
    darts.mark(x, y, z, width, width, length, rot, r, g, b);
  }
  function debris(e, big) {
    const random = rnd(e.seed * 503 + 37);
    const list = [];
    for (let j = 0; j < (big ? 62 : e.type === 'boom' ? 27 : 8); j++) {
      const a = random() * TAU,
        s = (0.18 + random()) * (big ? 11 : e.type === 'boom' ? 8 : 4.7);
      const wheel = big && j < 2,
        panel = big && j >= 2 && j < 14;
      const vx = Math.sin(a) * s,
        vz = Math.cos(a) * s;
      // Колёса сохраняют больше скорости машины, лёгкие искры быстро тормозятся.
      const carry = wheel ? 0.73 : panel ? 0.54 : 0.29;
      const vy = wheel ? 4.4 + random() * 2.8 : 0.8 + random() * s * (panel ? 0.58 : 0.94);
      const above = Math.max(0, e.y - (e.ground ?? e.y - 0.7) - (wheel ? 0.33 : 0.06));
      const fall = Math.sqrt(vy * vy + 19.62 * above);
      list.push({
        vx: vx + (e.vx || 0) * carry,
        vz: vz + (e.vz || 0) * carry,
        vy, above, land: (vy + fall) / 9.81,
        rebound: fall * (wheel ? 0.51 : panel ? 0.25 : 0.12),
        k: random(),
        drag: wheel ? 0.35 : panel ? 0.89 : 4.7,
        wheel,
        panel,
        life: wheel
          ? 1.98
          : panel
            ? 1.34 + 0.5 * random()
            : (big ? 0.38 : 0.12) + random() * (big ? 0.67 : 0.35),
      });
    }
    burstProfiles.set(e, list);
    return list;
  }
  function explode(e, age) {
    const big = e.type === 'wreck',
      small = e.type === 'spark';
    if (age > (big ? 2.16 : small ? 0.48 : 1.04)) return;
    const { x, y, z } = e;
    if (!small) {
      const size = big ? 1.55 : 0.91,
        fade = 1 - sm(age, 0.04, big ? 0.72 : 0.49);
      const offset = big ? Math.min(age, 0.6) * 0.18 : 0;
      const cx = x + (e.vx || 0) * offset,
        cz = z + (e.vz || 0) * offset;
      if (fade > 0) {
        const bloom = 1 - Math.exp(-age * 18);
        flash(cx, y + 1.4, cz, (big ? 460 : 242) * fade);
        gas.add(cx, y, cz, size * (3.25 + 3.68 * bloom), 8, 1.56, 0.092, fade * 0.43);
        for (let i = 0; i < 7; i++) {
          const a = i * 2.41 + e.seed,
            d = size * bloom * (i + 3) * 0.131;
          const k = fade * (0.81 + 0.22 * Math.sin(a + age * 9));
          gas.add(
            cx + Math.sin(a) * d,
            y + age * 2.03 + 0.7 * Math.cos(a * 2.2) * d,
            cz + Math.cos(a) * d,
            size * (2.22 + age * 1.39),
            9.2,
            0.61 + 2.35 * k,
            0.024 + 0.28 * k,
            k,
            e.seed + 17 * i,
            age * 4.85,
          );
        }
      }
      if (age < 0.32) {
        const radius = (0.51 + age * 11) * size;
        rings.mark(x, y - 0.36, z, radius, 1, radius, still, 6 * fade, 1.86 * fade, 0.37);
      }
      const haze = sm(age, 0, 0.24) * (1 - sm(age, 0.33, big ? 2.16 : 1));
      for (let j = 0; j < (big ? 6 : 3); j++) {
        const a = e.seed + 2.42 * j,
          drift = age * (1.15 + j * 0.125);
        soot.add(
          cx + Math.cos(a) * drift,
          y + age * (1.75 + j * 0.344),
          cz + Math.sin(a) * drift,
          (1.84 + age * 2.36) * size,
          0.08 + fade * 0.52,
          0.056 + fade * 0.12,
          0.063,
          haze * 0.72,
          e.seed + 5 * j,
          age * 1.42,
        );
      }
    } else {
      const t = 1 - sm(age, 0.005, 0.14);
      gas.add(x, y, z, 1.45, 12, 4, 0.21, t);
    }
    const parts = burstProfiles.get(e) ?? debris(e, big);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i],
        t = age,
        fade = 1 - sm(t, p.life * 0.65, p.life);
      if (fade <= 0 || (reduced && i > 10)) continue;
      const after = t - p.land;
      const h = after <= 0
        ? t * (p.vy - 4.905 * t)
        : -p.above + Math.max(0, after * (p.rebound - 4.905 * after));
      const drift = (1 - Math.exp(-p.drag * t)) / p.drag;
      const tx = x + p.vx * drift,
        ty = y + h,
        tz = z + p.vz * drift;
      if (p.panel || p.wheel) {
        rot.setFromEuler(euler.set(t * (5 + p.k * 7), p.k * TAU + t * 9, t * (3 + 0.4 * i)));
        if (p.wheel) tyres.mark(tx, ty, tz, fade, fade, fade, rot, 0.019, 0.016, 0.026);
        else
          scrap.mark(
            tx,
            ty,
            tz,
            0.091 * fade,
            0.194 * fade,
            (0.2 + p.k * 0.48) * fade,
            rot,
            i % 4 === 0 ? 0.97 : 0.075,
            i % 4 === 0 ? 0.16 : 0.083,
            0.079,
          );
      } else {
        const width = (big ? 0.033 : 0.022) * fade;
        streak(
          tx,
          ty,
          tz,
          p.vx,
          after <= 0 ? p.vy - 9.81 * t : p.rebound - 9.81 * after,
          p.vz,
          (0.15 + p.k * 0.5) * fade * Math.exp(-1.9 * t),
          width,
          12,
          2 + 5 * p.k,
          0.1 + p.k * 0.58,
        );
        if (i % 3 === 0) gas.add(tx, ty, tz, width * 17, 8, 2, 0.075, fade * 0.72);
      }
    }
  }

  const origin = { x: 0, y: 0, z: 0, vx: 0, vz: 0, h: 0 };
  function exhaust(race, i, pose, time) {
    const car = race.cars[i], unit = race.battle.units[i];
    if (!pose.root.visible || unit.down) return;
    const id = pose.vehicle || 0,
      color = boost[unit.kit[0]];
    const flame = sm(car.thr, 0.21, 0.97);
    for (const s of [-1, 1]) {
      const x = s * (id === 10 ? 0.413 : 0.621),
        y = exhaustHeight(id);
      temp.set(x, y, exhaustZ(id) + 0.072).applyMatrix4(pose.root.matrix);
      gas.add(temp.x, temp.y, temp.z, 0.67 + flame * 0.31, color.r, color.g, color.b, 0.14 + 0.12 * flame);
      if (flame > 0.01) {
        const len = (0.37 + Math.sin(54 * time + 3 * s) * 0.116) * flame;
        // Струя с горячим ядром у сопла и прозрачным, мерцающим хвостом.
        for (let j = 0; j < 5; j++) {
          const t = j / 4,
            width = 0.33 - 0.16 * t;
          temp
            .set(
              x + 0.021 * t * Math.sin(53 * time + 3 * j),
              y + 0.041 * t * t,
              exhaustZ(id) + 0.083 + len * t,
            )
            .applyMatrix4(pose.root.matrix);
          gas.add(
            temp.x,
            temp.y,
            temp.z,
            width,
            color.r + 1.6 * (1 - t),
            color.g + 1.32 * (1 - t),
            color.b + 0.94 * (1 - t),
            0.91 - 0.69 * t,
            12 + s + j,
            time * 7,
          );
        }
      }
    }
    if (unit.shield) {
      const radius = 1.42 + 0.135 * Math.sin(time * 8);
      rings.mark(
        car.x,
        car.y + 0.135,
        car.z,
        radius,
        1,
        radius * 1.75,
        rot.setFromEuler(euler.set(car.p, -car.h, car.q, 'YXZ')),
        0.4,
        3.8,
        6,
      );
      gas.add(car.x, car.y + 1, car.z, 4.7, 0.09, 1, 2.7, 0.21);
    }
    if (unit.hp < 58) {
      // Берём место выброса из истории машины, чтобы шлейф огибал поворот.
      // При лёгком повреждении виден пар, при критическом — густой тёмный дым.
      const heat = sm(58 - unit.hp, 0, 51);
      const count = reduced ? 4 : 11;
      const side = car.backL + car.sideL > car.backR + car.sideR ? -0.62 : 0.62;
      const shade = 0.46 - heat * 0.41;
      for (let j = 0; j < count; j++) {
        const t = (time + (j / count) * 0.81) % 0.81;
        const past = race.sample(i, time - t, origin);
        const drift = (1 - Math.exp(-4.3 * t)) * 0.205;
        const offset = side + t * 0.38 * Math.sin(9 * t + j);
        soot.add(
          past.x + past.vx * drift + offset * Math.cos(past.h) - Math.sin(past.h),
          past.y + 0.78 + t * (1.66 + 0.73 * heat),
          past.z + past.vz * drift + offset * Math.sin(past.h) + Math.cos(past.h),
          (0.52 + t * 1.76) * (0.87 + heat * 0.31),
          shade, shade * 0.96, shade * 0.94,
          (0.058 + 0.39 * heat) * (1 - sm(t, 0.06, 0.81)),
          j * 61 + i, time * 1.11,
        );
      }
    }
  }
  function collect(e, t) {
    if (t > 0.62) return;
    const size = 0.6 + 2.5 * t,
      c = e.type === 'respawn' ? [0.72, 3, 7] : e.repair ? [0.41, 6, 2.1] : [8, 3, 0.26];
    const fade = 1 - sm(t, 0.06, 0.61);
    rings.mark(e.x, e.y - 0.26, e.z, size, 1, size, still, c[0] * fade, c[1] * fade, c[2] * fade);
    for (let j = 0; j < 14; j++) {
      const a = (j * TAU) / 14;
      const x = e.x + size * Math.cos(a),
        z = e.z + size * Math.sin(a);
      streak(x, e.y + t * (0.92 + (j % 3)), z, Math.cos(a), 2, Math.sin(a), 0.31 * fade, 0.041, ...c);
    }
  }

  return (race, cars, fill, time) => {
    for (const pool of all) pool.clear();
    light = 0;
    if (race) {
      const b = race.battle,
        me = race.cars[0];
      cars.forEach((car, i) => exhaust(race, i, car, time));
      for (const p of b.shots) {
        const { x, y, z, vx, vy, vz } = p;
        if (p.id < 3) {
          const len = 2.1;
          const norm = 1 / Math.hypot(vx, vy, vz);
          streak(
            x - vx * norm * len * 0.5,
            y - vy * norm * len * 0.5,
            z - vz * norm * len * 0.5,
            vx,
            vy,
            vz,
            len,
            0.068,
            10,
            5.19,
            0.67,
          );
          gas.add(x, y, z, 0.82, 8.35, 3.2, 0.049, 0.65);
        } else {
          rot.setFromUnitVectors(up, v.set(vx, vy, vz).normalize());
          missiles.mark(x, y, z, 1, 1, 1, rot, 1, 1, 1);
          gas.add(x - v.x * 0.64, y - v.y * 0.64, z - v.z * 0.64, 1.53, 9, 3.61, 0.3, 0.96);
          streak(x - v.x * 1.68, y - v.y * 1.68, z - v.z * 1.68, vx, vy, vz, 2.16, 0.11, 9, 1.72, 0.094);
        }
      }
      for (const e of b.events) {
        const age = (race.frame - e.at) / HZ;
        if (Math.abs(e.x - me.x) > 120 || Math.abs(e.z - me.z) > 120) continue;
        if (e.type === 'fire') {
          if (age > 0.087) continue;
          const heavy = e.id >= 3;
          const scale = heavy ? 1.92 : 1.24,
            fade = 1 - sm(age, 0.016, 0.087);
          v.set(e.vx, e.vy, e.vz).normalize();
          const c = race.cars[e.i];
          temp
            .set(e.x + c.vx * age, e.y + c.vy * age, e.z + c.vz * age)
            .addScaledVector(v, [1.78, 1.77, 1.48, 2.08, 1.68, 1.55][e.id]);
          gas.add(temp.x, temp.y, temp.z, scale, 8.1, 3.39, 0.51, fade, e.seed, time * 9);
          flash(temp.x, temp.y, temp.z, fade * (heavy ? 48 : 19));
        } else if (e.type === 'trail') {
          if (age < 0.41)
            soot.add(
              e.x,
              e.y + age * 0.63,
              e.z,
              0.45 + 1.67 * age,
              0.54,
              0.48,
              0.41,
              0.62 * (1 - sm(age, 0, 0.39)),
              e.seed,
              time * 2,
            );
        } else if (e.type === 'box' || e.type === 'respawn') collect(e, age);
        else explode(e, age);
      }
    }
    if (light > fill.intensity) {
      fill.position.copy(lamp);
      fill.color.setRGB(1, 0.34, 0.084);
      fill.intensity = light;
    }
    for (const pool of all) pool.flush();
    gas.flush();
    soot.flush();
  };
}
