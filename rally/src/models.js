import * as THREE from 'three';
import { retainModel } from './model-memory.js';
import { tyreShader } from './road-detail.js';
import { modelReader } from './model-reader.js';
import { occlusion, shadeMaterial } from './occlusion.js';
import { A, V } from './world.js';
import { vehicleShadows, opaqueShadow, solidPart } from './shadows.js';
import { vehicles } from './vehicles.js';
import { rivalData, selectDetail } from './rivals.js';
import { bodywork } from './crumple.js';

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
  const [{ scene }, shade] = await Promise.all([
    modelReader().register(liveries).loadAsync(A(filename)),
    occlusion(filename),
  ]);
  scene.updateMatrixWorld(true);
  return scene.children.map((part) => {
    const origin = part.getWorldPosition(V(0, 0, 0));
    const shift = new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
    const meshes = [];
    part.traverse((child) => {
      if (!child.isMesh) return;
      const transform = shift.clone().multiply(child.matrixWorld);
      const geometry = inMetres(child.geometry, transform);
      shade(part.name, geometry, meshes.length);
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

export async function gridModel(id, index) {
  if (!index) return getModel(id);
  const [model, reduced] = await Promise.all([getModel(id), rivalData(vehicles[id].key)]);
  return { ...model, reduced };
}

function frost(material, coat) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 localPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalPos=position;');
    shader.uniforms.snowFilm = coat.shared.roadFilm;
    shader.fragmentShader =
      'varying vec3 localPos; uniform vec4 snowFilm;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 sc=vec2(localPos.x*.44+localPos.z,localPos.y);
        float noiseCar=fract(sin(dot(floor(sc*vec2(23.,251.)),vec2(91.16,19.1)))*4715.9);
        float frost=1.-smoothstep(.13,.62,localPos.y+noiseCar*.18);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.87,.93,1.),frost*(.095+snowFilm.x*.46));`,
      );
  };
  material.customProgramCacheKey = () => 'gt-snow';
}
export function createVehicle(model, override, winter = false, reflection) {
  const root = new THREE.Group(),
    wheels = [],
    lights = [],
    shapes = [],
    materials = new Map();
  const resources = retainModel(model.parts);
  const shell = override ? null : bodywork(model.id, root, winter);
  let wing;
  const tyreName = { 1: 'trim', 5: 'livery', 10: 'hardware' }[model.id] ?? 'tyre';
  function paint(source, body, wheel) {
    const name = source.name.replace('Race_', '').toLowerCase();
    const rubber = wheel && name === tyreName;
    const key = name + (body ? '-shell' : rubber ? '-tyre' : '');
    if (materials.has(key)) return materials.get(key);
    const m = override ? override(name, body) : source.clone();
    if (!override) {
      // Only textures owned by this GLB. The environment and light maps
      // belong to the track and survive changes of car.
      for (const value of Object.values(source)) if (value?.isTexture) resources.add(value);
      if (name === 'tail' || name === 'lamp') {
        lights.push([m, name === 'tail']);
        m.emissiveIntensity = name === 'tail' ? 3 : 1.75;
      }
      if (name === 'lens') m.depthWrite = false;
      if (name === 'glass') {
        m.metalness = 0.08;
        m.roughness = 0.075;
      }
      if (!winter && reflection) {
        if (name === 'paint' || name === 'livery') {
          m.roughness = 0.25;
          m.clearcoat = 1;
          m.clearcoatRoughness = 0.095;
        } else if (name === 'tyre') m.roughness = 0.9;
        else if (name === 'glass') m.roughness = 0.05;
        else if (name === 'alloy' || name === 'hardware') {
          m.metalness = 1;
          m.roughness = 0.2;
        }
      }
      if (reflection && ['glass', 'alloy', 'paint', 'livery', 'trim', 'black', 'lens'].includes(name)) {
        // Broad sky lighting is brighter than the local street cubemap.
        m.envMap = reflection;
        m.envMapIntensity = name === 'glass' ? 0.86 : name === 'trim' || name === 'black' ? 0.19 : 0.38;
      }
      if (body) {
        if (winter) frost(m, shell.coat);
        shell.paint(m, name);
      }
      if (rubber) tyreShader(m, shell.coat);
      shadeMaterial(m);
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
      if (shell) shell.coat.radii[origin.z < 0 ? 'x' : 'y'] = origin.y;
      wheels.push(group);
    }
    if (name === 'Wing') wing = group;
    for (const [i, { geometry, material }] of meshes.entries()) {
      const o = new THREE.Mesh(geometry, paint(material, name === 'Body', name.startsWith('Wheel')));
      const far = model.reduced?.(name, i, geometry);
      resources.add(geometry);
      if (far) {
        resources.add(far);
        shapes.push([o, geometry, far]);
      }
      o.castShadow = o.receiveShadow = !override;
      if (o.material.map) o.onBeforeShadow = opaqueShadow;
      if (name === 'Body' && shell) o.customDepthMaterial = shell.depth;
      else if (!override) solidPart(o);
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
  const caster = vehicleShadows(root, model.id, shell, wheels);
  if (caster) resources.add(caster);
  const { min, max } = new THREE.Box3().setFromObject(root);
  const bounds = new THREE.Vector2(Math.max(max.x, -min.x) + 0.038, Math.max(max.z, -min.z) + 0.06);
  return {
    root,
    wheels,
    wing,
    coat: shell?.coat,
    shell,
    bounds,
    vehicle: model.id,
    detail: selectDetail(root, shapes),
    finishes: ['paint-shell', 'livery-shell', 'glass-shell'].map((name) => materials.get(name)),
    update(p) {
      shell?.update(p);
      if (wing) wing.visible = p.backL === undefined ? (p.damage || 0) < 0.52 : p.backL + p.backR < 0.94;
      for (const [m, tail] of lights) m.emissiveIntensity = tail ? (p.brake ? 13 : 3.4) : 1.88;
    },
    release() {
      shell?.dispose();
      resources.release();
      if (!override) for (const m of new Set(materials.values())) m.dispose();
    },
  };
}
