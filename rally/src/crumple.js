import { coating, coatShader } from './road-detail.js';
import * as THREE from 'three';
import { solidPart } from './shadows.js';
import { panelMeshes } from './panel-batch.js';
import { separated } from './panels.js';
import { vehicles } from './vehicles.js';
import fit from './crash-fit.json' with { type: 'json' };

// Плоскости среза совпадают с bmesh.bisect_plane при подготовке деталей.
// Меняем форму только в зоне контакта. Данные сетки разделяются между
// всеми машинами одного типа, но шесть зон повреждений у каждого свои.
const header = `
uniform vec4 dentEnds, cutFit;
uniform vec2 dentSide, ripped;
varying vec3 shellPos, dentPos;
varying float panelHit;
`;
const deform = `
  shellPos=position;
  panelHit=0.;
  if (dot(dentEnds,vec4(1.))+dentSide.x+dentSide.y>0.){
  float blendX=smoothstep(-.7,.7,position.x);
  float nearTail=step(0.,position.z);
  float noseD=mix(dentEnds.x,dentEnds.y,blendX);
  float tailD=mix(dentEnds.z,dentEnds.w,blendX);
  float sideD=mix(dentSide.x,dentSide.y,blendX);
  float tip=mix(cutFit.x,cutFit.y,nearTail);
  float endHit=mix(noseD,tailD,nearTail);
  float lowBody=1.-smoothstep(.72,1.26,position.y);
  float crush=endHit*smoothstep(tip-.96,tip+.31,abs(position.z))*(.36+.64*lowBody);
  float depression=sideD*smoothstep(.43,.88,abs(position.x))*(1.-smoothstep(.9,2.2,abs(position.z)))*(.33+.67*lowBody);
  float crease=sin(21.*position.x+11.*position.z)*sin(7.*position.y+12.*position.z);
  float buckle=1.-abs(sin(16.*position.y+4.*abs(position.z)-2.*position.x));
  panelHit=max(crush,depression);
  float fold=smoothstep(.07,.55,panelHit);
  transformed.z-=sign(position.z)*crush*(.306+.036*crease+.041*buckle);
  transformed.x-=sign(position.x)*(.217*depression+.038*crush+.019*crease*fold);
  transformed.y+=crush*(.086+crease*.051-.039*buckle)+.058*depression*sin(9.*position.z);
  // Приподнимаются капот или крышка багажника. Нижняя кромка остаётся на месте.
  transformed.y+=smoothstep(.44,.67,position.y)*(1.-smoothstep(.82,1.08,position.y))*crush*.168;
  }
  dentPos=transformed;
`;
const cut = `
  if((ripped.x>.5 && shellPos.z < -cutFit.x && shellPos.y < cutFit.z) ||
     (ripped.y>.5 && shellPos.z > cutFit.y && shellPos.y < cutFit.w)) discard;
`;
const metal = `
  if(panelHit>.025) {
    float hD=smoothstep(.03,.61,panelHit);
    // В потёртости одни участки доходят до металла, другие теряют только лак.
    vec2 scar=vec2(dentPos.x+dentPos.z*.66,dentPos.y+.031*dentPos.z-.009*dentPos.x);
    scar.y+=sin(scar.x*7.4)*.011+.028*sin(scar.x*3.35);
    vec2 fleck=floor(scar*vec2(57.,235.));
    float grit=fract(sin(dot(fleck,vec2(42.14,16.3)))*18917.3);
    vec2 scuff=floor(scar*vec2(7.,68.));
    float scrape=fract(sin(dot(scuff,vec2(35.6,79.7)))*16423.76);
    float gouge=1.-smoothstep(.007,.062,abs(sin(18.*scar.y+1.9*scar.x+.19*sin(scar.x*8.))));
    float silver=smoothstep(.71,.95,scrape*.68+grit*.32)*(.35+.65*grit);
    float chip=max(silver,gouge*.43*scrape)*hD*(1.-smoothstep(.76,1.04,shellPos.y));
    outgoingLight*=1.-hD*(.25+.23*grit+.18*scrape+.32*gouge);
    outgoingLight=mix(outgoingLight,vec3(.31,.345,.36),chip);
  }
`;
// The factory lens and heater filaments move with the panel. Keep them
// in the undeformed coordinates, and integrate the pattern at a distance.
const stopLens = `
  vec2 panel=vec2(abs(shellPos.x)+.31*shellPos.z,shellPos.y-.035*abs(shellPos.x));
  vec2 led=panel*vec2(37.,22.);
  vec2 footprint=fwidth(led);
  vec2 cutOff=1.-smoothstep(vec2(.19),vec2(.55),footprint);
  vec2 cell=abs(fract(led)-.5);
  vec2 lens=mix(vec2(.80,.57),1.-smoothstep(vec2(.29,.12),vec2(.51,.43),cell),cutOff);
  float core=lens.x*lens.y;
  totalEmissiveRadiance*=.069+1.39*core;
  totalEmissiveRadiance.gb+=vec2(.014,.007)*core*core*totalEmissiveRadiance.r;
  diffuseColor.rgb*=.38+.52*core;
`;
const heater = `
  float strip=(shellPos.y-.19*shellPos.z)*19.;
  float line=(1.-smoothstep(.012,.153,abs(fract(strip)-.5)))*
    (1.-smoothstep(.18,.57,fwidth(strip)));
  float backGlass=smoothstep(.35,.8,shellPos.z)*(1.-smoothstep(.62,.85,abs(shellPos.x)));
  outgoingLight=mix(outgoingLight,vec3(.21,.125,.076),.32*line*backGlass*(1.-panelHit));
`;
let parts;
export async function preparePanels(library) {
  parts = new Map((await library('crash.glb')).map((part) => [part.name, part]));
  if (!parts.has('Mount') || parts.size !== 23) throw Error('Неполная модель кузовных деталей');
  const mount = parts.get('Mount');
  mount.meshes = panelMeshes(mount.meshes);
}

function support(parent, limits, dir) {
  const part = parts.get('Mount');
  const [cut, h, width, low] = limits;
  const frame = new THREE.Group();
  for (const { geometry, material } of part.meshes) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    solidPart(mesh);
    frame.add(mesh);
  }
  frame.position.set(0, low, dir * (cut - 0.183));
  frame.scale.set(width * 0.876, Math.max(h - low, 0.16), 0.84);
  if (dir > 0) frame.rotation.y = Math.PI;
  frame.visible = false;
  parent.add(frame);
  return frame;
}
export function panelShape(id) {
  const key = vehicles[id].key;
  const [front, back] = fit[key];
  const uniforms = {
    dentEnds: { value: new THREE.Vector4(0, 0, 0, 0) },
    dentSide: { value: new THREE.Vector2() },
    cutFit: { value: new THREE.Vector4(front[0], back[0], front[1], back[1]) },
    ripped: { value: new THREE.Vector2() },
  };
  function update(p) {
    const { frontL = 0, frontR = 0, backL = 0, backR = 0, sideL = 0, sideR = 0 } = p;
    const nose = separated(frontL, frontR),
      tail = separated(backL, backR);
    uniforms.dentEnds.value.set(frontL, frontR, backL, backR);
    uniforms.dentSide.value.set(sideL, sideR);
    uniforms.ripped.value.set(+nose, +tail);
  }
  return { uniforms, update, header, deform, cut };
}
export function bodywork(id, root, winter = false) {
  const coat = coating(winter);
  const key = vehicles[id].key;
  const [front, back] = fit[key];
  const shape = panelShape(id);
  const { uniforms } = shape;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  function patchShape(sh) {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader =
      header + sh.vertexShader.replace('#include <project_vertex>', deform + '\n#include <project_vertex>');
    sh.fragmentShader =
      header +
      sh.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\n' + cut,
      );
  }
  depth.onBeforeCompile = patchShape;
  const paints = new Map();
  let mounts, mountSample;
  const spares = new Map();
  const packed = [];
  function paint(m, name) {
    if (paints.has(name)) return;
    paints.set(name, m);
    const previous = m.onBeforeCompile;
    const cache = m.customProgramCacheKey();
    const isGlass = ['glass', 'lens', 'clear'].includes(name);
    const lamp = ['tail', 'lamp', 'red', 'amber'].includes(name);
    const exterior = ['paint', 'livery', 'white', 'black', 'trim', 'flap'].includes(name);
    m.onBeforeCompile = function (sh, renderer) {
      previous.call(this, sh, renderer);
      patchShape(sh);
      if (name === 'tail')
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n' + stopLens,
        );
      const shade =
        (name === 'glass' ? heater : '') +
        (isGlass ? '' : metal) +
        (lamp ? 'outgoingLight*=1.-.994*smoothstep(.22,.47,panelHit);' : '');
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        shade + '\n#include <opaque_fragment>',
      );
      if (isGlass || exterior) coatShader(sh, coat, { glass: isGlass });
    };
    m.customProgramCacheKey = () =>
      cache + '-dent-' + (isGlass || lamp ? name : exterior ? 'body' : 'hardware') + Number(winter);
  }
  function update(p) {
    shape.update(p);
    const { x: nose, y: tail } = uniforms.ripped.value;
    if (!mounts && (nose || tail) && parts) mounts = [support(root, front, -1), support(root, back, 1)];
    if (mounts) {
      mounts[0].visible = !!nose;
      mounts[1].visible = !!tail;
    }
  }
  function detached(side) {
    let ready = spares.get(side);
    if (ready) return { frame: ready.frame.parent ? ready.frame.clone() : ready.frame, offset: ready.offset };
    const part = parts.get(key + '_' + side);
    const frame = new THREE.Group();
    const surfaces = part.meshes.map(({ geometry, material }) => {
      const name = material.name.replace('Kit_', '');
      const source = paints.get(name);
      const m = material.clone();
      if (source) {
        m.color.copy(source.color);
        if (geometry.attributes.uv && source.map) m.map = source.map;
        m.roughness = Math.max(source.roughness, 0.37);
        m.metalness = source.metalness * 0.78;
      }
      m.side = THREE.DoubleSide;
      return { geometry, material: m };
    });
    for (const { geometry, material, packed: joined } of panelMeshes(surfaces)) {
      if (joined) packed.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      solidPart(mesh);
      frame.add(mesh);
    }
    ready = { frame, offset: part.origin };
    spares.set(side, ready);
    return ready;
  }
  // Bodywork shared by the snow and GT models. Keep one copy of each
  // detachable panel per livery; only the moving rigid body is per hit.
  function prepare(detachable = true) {
    if (!parts) return [];
    mounts ??= [support(root, front, -1), support(root, back, 1)];
    if (!mountSample) {
      mountSample = mounts[0].clone();
      mountSample.children.forEach(solidPart);
    }
    return detachable ? [mountSample, detached('nose').frame, detached('tail').frame] : [mountSample];
  }
  function dispose() {
    depth.dispose();
    for (const { frame } of spares.values()) for (const child of frame.children) child.material.dispose();
    for (const geometry of packed) geometry.dispose();
    packed.length = 0;
    spares.clear();
  }
  return { paint, update, prepare, detached, depth, dispose, coat };
}
