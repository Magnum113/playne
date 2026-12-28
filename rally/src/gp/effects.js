import * as THREE from 'three';
import { U, V, hash } from '../world.js';
import { obstacles } from '../circuit.js';
import { planarReflection } from '../reflection.js';
import { impacts } from '../impacts.js';
import { moisture } from '../asphalt.js';
import { spray } from '../car.js';
import { axles } from '../tyres.js';
import { pitDistance, pitPath, BOX } from './pit.js';
import { clamp, ease, mod, sample, port } from './spec.js';
import { onPitApron } from './tracks.js';

const fracZ = (s) => mod(s + 350, 1200) - 350;
function drying(s) {
  const x = fracZ(s);
  return ease(x, -145, -92) * (1 - ease(x, 135, 202));
}

// Water uses one oblique camera for the currently visible section, following
// the grade under the car. Dry stretches require no extra scene render.
export function reflections(R, scene, cam, track, world) {
  const city = track === port;
  const surfaces = city ? [world.strip] : world.roadMeshes;
  const available = { value: 0 };
  const proxy = {
    set visible(v) {
      for (const o of surfaces) {
        if (!v) {
          o.userData.wasVisible = o.visible;
          o.visible = false;
        } else o.visible = o.userData.wasVisible;
      }
    },
  };
  const mirror = planarReflection(R, scene, cam, proxy);
  if (!city) {
    const road = world.roadMaterial;
    const init = road.onBeforeCompile;
    const id = road.customProgramCacheKey();
    road.customProgramCacheKey = () => id + '-reflection';
    road.onBeforeCompile = function (sh, renderer) {
      init.call(this, sh, renderer);
      Object.assign(sh.uniforms, { gpMirror: U.tRefl, reflectionMatrix: U.RM, reflectionOn: available });
      sh.fragmentShader =
        'uniform sampler2D gpMirror; uniform mat4 reflectionMatrix; uniform float reflectionOn;\n' +
        sh.fragmentShader
          .replace(
            '/* GP_PUDDLES */',
            `
          float afterRain=mod(s+350.,1200.)-350.;
          float moisture=max(wet, .47*smoothstep(-145.,-92.,afterRain)*(1.-smoothstep(135.,202.,afterRain)));
          float waterLayer=(.12*wet+.86*pond*moisture)*(1.-verge);
          diffuseColor.rgb*=1.-.33*wet-.32*waterLayer;
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          float closeToMirror=1.-smoothstep(42.,86.,length(vViewPosition));
          if (reflectionOn>0. && closeToMirror>0. && waterLayer>.002){
            vec4 r=reflectionMatrix*vec4(gpPos,1.);
            vec2 uv=r.xy/r.w;
            float bounds=smoothstep(.0,.04,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
            vec2 jitter=grainTile.rg-.5;
            float blur=.0013+.0042*roughnessFactor;
            uv+=jitter*(.004+.008*roughnessFactor);
            vec3 col=texture2D(gpMirror,uv).rgb*.60+
              texture2D(gpMirror,uv+vec2(-blur,blur)).rgb*.20+
              texture2D(gpMirror,uv+vec2(blur,-blur)).rgb*.20;
            float grazing=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
            outgoingLight=mix(outgoingLight,col,min(.91,bounds*closeToMirror*waterLayer*(.14+1.24*grazing)));
          }
          #include <opaque_fragment>
        `,
          );
    };
  }
  return {
    target: mirror.target,
    mirror,
    prepare(s, d, water, menu) {
      if (city) world.visibleWater.value = 1;
      else world.roadMaterial.roughness = 0.88 - 0.4 * water;
      const area = s >= 0 ? mod(s, track.length) : s;
      const visible = city || water > 0.015 || drying(area) || drying(area + 60) || menu;
      available.value = visible ? 1 : 0;
      if (!visible) return;
      const p = sample(track, s, d);
      mirror.planePoint.set(p.x, p.y + 0.008, p.z);
      mirror.normal.set(-Math.sin(p.h) * p.grade, 1, Math.cos(p.h) * p.grade).normalize();
      mirror.prepare();
      return mirror.render;
    },
  };
}

let shadowMaterial;
export function contactShadow(root) {
  if (!shadowMaterial) {
    const n = 128,
      data = new Uint8Array(n * 2 * n * 4);
    for (let i = 0; i < n * 2; i++)
      for (let j = 0; j < n; j++) {
        const x = Math.abs((j / n - 0.5) * 3.2),
          z = (0.5 - i / (2 * n)) * 6.4;
        const body = Math.exp(
          -((Math.max(0, x - 0.49) / 0.37) ** 2 + (Math.max(0, Math.abs(z) - 1.51) / 0.51) ** 2),
        );
        const wheel = Math.exp(
          -(((x - (z < 0 ? 0.804 : 0.77)) / 0.265) ** 2 + ((Math.abs(z) - 1.7) / 0.36) ** 2),
        );
        const k = (i * n + j) * 4;
        data[k + 3] = 255 * clamp(0.64 * body + 0.69 * wheel);
      }
    const map = new THREE.DataTexture(data, n, n * 2);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    shadowMaterial = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  }
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.4), shadowMaterial);
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = 0.024;
  root.add(shade);
  return shade;
}

// Record a short, fixed-size window for physical wheel contacts. Particles
// spawned in the past stay attached to their world-space emission point.
export function rolling(scene, track, world, mobile) {
  const portCity = track === port;
  const course = portCity ? impacts(scene, world) : null;
  let active,
    grid,
    bursts = [],
    water = 0;
  const records = [];
  const grass = (s, d) => (Math.abs(d) > track.width / 2 + 0.92 ? 0 : Math.max(water, 0.19 * drying(s)));
  const trail = spray(scene, portCity ? moisture : grass, 11);
  const history = 96;
  const raw = { cars: [], sample: read, grid: [], hits: [] };
  function read(i, t, to) {
    const index = Math.max(0, Math.min(active.tick, Math.round(t * 60)));
    const o = records[i][index % history] ?? raw.cars[i];
    return to ? Object.assign(to, o) : o;
  }
  function tick(r) {
    if (active !== r) {
      active = r;
      grid = r.cars.map((c) => c.vehicle);
      records.length = 0;
      raw.cars.length = 0;
      raw.hits.length = 0;
      raw.grid = grid.map((v) => (v >= 11 ? 10 : v));
      raw.broken = r.removed;
      for (const c of r.cars) records.push([]);
    }
    raw.time = r.time;
    water = r.water;
    for (const c of r.cars) {
      const o = (records[c.id][r.tick % history] ??= {});
      const p = sample(track, c.s, c.d);
      const h = p.h + c.yaw;
      const s = c.s,
        d = c.d,
        v = c.v,
        gy = p.y;
      const [f, b] = axles[c.single ? 10 : c.vehicle];
      o.s = s;
      // Spray uses the lateral distance from the local road centre. The
      // paved pit lane must not be interpreted as gravel or a wall scrape.
      const inLane = c.pitting || onPitApron(track, s, d);
      o.d = inLane ? 0 : d;
      o.x = p.x;
      o.z = p.z;
      o.y = o.gy = gy;
      o.h = h;
      o.v = v;
      o.vx = Math.sin(h) * v;
      o.vz = -Math.cos(h) * v;
      o.offAngle = c.yaw;
      o.rub = inLane ? 0 : clamp(Math.abs(d) - track.width * 0.5) * 0.24;
      o.sl = c.slip;
      o.skid = c.skid;
      o.st = c.steer;
      o.air = 0;
      o.floorFL = o.floorFR = gy + p.grade * f;
      o.floorRL = o.floorRR = gy - p.grade * b;
      o.touchRR = o.touchRL = o.touchFR = o.touchFL = c.wheel ? 0 : 1;
      raw.cars[c.id] = o;
    }
    if (!course) return;
    for (const e of r.events)
      if (e.kind === 'prop') {
        raw.hits.push({
          ...e,
          i: e.car,
          time: r.time,
          sign: Math.sign(e.d),
          energy: clamp(e.v / 54),
          kind: obstacles[e.id].type,
        });
      }
    while (raw.hits.length && raw.hits[0].time < r.time - 2.23) raw.hits.shift();
  }
  return {
    tick,
    render(r, eye) {
      if (r && active !== r) tick(r);
      if (course) course(r ? raw : null, eye);
      trail.o.visible =
        !!r &&
        r.time > 0 &&
        trail.set(read, r.cars.length, r.time, eye, mobile ? 0.39 : 0.76, bursts, grid) > 0;
      return raw.cars;
    },
  };
}

// One draw call for rain. The cell follows the camera, with perspective speed,
// wind, and sub-pixel fading for far drops.
export function rain(scene, mobile) {
  const count = mobile ? 950 : 2100;
  const path = new Float32Array(count * 6);
  for (let i = 0; i < count; i++)
    for (let j = 0; j < 2; j++) {
      const k = 6 * i + j * 3;
      path[k] = hash(i) * 28 - 14 + 0.026 * j;
      path[k + 1] = hash(i + 2333) * 15;
      path[k + 2] = hash(i + 5721) * 35 - 24;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(path, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: U.time, power: { value: 0 }, speed: { value: 0 } },
    vertexShader: `
      uniform float time,power,speed; varying float alpha;
      void main(){
        float q=mod(float(gl_VertexID),2.);
        vec3 p=position;
        p.y=mod(p.y-time*20.,15.)-4.-q*.23;
        p.z=mod(p.z+time*speed*.6,35.)-33.+q*speed*.0055;
        p.x+=sin(time*2.+p.z*.11)*.32;
        alpha=power*.36*smoothstep(1.5,4.,-p.z)*(1.-smoothstep(7.,32.,-p.z));
        gl_Position=projectionMatrix*vec4(p,1.);
      }`,
    fragmentShader: 'varying float alpha; void main(){gl_FragColor=vec4(.71,.81,1.,alpha);}',
  });
  const drops = new THREE.LineSegments(geo, mat);
  drops.frustumCulled = false;
  drops.renderOrder = 19;
  scene.add(drops);
  return (water, speed) => {
    drops.visible = water > 0.08;
    mat.uniforms.power.value = water;
    mat.uniforms.speed.value = speed;
  };
}

// Separate the wheel, wing and carbon fragments at the contact point.
// Fixed pools also cover the small sparks when the plank touches a kerb.
export function debris(scene, track, parts) {
  const temp = new THREE.Object3D();
  const objects = [];
  for (const name of ['Chip', 'Fin', 'Spare']) {
    const groups = [];
    for (const { geometry, material } of parts.get(name)) {
      const mat = material.clone();
      if (mat.name === 'Uniform') mat.color.set(0xffffff);
      const mesh = new THREE.InstancedMesh(geometry, mat, name === 'Chip' ? 180 : 14);
      // Set up the final shader variant before the first impact.
      if (mat.name === 'Uniform') mesh.setColorAt(0, mat.color);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      groups.push(mesh);
    }
    objects.push(groups);
  }
  const lines = new THREE.BufferGeometry();
  const coords = new THREE.BufferAttribute(new Float32Array(400 * 6), 3);
  coords.setUsage(THREE.DynamicDrawUsage);
  lines.setAttribute('position', coords);
  const sparks = new THREE.LineSegments(
    lines,
    new THREE.LineBasicMaterial({ color: new THREE.Color(6, 1.9, 0.35) }),
  );
  sparks.frustumCulled = false;
  sparks.visible = false;
  scene.add(sparks);
  const events = [];
  const hue = new THREE.Color();
  // Only upload the ranges used by visible particles this frame.
  function upload(attribute, count) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }
  let active;
  function tick(r) {
    if (active !== r) {
      active = r;
      events.length = 0;
    }
    // A scrape only emits short-lived sparks. It must not flush persistent
    // bodywork from the pool when the field runs over the same kerb.
    let alive = 0;
    for (const event of events) if (r.time - event.born < (event.skid ? 0.48 : 3.54)) events[alive++] = event;
    events.length = alive;
    for (const event of r.events)
      if (event.kind === 'crash') {
        const c = r.cars[event.id];
        events.push({
          ...event,
          born: r.time,
          color: c.team?.color || '#46454c',
          pose: sample(track, event.s, event.d),
        });
      }
    if (r.tick % 8 === 0)
      for (const c of r.cars)
        if (
          c.single &&
          !c.pitting &&
          !c.dnf &&
          events.length < 54 &&
          c.v > 36 &&
          (Math.abs(Math.abs(c.d) - track.width * 0.5 - 0.4) < 0.58 ||
            c.front > 0.67 ||
            (c.v > 84 && hash(c.id + r.tick) > 0.82))
        ) {
          events.push({
            born: r.time,
            s: c.s,
            d: c.d,
            v: c.v,
            skid: true,
            impact: 3,
            pose: sample(track, c.s, c.d),
          });
        }
    if (events.length > 64) events.splice(0, events.length - 64);
  }
  function frame(r, eye) {
    let n = 0;
    for (const set of objects) for (const row of set) row.count = 0;
    if (r)
      for (const event of events) {
        const p = event.pose;
        if (eye.distanceToSquared(p) > 140 ** 2) continue;
        const age = Math.max(0, r.time - event.born);
        const sx = Math.sin(p.h),
          sz = -Math.cos(p.h),
          side = event.side || 1;
        const shift = event.skid ? -1.26 : event.location === 'rear' ? -2.03 : 1.9;
        const startX = p.x + sx * shift - sz * side * (event.skid ? 0.42 : 0.74);
        const startZ = p.z + sz * shift + sx * side * (event.skid ? 0.42 : 0.74);
        if (age < 0.47)
          for (let k = 0; k < (event.skid ? 9 : 35) && n + 2 <= coords.count; k++) {
            const w = k * 13.8 + event.s;
            const burn = 0.18 + hash(w) * 0.29;
            if (age > burn) continue;
            const along = event.v * (0.21 + hash(w + 4) * 0.38);
            const sideways = (hash(w + 1) - 0.5) * (event.skid ? 2 : 11);
            const vx = along * sx - sideways * sz,
              vz = along * sz + sideways * sx,
              vy = hash(w + 7) * (event.skid ? 1.7 : 4);
            for (let j = 0; j < 2; j++) {
              const a = Math.max(0, age - 0.019 * j);
              coords.setXYZ(
                n++,
                startX + vx * a,
                p.y + 0.065 + p.grade * along * a + Math.max(0, a * vy - 4.9 * a * a),
                startZ + vz * a,
              );
            }
          }
        if (event.skid) continue;
        hue.set(event.color);
        const count = Math.floor(2 + event.impact * 0.63);
        for (let j = 0; j < count; j++) {
          const type = j === 0 && event.wheel ? 2 : j < 2 && event.part ? 1 : 0;
          const set = objects[type];
          if (set[0].count >= set[0].instanceMatrix.count) {
            if (type === 0) break;
            continue;
          }
          const seed = j * 31.92 + event.s;
          const vy = 1.44 + hash(seed) * 4;
          const drop = vy * 0.2038;
          const bounce = clamp(age - drop, 0, 0.47 * drop);
          const dx = (hash(seed + 14) - 0.5) * 7.5;
          const dz = event.v * (0.36 + 0.32 * hash(seed + 1));
          const elapsed = Math.min(drop, age) + 0.63 * bounce + 0.21 * clamp(age - drop * 1.47, 0, 1.1);
          const x = startX + (sx * dz - sz * dx) * elapsed,
            z = startZ + (sz * dz + sx * dx) * elapsed;
          const y =
            sample(track, event.s + shift + dz * elapsed).y +
            (type === 2 ? 0.35 : 0.052) +
            Math.max(0, age * (vy - 4.905 * age), bounce * (vy * 0.47 - 4.905 * bounce));
          temp.position.set(x, y, z);
          temp.rotation.set(
            elapsed * (5 + 19 * hash(seed + 2)),
            -p.h + elapsed * 4.8,
            elapsed * (type === 2 ? 0.39 : 7),
          );
          temp.scale.setScalar(1 - ease(age, 2.95, 3.54));
          temp.updateMatrix();
          for (const row of set) {
            if (row.material.name === 'Uniform') row.setColorAt(row.count, hue);
            row.setMatrixAt(row.count++, temp.matrix);
          }
        }
      }
    for (const set of objects)
      for (const mesh of set) {
        mesh.visible = mesh.count > 0;
        if (mesh.visible) {
          upload(mesh.instanceMatrix, mesh.count);
          if (mesh.instanceColor) upload(mesh.instanceColor, mesh.count);
        }
      }
    lines.setDrawRange(0, n);
    sparks.visible = n > 0;
    if (n) upload(coords, n);
  }
  return { tick, frame };
}

export function brakeLine(scene, track) {
  const tip = new THREE.BufferGeometry();
  tip.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-0.54, 0, 0.21, 0, 0, -0.96, 0.54, 0, 0.21, 0.54, 0, 0.83, 0, 0, -0.24, -0.54, 0, 0.83],
      3,
    ),
  );
  tip.setIndex([0, 5, 4, 0, 4, 1, 1, 4, 3, 1, 3, 2]);
  const arrows = new THREE.InstancedMesh(
    tip,
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.51,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
    40,
  );
  arrows.frustumCulled = false;
  arrows.material.forceSinglePass = true;
  arrows.setColorAt(0, new THREE.Color());
  scene.add(arrows);
  const o = new THREE.Object3D();
  const aqua = new THREE.Color('#52ffe2'),
    amber = new THREE.Color('#ff9c36'),
    red = new THREE.Color('#ff283e'),
    purple = new THREE.Color(1.38, 0.68, 2.42);
  return (r) => {
    arrows.visible = false;
    if (!r || r.done) return;
    const c = r.me,
      g = c.guide;
    const distance = c.request ? pitDistance(r) : Infinity;
    if (c.pitting || distance < 275) {
      const entry = track.pitSide * (track.width / 2 - 1.6);
      const start = c.s + distance;
      const line = distance ? start + track.pitIn : c.lap * track.length;
      const pit = c.pitting || { start, line, from: distance ? entry : c.d, box: line + BOX };
      const gap = pit.box - c.s;
      if (pit.phase === 'stop' || Math.abs(gap) < 19) return;
      arrows.count = 0;
      arrows.material.opacity = 0.83;
      const path = (s) =>
        s < pit.start ? entry * ease(s, pit.start - 140, pit.start - 44) : pitPath(track, s, pit);
      const from = Math.ceil((c.s + 4) / 4) * 4;
      for (let i = 0; i < 34; i++) {
        const s = from + i * 4;
        if (s > pit.line + track.pitOut || (gap > 0 && s > pit.box - 4.3)) break;
        const d = path(s),
          p = sample(track, s, d);
        const turn = Math.atan((path(s + 1) - path(s - 1)) * 0.5);
        o.position.set(p.x, p.y + 0.055, p.z);
        o.rotation.set(Math.atan(p.grade), -p.h - turn, 0, 'YXZ');
        const size = 1.48 - 0.019 * i;
        o.scale.set(size, 1, 1.27);
        o.updateMatrix();
        arrows.setMatrixAt(i, o.matrix);
        arrows.setColorAt(i, i % 4 === Math.floor(r.time * 6) % 4 ? aqua : purple);
        arrows.count++;
      }
      arrows.visible = arrows.count > 0;
      arrows.instanceMatrix.needsUpdate = arrows.instanceColor.needsUpdate = true;
      return;
    }
    if (r.config.pro) return;
    arrows.visible = true;
    arrows.count = 40;
    arrows.material.opacity = 0.49;
    const from = Math.ceil((c.s + 6) / 4.2) * 4.2;
    for (let i = 0; i < 40; i++) {
      const s = from + i * 4.2,
        idx = g.index(s);
      const cur = sample(track, s),
        next = sample(track, s + 25);
      const offset = clamp(cur.curvature * 260 - next.curvature * 105, -2.62, 2.62);
      const p = sample(track, s, offset);
      const target = r.recommend(c, idx);
      o.position.set(p.x, p.y + 0.032, p.z);
      o.rotation.set(Math.atan(p.grade), -p.h, 0, 'YXZ');
      o.scale.set(1 - i / 47, 1, 1);
      o.updateMatrix();
      arrows.setMatrixAt(i, o.matrix);
      arrows.setColorAt(i, target < c.v - 5 ? red : target < c.v + 4 ? amber : aqua);
    }
    arrows.instanceMatrix.needsUpdate = true;
    arrows.instanceColor.needsUpdate = true;
  };
}
