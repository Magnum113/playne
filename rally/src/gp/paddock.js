import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { library, getModel, createVehicle } from '../models.js';
import { solidPart } from '../shadows.js';
import { preparePanels } from '../crumple.js';
import { place } from '../car.js';
import { sample } from './spec.js';
import { pitCrew } from './crew.js';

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
  const damage = car.coat?.state;
  const frontR = damage?.frontSide > 0;
  const rearR = damage?.rearSide > 0;
  const left = damage?.flank < 0;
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
    frontL: c.front * (frontR ? 0.48 : 0.95),
    frontR: c.front * (frontR ? 0.95 : 0.48),
    backL: c.rear * (rearR ? 0.58 : 1),
    backR: c.rear * (rearR ? 1 : 0.58),
    sideL: c.suspension * (left ? 1 : 0.58),
    sideR: c.suspension * (left ? 0.58 : 1),
    brake: c.brake > 0.28,
    damage: Math.max(c.front, c.rear),
  });
}

export async function paddock(scene, track, team, player) {
  const [parts, model] = await Promise.all([equipment(), getModel(3), roadEquipment()]);
  const box = new THREE.Group();
  box.visible = false;
  scene.add(box);
  const shapes = new Map();
  const shadow = uniform(team);
  const color = new THREE.Color(team.color);
  function shape(name) {
    if (!shapes.has(name)) shapes.set(name, painted(parts.get(name), color, new THREE.Color('#ffdc50')));
    return shapes.get(name);
  }
  const crew = pitCrew(box, track, player, shape, shadow);
  const pace = createVehicle(model);
  const beacon = new THREE.Group();
  pace.root.add(beacon);
  const flash = [],
    glow = [];
  beacon.position.set(0, 1.274, 0.13);
  for (const m of parts.get('Beacon')) {
    const mat = m.material.clone();
    solidPart(part(m.geometry, mat, beacon));
    if (mat.name === 'Amber' || mat.name === 'Signal') flash.push(mat);
  }
  // Changing the light count recompiles every PBR material on the circuit.
  // The emissive lenses and their local halos leave the scene lights constant.
  const pixels = new Uint8Array(32 * 32 * 4).fill(255);
  for (let i = 0; i < 32 * 32; i++) {
    const r = Math.hypot((i % 32) - 15.5, (i >> 5) - 15.5) / 16;
    pixels[i * 4 + 3] = 255 * Math.max(0, 1 - r) ** 2.8;
  }
  const halo = new THREE.DataTexture(pixels, 32, 32);
  halo.minFilter = halo.magFilter = THREE.LinearFilter;
  halo.needsUpdate = true;
  for (const side of [-1, 1]) {
    const lamp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: halo,
        color: new THREE.Color(4.5, 1.15, 0.08),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    lamp.position.set(side * 0.41, 0.12, 0.085);
    lamp.scale.set(1.43, 0.99, 1);
    glow.push(lamp);
    beacon.add(lamp);
  }
  pace.root.visible = false;
  scene.add(pace.root);
  return {
    pace,
    update(race) {
      const car = race?.me,
        pit = car?.pitting,
        sc = race?.sc;
      const t = race?.time ?? 0;
      box.visible = !!pit && Math.abs(pit.box - car.s) < 70;
      if (box.visible) crew.pose(car);
      pace.root.visible = !!sc;
      if (sc) {
        const amber = sc.phase !== 'restart';
        for (const lamp of flash) {
          const lit = amber ? lamp.name === 'Amber' : lamp.name === 'Signal';
          lamp.emissive.copy(lamp.color);
          lamp.emissiveIntensity = lit ? (Math.sin(31 * t) > 0.1 ? 7 : 0.2) : 0;
        }
        glow.forEach((g, i) => {
          g.visible = amber && Math.sin(t * 26 + i * Math.PI) > 0.16;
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
      crew.dispose();
      shadow.map.dispose();
      shadow.dispose();
      for (const geo of shapes.values()) geo.dispose();
      scene.remove(box, pace.root);
      pace.release();
      halo.dispose();
      for (const m of beacon.children) m.material?.dispose();
    },
  };
}
