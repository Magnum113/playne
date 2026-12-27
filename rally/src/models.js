import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { A, V } from './world.js';
import { vehicles } from './vehicles.js';

const cache = new Map();

// Преобразуем локальные координаты KHR_mesh_quantization в метры один раз.
// Колёса и крыло остаются отдельными узлами с собственными точками вращения.
function inMetres(original, matrix) {
  const geo = new THREE.BufferGeometry();
  if (original.index) geo.setIndex(original.index);
  for (const [k, v] of Object.entries(original.attributes)) geo.setAttribute(k, v);
  const a = original.attributes.position;
  const vertices = new THREE.BufferAttribute(new Float32Array(a.count * 3), 3);
  for (let i = 0; i < a.count; i++) vertices.setXYZ(i, a.getX(i), a.getY(i), a.getZ(i));
  vertices.applyMatrix4(matrix);
  geo.setAttribute('position', vertices);
  geo.computeBoundingSphere();
  return geo;
}

// В GLB ливреи упакованы в bufferView. Показываем их как локальные
// изображения, чтобы не запрашивать blob: через fetch на домене Playne.
function liveries(parser) {
  return {
    name: 'PlayneLiveries',
    async beforeRoot() {
      const images = parser.json.images;
      if (!images?.length) return;
      parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
      await Promise.all(
        images.map(async (source) => {
          if (source.bufferView === undefined) return;
          const bytes = await parser.getDependency('bufferView', source.bufferView);
          source.uri = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(reader.error);
            reader.onload = () => resolve(reader.result);
            reader.readAsDataURL(new Blob([bytes], { type: source.mimeType }));
          });
          delete source.bufferView;
        }),
      );
    },
  };
}
export async function library(filename) {
  const { scene } = await new GLTFLoader().register(liveries).loadAsync(A(filename));
  scene.updateMatrixWorld(true);
  return scene.children.map((part) => {
    const origin = part.getWorldPosition(V(0, 0, 0));
    const shift = new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
    const meshes = [];
    part.traverse((child) => {
      if (!child.isMesh) return;
      const transform = shift.clone().multiply(child.matrixWorld);
      const geometry = inMetres(child.geometry, transform);
      meshes.push({ geometry, material: child.material });
    });
    return { name: part.name, origin, meshes };
  });
}
export function getModel(id) {
  if (!cache.has(id)) {
    const request = library('gt-' + vehicles[id].key + '.glb')
      .then((parts) => ({ id, parts }))
      .catch((error) => {
        cache.delete(id);
        throw error;
      });
    cache.set(id, request);
  }
  return cache.get(id);
}

function finish(material, damage, winter) {
  // Деформация передней и задней частей кузова, потёртости на лаке.
  // На перевале по краям кузова нарастает снег.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.damage = damage;
    shader.vertexShader =
      'uniform float damage; varying vec3 localPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      localPos = position;
      float compression = smoothstep(1.47, 2.31, abs(position.z))*damage;
      transformed.z -= sign(position.z)*compression*(.16+.027*sin(position.x*14.));
      transformed.y += compression*(.046+sin(position.x*12.+position.z*8.)*.031);
      transformed.x *= 1.-compression*.04;`,
      );
    shader.fragmentShader =
      'uniform float damage; varying vec3 localPos;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec2 sc = vec2(localPos.x*.44+localPos.z,localPos.y);
      float noiseCar = fract(sin(dot(floor(sc*vec2(23.,251.)),vec2(91.16,19.1)))*4715.9);
      float panels = smoothstep(.94,2.1,abs(localPos.z))+.39*smoothstep(.54,.91,abs(localPos.x));
      float scratches = smoothstep(.85,.98,noiseCar)*panels*damage*(1.-smoothstep(.74,.93,localPos.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.26,.23),min(1.,scratches));
      ` +
          (winter
            ? `
      float frost = 1.-smoothstep(.13,.62,localPos.y+noiseCar*.18);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.87,.93,1.),frost*.56);`
            : ''),
      );
  };
  material.customProgramCacheKey = () => (winter ? 'gt-snow' : 'gt-asphalt');
}
export function createVehicle(model, override, winter = false, reflection) {
  const root = new THREE.Group(),
    wheels = [],
    lights = [],
    materials = new Map();
  const damage = { value: 0 };
  let wing;
  function paint(source, body) {
    const name = source.name.replace('Race_', '').toLowerCase();
    const key = name + (body ? '-shell' : '');
    if (materials.has(key)) return materials.get(key);
    const m = override ? override(name) : source.clone();
    if (!override) {
      if (name === 'tail' || name === 'lamp') {
        lights.push([m, name === 'tail']);
        m.emissiveIntensity = name === 'tail' ? 3 : 1.75;
      }
      if (name === 'lens') m.depthWrite = false;
      if (name === 'glass') m.envMapIntensity = 1.28;
      if (reflection && ['glass', 'alloy', 'paint', 'livery', 'trim', 'black', 'lens'].includes(name)) {
        m.envMap = reflection;
        m.envMapIntensity = name === 'glass' ? 1.13 : 0.93;
      }
      if (body) finish(m, damage, winter);
    }
    materials.set(key, m);
    return m;
  }
  for (const { name, origin, meshes } of model.parts) {
    const group = new THREE.Group();
    group.position.copy(origin);
    group.name = name;
    let hub = group;
    if (name.startsWith('Wheel')) {
      hub = new THREE.Group();
      group.add(hub);
      group.userData = { radius: origin.y, z: origin.z, s: Math.sign(origin.x), spin: hub };
      wheels.push(group);
    }
    if (name === 'Wing') wing = group;
    for (const { geometry, material } of meshes) {
      const o = new THREE.Mesh(geometry, paint(material, name === 'Body'));
      o.castShadow = o.receiveShadow = !override;
      hub.add(o);
    }
    root.add(group);
  }
  // Суппорт поворачивается со ступицей, но не вращается вместе с диском.
  for (const wheel of wheels) {
    const brake = root.getObjectByName(wheel.name.replace('Wheel', 'Caliper'));
    if (brake) {
      wheel.add(brake);
      brake.position.set(0, 0, 0);
    }
  }
  const { min, max } = new THREE.Box3().setFromObject(root);
  const bounds = new THREE.Vector2(Math.max(max.x, -min.x) + 0.038, Math.max(max.z, -min.z) + 0.06);
  return {
    root,
    wheels,
    wing,
    bounds,
    vehicle: model.id,
    update(p) {
      damage.value = p.damage || 0;
      if (wing) wing.visible = damage.value < 0.52;
      for (const [m, tail] of lights) m.emissiveIntensity = tail ? (p.brake ? 13 : 3.4) : 1.88;
    },
    release() {
      for (const m of new Set(materials.values())) m.dispose();
    },
  };
}
