import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { library, getModel, createVehicle } from '../models.js';
import { preparePanels } from '../crumple.js';
import { place } from '../car.js';
import { sample, lane, clamp, ease, mix, compounds } from './spec.js';

let kit;
export async function equipment() {
  if (!kit) kit = library('gp-pit.glb').then((nodes) => new Map(nodes.map((n) => [n.name, n.meshes])));
  return kit;
}
let street;
export function roadEquipment() {
  return (street ??= preparePanels(library));
}
function uniform(team) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 224;
  const g = canvas.getContext('2d');
  // A small white corner is the solid swatch for non-printed geometry.
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 512, 224);
  g.fillStyle = '#10131b';
  g.fillRect(3, 3, 506, 218);
  g.fillStyle = team.color;
  g.fillRect(0, 0, 512, 17);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 79px Arial';
  g.fillText(team.name.toUpperCase(), 256, 93, 460);
  g.font = 'bold 43px Arial';
  g.fillText(team.car + '    /    ' + team.numbers[0], 256, 171, 444);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 24, 24);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 16;
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: texture,
    vertexColors: true,
    metalness: 0.12,
    roughness: 0.67,
  });
}
function painted(parts, team, ring) {
  const geometries = parts.map(({ geometry, material }) => {
    const mesh = geometry.clone();
    const color = material.name === 'Uniform' ? team : material.name === 'Sidewall' ? ring : material.color;
    const pos = mesh.attributes.position;
    const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    const patch = material.name === 'TeamPatch';
    for (let i = 0; i < pos.count; i++) {
      const dz = (pos.getY(i) - 0.726) * Math.cos(0.5) - (pos.getX(i) + 0.046) * Math.sin(0.5);
      uv.setXY(i, patch ? 0.5 - pos.getZ(i) / 0.29 : 0.02, patch ? 0.5 + dz / 0.126 : 0.96);
    }
    mesh.setAttribute('uv', uv);
    const values = new THREE.BufferAttribute(new Float32Array(mesh.attributes.position.count * 3), 3);
    for (let i = 0; i < values.count; i++) values.setXYZ(i, color.r, color.g, color.b);
    mesh.setAttribute('color', values);
    if (!mesh.attributes.normal) mesh.computeVertexNormals();
    return mesh;
  });
  const result = mergeGeometries(geometries);
  for (const geo of geometries) geo.dispose();
  return result;
}
const part = (mesh, mat, parent) => {
  const o = new THREE.Mesh(mesh, mat);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
};

export function poseGT(car, c, p) {
  place(car, {
    x: p.x,
    y: p.y + 0.015,
    gy: p.y,
    z: p.z,
    p: Math.atan(p.grade) + c.acc * 0.00083,
    q: c.lat * 0.0021,
    h: p.h + c.yaw,
    st: c.steerAngle,
    dist: c.distance,
    frontL: c.front * 0.95,
    frontR: c.front * 0.48,
    backL: c.rear,
    backR: c.rear * 0.58,
    sideL: c.suspension * 0.58,
    sideR: c.suspension,
    brake: c.brake > 0.28,
    damage: Math.max(c.front, c.rear),
  });
}

export async function paddock(scene, track, team) {
  const [parts, model] = await Promise.all([equipment(), getModel(3), roadEquipment()]);
  const box = new THREE.Group(),
    crew = [],
    jacks = [];
  const base = sample(track, -36, lane(track, -36));
  box.position.set(base.x, base.y + 0.028, base.z);
  box.rotation.set(Math.atan(base.grade), -base.h, 0, 'YXZ');
  box.visible = false;
  scene.add(box);
  const shapes = new Map();
  const shadow = uniform(team);
  const color = new THREE.Color(team.color);
  function shape(name, t = 'M') {
    const id = name + (name === 'Spare' ? t : '');
    if (!shapes.has(id)) shapes.set(id, painted(parts.get(name), color, new THREE.Color(compounds[t].color)));
    return shapes.get(id);
  }
  function mechanic(direction, offset, z, axle, jack = false) {
    const mount = new THREE.Group(),
      torso = new THREE.Group(),
      arm = new THREE.Group();
    box.add(mount);
    mount.add(torso);
    part(shape('Knees'), shadow, mount);
    torso.position.set(0.085, 0.49, 0);
    part(shape('Helmet'), shadow, torso).position.set(-0.085, -0.49, 0);
    torso.add(arm);
    arm.position.set(-0.23, 0.41, 0);
    part(shape(offset || jack ? 'Carry' : 'WheelGun'), shadow, arm).position.set(0.145, -0.9, 0);
    const spare = offset ? part(shape('Spare'), shadow, box) : null;
    crew.push({ mount, torso, arm, direction, offset, z, axle, spare, jack });
  }
  for (const side of [-1, 1]) {
    for (const z of [-1.7, 1.7])
      for (const offset of [0, -1, 1]) mechanic(side, offset, z, z < 0 ? 0.804 : 0.765);
    const jack = part(shape('Jack'), shadow, box);
    jack.rotation.y = (side * Math.PI) / 2;
    jacks.push({ side, jack });
    mechanic(side, 0, 0, 0, true);
  }
  const pace = createVehicle(model);
  const beacon = new THREE.Group();
  pace.root.add(beacon);
  const flash = [],
    glow = [];
  beacon.position.set(0, 1.274, 0.13);
  for (const m of parts.get('Beacon')) {
    const mat = m.material.clone();
    part(m.geometry, mat, beacon);
    if (mat.name === 'Amber' || mat.name === 'Signal') flash.push(mat);
  }
  for (const side of [-1, 1]) {
    const lamp = new THREE.PointLight(0xff7400, 0, 5);
    lamp.position.set(side * 0.41, 0.16, 0);
    glow.push(lamp);
    beacon.add(lamp);
  }
  pace.root.visible = false;
  scene.add(pace.root);
  let startTyre = 'M';
  return {
    pace,
    update(race) {
      const car = race?.me,
        pit = car?.pitting,
        sc = race?.sc;
      const t = race?.time ?? 0;
      box.visible = !!pit && Math.abs(pit.box - car.s) < 70;
      if (box.visible) {
        const dist = pit.box - car.s;
        const service = car.service;
        const approach = pit.phase === 'stop' ? 1 : ease(Math.abs(dist), 8, 0.1);
        const clear = pit.phase === 'out' ? 1 : ease(service, 0.8, 1);
        const active = approach * (1 - clear);
        if (pit.phase === 'in') startTyre = car.tyre;
        const lift = ease(service, 0.1, 0.36) * (1 - ease(service, 0.61, 0.88));
        for (const { side, jack } of jacks) {
          jack.position.z = -side * (side > 0 ? 3.29 : 2.99);
          jack.position.x = (1 - active) * 1.99;
          jack.rotation.x = side * lift * 0.096;
        }
        for (const { mount, torso, arm, direction, offset, z, axle, spare, jack } of crew) {
          const forward = offset === 1;
          const carry = offset
            ? forward
              ? ease(service, 0.38, 0.595) * (1 - ease(service, 0.62, 0.89))
              : ease(service, 0.19, 0.34) * (1 - ease(service, 0.365, 0.54))
            : active;
          if (jack) {
            mount.position.set((1 - active) * 2.12, 0, -direction * (direction === 1 ? 3.94 : 3.64));
            mount.rotation.y = (direction * Math.PI) / 2;
          } else {
            mount.position.set(
              direction * (1.79 + 0.86 * (1 - active) + Math.abs(offset) * 0.12 - 0.13 * carry),
              0,
              z + offset * (0.83 - 0.38 * carry),
            );
            mount.rotation.y = (direction === 1 ? 0 : Math.PI) - direction * offset * 0.25 * carry;
            if (spare) {
              spare.geometry = shape('Spare', forward ? pit.type : startTyre);
              const pull = forward ? ease(service, 0.36, 0.6) : 1 - ease(service, 0.37, 0.59);
              spare.visible = forward
                ? service < 0.6 && pit.phase !== 'out'
                : service >= 0.37 || pit.phase === 'out';
              spare.position.set(
                direction * (mix(1.37, axle, pull) + 0.81 * (1 - active)),
                0.357 + lift * 0.092,
                z + offset * mix(0.92, 0, pull),
              );
            }
          }
          torso.rotation.z = -0.15 + 0.23 * carry;
          arm.rotation.z = -0.17 * lift + 0.065 * active * Math.sin(t * 84);
        }
      }
      pace.root.visible = !!sc;
      if (sc) {
        const amber = sc.phase !== 'restart';
        for (const lamp of flash) {
          const lit = amber ? lamp.name === 'Amber' : lamp.name === 'Signal';
          lamp.emissive.copy(lamp.color);
          lamp.emissiveIntensity = lit ? (Math.sin(31 * t) > 0.1 ? 7 : 0.2) : 0;
        }
        glow.forEach((g, i) => {
          g.intensity = amber && Math.sin(t * 26 + i * Math.PI) > 0.16 ? 4 : 0;
        });
        poseGT(
          pace,
          {
            yaw: 0,
            steerAngle: 0,
            distance: sc.s,
            acc: 0,
            lat: 0,
            brake: 0,
            front: 0,
            rear: 0,
            suspension: 0,
          },
          sample(track, sc.s, sc.d),
        );
      }
    },
    dispose() {
      shadow.map.dispose();
      shadow.dispose();
      for (const geo of shapes.values()) geo.dispose();
      scene.remove(box, pace.root);
      pace.release();
      for (const m of beacon.children) m.material?.dispose();
    },
  };
}
