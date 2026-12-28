import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { library } from '../models.js';
import { WHEEL_OFF, WHEEL_ON } from './pit.js';
import { teams } from './teams.js';
import { opaqueShadow } from '../shadows.js';
import { retainModel } from '../model-memory.js';
import { coating } from '../road-detail.js';
import { livery, rubber } from './coats.js';
import { shadeMaterial, unshaded } from '../occlusion.js';
import { paintSurface, tyreSurface, tireNormals, lampSurface, clearcoatProperties } from './finish.js';

let pending, parts;
const cars = new Map(),
  tyres = new Map();
export const hubs = [
  [-0.804, 0.3525, -1.7],
  [0.804, 0.3525, -1.7],
  [-0.765, 0.355, 1.7],
  [0.765, 0.355, 1.7],
];
const frontHinge = [0, 0.148, -2.35],
  rearHinge = [0, 0.774, 2.057];

export async function loadCars() {
  pending ??= library('gp26.glb')
    .then((nodes) => {
      parts = new Map(nodes.map((n) => [n.name, n.meshes[0].geometry]));
      const beam = new THREE.BoxGeometry(0.104, 0.147, 0.009);
      beam.translate(0, 0.313, 2.179);
      unshaded(beam);
      parts.set('Lamp', beam);
    })
    .catch((error) => {
      pending = null;
      throw error;
    });
  return pending;
}
function atlas(image) {
  const t = new THREE.CanvasTexture(image);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 16;
  return t;
}
function compound(code) {
  if (!tyres.has(code)) {
    const map = atlas(rubber(code));
    map.name = code;
    tyres.set(code, map);
  }
  return tyres.get(code);
}

// Prepare the tread and relief together. The first pair of rain tyres
// otherwise triggers a canvas readback in the middle of a service frame.
export function warmTyres(renderer, types) {
  for (const code of types) {
    const map = compound(code);
    renderer.initTexture(map);
    renderer.initTexture(tireNormals(map));
  }
}

// The wheel leaving the hub has the very same Blender geometry and rotation
// as the attached one. It gets an independent material, so changing compounds
// cannot repaint a used wheel already in a mechanic's hands.
export function spareSet(car, parent) {
  const state = new THREE.Vector3();
  const material = tyreSurface(compound('M'), state);
  const wheels = hubs.map((_, i) => {
    const mesh = new THREE.Mesh(car.root.children[i + 1].geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  });
  return {
    wheels,
    fit(code, wear, wet, grime = 0) {
      state.set(wear, wet, grime);
      if (material.map.name === code) return;
      material.map = compound(code);
      material.normalMap = tireNormals(material.map);
    },
    dispose: () => material.dispose(),
  };
}

// Two complete nose assemblies. Use the same hinge as the rendered car at
// the hand-off, and keep the discarded wing beside its own mechanic.
export function spareNose(car, parent, used) {
  const coat = car.coat;
  const wear = new THREE.Vector2();
  const surface = new THREE.Vector3();
  const material = paintSurface(car.root.children[5].material.map, wear, surface);
  const nose = new THREE.Group();
  const origin = new THREE.Vector3(...frontHinge);
  const parts = [5, 6].map((i) => {
    const mesh = new THREE.Mesh(car.root.children[i].geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.copy(origin).negate();
    return mesh;
  });
  const base = new THREE.Group(),
    flap = new THREE.Group();
  base.position.copy(origin);
  base.add(parts[0], flap);
  flap.add(parts[1]);
  nose.add(base);
  parent.add(nose);
  return {
    nose,
    fit(car) {
      const damage = used ? car.pitting.damage : 0;
      base.rotation.set(damage * 0.11, damage * 0.21, damage * 0.064, 'YXZ');
      flap.rotation.x = -damage * 0.47;
      wear.set(damage, 0);
      surface.set(0, car.water, used ? coat.state.dust : 0);
    },
    dispose: () => material.dispose(),
  };
}

// Развёртки в координатах Blender разделены по деталям. Сворачиваем кузов и
// механизмы в статические буферы один раз для каждого сочетания шасси и LOD.
function geometry(id, low) {
  const lod = low ? 'L' : 'H',
    key = lod + id;
  if (cars.has(key)) return cars.get(key);
  const piece = (name) => parts.get(lod + name);
  const body = mergeGeometries([piece('Shared'), piece('Body' + id)]);
  const pieces = [
    body,
    piece('TyreF'),
    piece('TyreF'),
    piece('TyreR'),
    piece('TyreR'),
    piece('Front'),
    piece('FrontFlap'),
    piece('Rear'),
    piece('RearFlap'),
    parts.get('Lamp'),
  ];
  let result = pieces;
  if (low) {
    // Здесь колёса ещё в локальных координатах ступиц. Все вершины получают
    // индекс подвижного узла, поэтому весь болид укладывается в один draw call.
    result = mergeGeometries(pieces);
    const index = new Uint8Array(result.attributes.position.count);
    let at = 0;
    for (let i = 0; i < pieces.length; i++) {
      const n = pieces[i].attributes.position.count;
      index.fill(i, at, at + n);
      at += n;
    }
    result.setAttribute('joint', new THREE.BufferAttribute(index, 1));
    result.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.85);
  } else {
    // Вторая развёртка сохраняет масштаб переплетения вне зависимости от
    // площади номерной наклейки или однотонного образца в первой.
    for (const i of [0, 5, 6, 7, 8]) {
      const mesh = pieces[i];
      if (mesh.attributes.uv1) continue;
      const pos = mesh.attributes.position;
      const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k),
          y = pos.getY(k),
          z = pos.getZ(k);
        uv.setXY(k, z * 2.4 + x * 0.4, y * 2.4 + x * 2.3);
      }
      mesh.setAttribute('uv1', uv);
    }
  }
  cars.set(key, result);
  return result;
}

// The depth pass follows the same hubs, adjustable wings and breakages
// as the colour pass. Keep the whole rival in a single draw per pass.
function rivalShadow(rig) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.customProgramCacheKey = () => 'gp26-grid-depth';
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.gpRig = { value: rig };
    shader.vertexShader =
      'uniform mat4 gpRig[10]; attribute float joint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=(gpRig[int(joint)]*vec4(position,1.)).xyz;',
      );
  };
  return depth;
}
function rivalMaterial(map, rig, tyre, brake, coat) {
  const coating = clearcoatProperties();
  const material = new THREE.MeshStandardMaterial({
    map,
    roughness: 1,
    roughnessMap: coating,
    metalnessMap: coating,
    metalness: 1,
  });
  material.customProgramCacheKey = () => 'gp26-grid';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      gpRig: { value: rig },
      gpTyre: tyre,
      gpBrake: brake,
      roadFilm: coat.shared.roadFilm,
    });
    shader.vertexShader =
      `
      uniform mat4 gpRig[10];
      attribute float joint;
      varying float partId;
    ` +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
        partId=joint;
        mat4 pose=gpRig[int(joint)];
        objectNormal=mat3(pose)*objectNormal;`,
        )
        .replace('#include <begin_vertex>', 'vec3 transformed=(pose*vec4(position,1.)).xyz;');
    shader.fragmentShader =
      `
      uniform sampler2D gpTyre;
      uniform float gpBrake;
      uniform vec4 roadFilm;
      varying float partId;
    ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        if(partId>8.5) {
          diffuseColor.rgb=vec3(.39,.01,.004);
          totalEmissiveRadiance=vec3(3.2,.033,.011)*gpBrake;
        } else if (partId>.5 && partId<4.5) {
          diffuseColor*=texture2D(gpTyre,vMapUv);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.11,.08),.38*roadFilm.w);
        } else {
          diffuseColor*=texture2D(map,vMapUv);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.15,.115,.09),.21*roadFilm.x);
        }`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        if (partId>.5 && partId<4.5){
          float rim = step(.817,vMapUv.x) * step(.8,vMapUv.y);
          roughnessFactor=mix(.9,.2,rim);
          metalnessFactor=rim;
        }
      `,
        );
  };
  return material;
}

export function createCar(teamIndex, { number, tyre = 'M', low = false } = {}) {
  if (!parts) throw new Error('Вызовите loadCars() до создания машины');
  const team = teams[teamIndex];
  number ??= team.numbers[0];
  const root = new THREE.Group();
  root.name = team.name + ' ' + team.car + ' #' + number;
  const rig = Array.from({ length: 10 }, () => new THREE.Matrix4());
  const shape = geometry(teamIndex, low);
  // Only the merged chassis is specific to this team. Wing, wheel, and
  // lamp geometries are also in use by other teams and the pit crew.
  const body = low ? shape : shape[0];
  const resources = retainModel(body);
  resources.add(body);
  const map = atlas(livery(teamIndex, number, low));
  const tread = { value: compound(tyre) },
    stop = { value: 0 };
  const damage = new THREE.Vector2();
  const surface = new THREE.Vector3();
  const coat = coating(false, true);
  coat.radii.set(hubs[0][1], hubs[2][1]);
  const axles = low ? null : hubs.map(() => new THREE.Matrix4());
  const paint = low ? rivalMaterial(map, rig, tread, stop, coat) : paintSurface(map, damage, surface, coat);
  shadeMaterial(paint);
  const rubberPaint = low ? null : tyreSurface(tread.value, surface, coat);
  const lamp = low ? null : lampSurface();
  const depth = low ? rivalShadow(rig) : null;
  if (low) {
    const mesh = new THREE.Mesh(shape, paint);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = depth;
    root.add(mesh);
  } else {
    shape.forEach((g, i) => {
      const mesh = new THREE.Mesh(g, i === 9 ? lamp : i > 0 && i < 5 ? rubberPaint : paint);
      mesh.name = ['Body', 'FL', 'FR', 'RL', 'RR', 'Front', 'FrontFlap', 'Rear', 'RearFlap', 'SafetyLight'][
        i
      ];
      mesh.castShadow = mesh.receiveShadow = i !== 9;
      mesh.matrixAutoUpdate = false;
      mesh.matrix = rig[i];
      root.add(mesh);
    });
  }

  for (const mesh of root.children) if (mesh.material.map) mesh.onBeforeShadow = opaqueShadow;
  const angles = new THREE.Euler(0, 0, 0, 'YXZ');
  const offset = new THREE.Matrix4();
  function hinge(i, origin, pitch, yaw, roll, base) {
    rig[i]
      .makeRotationFromEuler(angles.set(pitch, yaw, roll))
      .setPosition(...origin)
      .multiply(offset.makeTranslation(-origin[0], -origin[1], -origin[2]))
      .premultiply(rig[base]);
  }
  const hide = (i) => rig[i].makeScale(0, 0, 0);
  function update({
    distance = 0,
    steer = 0,
    tyre: next,
    front = 0,
    rear = 0,
    wheel = 0,
    aero = 0,
    flap = aero,
    brake = 0,
    roll = 0,
    pitch = 0,
    service = 0,
    changeNose = false,
    wear = 0,
    wet = 0,
    grime = 0,
  } = {}) {
    if (next && next !== tyre) {
      tyre = next;
      tread.value = compound(tyre);
      if (rubberPaint) {
        rubberPaint.map = tread.value;
        rubberPaint.normalMap = tireNormals(tread.value);
      }
    }
    damage.set(front, rear);
    coat.update(root.matrix);
    if (!front) coat.shared.roadScars.value.y = 0;
    surface.set(wear, wet, grime);
    const chassis = rig[0];
    chassis.makeRotationFromEuler(angles.set(pitch, 0, roll));
    const lifted = service >= WHEEL_OFF && service < WHEEL_ON;
    for (let i = 1; i <= 4; i++) {
      const [x, y, z] = hubs[i - 1];
      // +руль уводит нос в +X. Аналогично зеркальной установке колеса
      // меняем знак его локального вращения на внутренней стороне машины.
      const turn = (i < 3 ? -steer : 0) + (x < 0 ? Math.PI : 0);
      rig[i]
        .makeRotationFromEuler(angles.set((x < 0 ? distance : -distance) / y, turn, 0))
        .setPosition(x, y - (low ? 0 : coat.state.compression(x, i < 3)), z);
      if (axles) {
        if (i === wheel) axles[i - 1] = null;
        else (axles[i - 1] ??= new THREE.Matrix4()).copy(rig[i]);
      }
      if (lifted || i === wheel) hide(i);
    }
    const noseSide = coat.state.frontSide || 1,
      tailSide = coat.state.rearSide || 1;
    if (changeNose || front >= 0.85) {
      hide(5);
      hide(6);
    } else {
      hinge(5, frontHinge, front * 0.11, front * 0.21 * noseSide, front * 0.064 * noseSide, 0);
      hinge(6, frontHinge, flap * 0.29 - front * 0.47, 0, 0, 5);
    }
    if (rear >= 0.85) {
      hide(7);
      hide(8);
    } else {
      hinge(7, rearHinge, rear * 0.26, -rear * 0.19 * tailSide, -rear * 0.26 * tailSide, 0);
      hinge(8, rearHinge, aero * 0.61 - rear * 0.33, 0, 0, 7);
    }
    rig[9].copy(chassis);
    stop.value = brake;
    if (lamp) {
      lamp.color.setRGB(0.37 + brake * 3, 0.003 + 0.032 * brake, 0.003 + 0.01 * brake);
      for (let i = 0; i < rig.length; i++) {
        const node = root.children[i];
        node.visible = rig[i].elements[0] !== 0 || rig[i].elements[2] !== 0;
        node.matrixWorldNeedsUpdate = true;
      }
    }
  }
  update();
  return {
    root,
    coat,
    axles,
    finishes: [paint],
    update,
    dispose() {
      root.removeFromParent();
      resources.release();
      map.dispose();
      paint.dispose();
      depth?.dispose();
      lamp?.dispose();
      rubberPaint?.dispose();
    },
  };
}
