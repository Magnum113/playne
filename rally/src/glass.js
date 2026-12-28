// Геометрия осколков Voronoi готовится при загрузке, а не в кадре удара.
// В одном буфере собраны разные полигоны с индивидуальными центрами вращения.
import * as THREE from 'three';
import { DestructibleMesh, FractureOptions } from '@dgreenheck/three-pinata';
import { hash, clamp } from './course.js';
import { road } from './circuit.js';

function split(where, count, seed) {
  const slab = new THREE.BoxGeometry(1.68, 2.78, 0.086);
  const surface = new THREE.MeshBasicMaterial();
  const mesh = new DestructibleMesh(slab, surface, surface);
  const point = new THREE.Vector3(where, -0.82, -0.043);
  const prepared = mesh.fracture(
    new FractureOptions({
      fractureMethod: 'voronoi',
      fragmentCount: count,
      seed,
      voronoiOptions: { mode: '2.5D', projectionAxis: 'z', impactPoint: point, impactRadius: 0.57 },
    }),
  );
  const coords = [],
    centres = [],
    values = [];
  for (const [j, obj] of prepared.entries()) {
    const src = obj.geometry,
      va = src.attributes.position;
    for (let i = 0; i < (src.index?.count ?? va.count); i++) {
      const n = src.index ? src.index.getX(i) : i;
      coords.push(va.getX(n), va.getY(n), va.getZ(n));
      centres.push(...obj.position.toArray());
      values.push(hash(j + seed), hash(j * 253 + 16), hash(j * 3 + 100));
    }
    src.dispose();
  }
  slab.dispose();
  surface.dispose();
  const geo = new THREE.BufferGeometry();
  for (const [label, seq] of Object.entries({ position: coords, centre: centres, rnd: values }))
    geo.setAttribute(label, new THREE.Float32BufferAttribute(seq, 3));
  return geo;
}
const vertexShader = `
  attribute vec3 centre,rnd;
  uniform vec3 carry,stretch;
  uniform float age,floorY,smallPane;
  varying float glint;
  mat2 twist(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
  void main(){
    float t=max(0.,age);
    float flight=t*(1.-.17*min(1.6,t));
    float size=1.-smoothstep(1.51,2.21,t);
    vec3 local=position*stretch*size;
    local.xy=twist(flight*(rnd.x-.5)*23.)*local.xy;
    local.xz=twist(flight*(rnd.y-.5)*19.)*local.xz;
    local.yz=twist(flight*(rnd.z-.5)*14.)*local.yz;
    vec3 origin=(modelMatrix*vec4(centre*stretch,1.)).xyz;
    vec3 v=vec3((rnd.x-.5)*6.7+centre.x*1.52,1.3+rnd.z*4.8,1.3+rnd.y*6.4);
    v.z*=1.-smallPane*1.7;
    vec3 world=origin+carry*(1.-exp(-t*1.62))*.56 + mat3(modelMatrix)*v*flight;
    float lift=world.y-floorY-9.2*t*t;
    // Отскок по нормали с потерей энергии, затем осколок ложится плашмя.
    float fall=(v.y+sqrt(v.y*v.y+36.8*max(0.,origin.y-floorY)))/18.4;
    float b=max(0.,t-fall);
    float ground=max(0.,b*(.28*(v.y+4.)-9.2*b));
    world.y=floorY+(t<fall?max(0.,lift):ground);
    local.y*=1.-.95*smoothstep(fall,fall+.37,t);
    world+=mat3(modelMatrix)*local;
    glint=.5+.5*sin(rnd.z*54.+flight*(19.+13.*rnd.y));
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;
const fragmentShader = `
  varying float glint;
  void main(){
    vec3 light=mix(vec3(.08,.255,.39),vec3(2.2,3.8,4.3),pow(glint,4.));
    gl_FragColor=vec4(light,.42+.45*glint);
  }`;
export function glassShower(scene) {
  const shapes = [-0.53, 0, 0.53].map((x, i) => split(x, 19, 531 + 17 * i));
  // Все четыре окна могут разбиться в одном кадре. Геометрия общая,
  // у каждого осколочного поля своё время и направление удара.
  const pool = Array.from({ length: 12 }, (_, i) => pane(shapes[i % shapes.length]));
  let used = 0;
  function pane(geo) {
    const o = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          floorY: { value: 0 },
          age: { value: 0 },
          smallPane: { value: 0 },
          carry: { value: new THREE.Vector3() },
          stretch: { value: new THREE.Vector3() },
        },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        forceSinglePass: true,
      }),
    );
    o.frustumCulled = o.visible = false;
    scene.add(o);
    return o;
  }
  function one(geo, x, y, z, yaw, age, ground, vx, vz, small) {
    if (used === pool.length) return;
    const o = pool[used++];
    o.geometry = geo;
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    const u = o.material.uniforms;
    u.age.value = age;
    u.floorY.value = ground + 0.048;
    u.smallPane.value = small ? 1 : 0;
    u.carry.value.set(vx, 0, vz);
    if (small) u.stretch.value.set(0.31, 0.123, 0.36);
    else u.stretch.value.set(1, 1, 1);
    o.visible = true;
  }
  return {
    clear() {
      used = 0;
      for (const m of pool) m.visible = false;
    },
    show(h, t) {
      if (h.kind === 'Window') {
        const p = road(h.s, h.d),
          yaw = -p.angle - Math.sign(h.d) * Math.PI * 0.5;
        const along = (h.x - p.x) * Math.cos(yaw) - (h.z - p.z) * Math.sin(yaw);
        for (let i = -1; i <= 1; i++) {
          const a = i * 1.72;
          const variant = clamp(1 + Math.round((along - a) * 1.75), 0, 2);
          one(
            shapes[variant],
            p.x + a * Math.cos(yaw),
            p.y + 1.804,
            p.z - a * Math.sin(yaw),
            yaw,
            Math.max(0, t - Math.abs(a - along) * 0.015),
            p.y,
            h.vx * 0.36,
            h.vz * 0.36,
            false,
          );
        }
      }
      if (h.glass) {
        one(shapes[1], h.x, h.y + 0.74, h.z, -h.h, t, h.y, h.vx * 0.48, h.vz * 0.48, true);
      }
    },
  };
}
