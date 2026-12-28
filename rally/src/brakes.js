import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prepareWear } from './road-detail.js';

// Distances from the centre of each wheel to the exposed friction face.
// The rim, spoke and caliper depths differ across the source models.
const faces = [0.032, 0.087, 0.085, 0.064, 0.067, 0.107, 0.11, 0.086, 0.09, 0.095, 0.086];
const shafts = [0.146, 0.189, 0.172, 0.188, 0.19, 0.192, 0.19, 0.184, 0.174, 0.17, 0.157];
const tilt = new THREE.Matrix4().makeRotationY(Math.PI);
const disc = `
  attribute float mount;
  attribute vec2 counter;
  varying float fixedPart;
  varying vec3 local;
  varying vec3 state;
  varying float reflection;
  void main() {
    local=position;
    state=instanceColor;
    fixedPart=mount;
    vec3 p=position, v=normal;
    if(mount>.5){
      // Undo the hub spin but preserve the exact steering and suspension.
      mat2 stay=mat2(counter,vec2(-counter.y,counter.x));
      p.yz=stay*p.yz;
      v.yz=stay*v.yz;
    }
    vec3 n=normalize(normalMatrix*(mat3(instanceMatrix)*v));
    reflection=.068+.168*max(.0,n.y)+.072*abs(n.z);
    gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
  }`;
const metal = `
  varying float fixedPart;
  varying vec3 local;
  varying vec3 state;
  varying float reflection;
  void main() {
    float r=length(local.yz);
    float face=smoothstep(.102,.106,r)*(1.-smoothstep(.176,.181,r));
    float angle=atan(local.z,local.y);
    float groove=1.-smoothstep(.0006,.0023,fwidth(r));
    if(fixedPart>.5){
      float outside=step(.032,local.x);
      float bolt=outside*step(.30,abs(angle-1.5708));
      float ridge=smoothstep(.031,.035,local.x);
      vec3 enamel=mix(vec3(.48,.021,.008),vec3(.066,.077,.093),state.b);
      vec3 metal=mix(enamel*(.56+.59*ridge),vec3(.36,.34,.31),bolt);
      gl_FragColor=vec4(metal*(.38+4.8*reflection)+vec3(.11,.009,0.)*state.r,1.);
      return;
    }
    float bands=.85+.08*cos(r*478.)+.115*groove*cos(r*1829.);
    // The real vanes are part of the mesh. Resolve small drilled holes
    // and the circular wear pattern only while they cover a pixel.
    vec2 grid=vec2(angle*3.81972+9.*r,r*55.-.18);
    vec2 dotUV=(fract(grid)-.5)*vec2(1.65,1.);
    float hole=(1.-smoothstep(.08,.182,length(dotUV)))*face*groove;
    float metal=reflection*mix(.37,bands,face);
    float hot=smoothstep(.23,.94,state.r)*(1.-.25*state.g);
    float ring=smoothstep(.101,.139,r)*(.51+.55*face)*bands;
    float grad=hot*ring*(.93+.07*cos(9.*angle+31.*r));
    vec3 glow=vec3(6.24*grad*grad,.84*pow(grad,3.),.061*pow(grad,5.));
    vec3 steel=mix(vec3(.83,.82,.795),vec3(.32,.33,.36),state.b*.93);
    gl_FragColor=vec4((steel*metal+glow)*(1.-.94*hole),1.);
  }`;

let asset;
export async function brakeSet(scene, library) {
  const [rotors] = await Promise.all([(asset ??= library('rotor.glb')), prepareWear()]);
  const geometry = mergeGeometries(
    ['Rotor', 'Caliper'].map((name, i) => {
      const part = rotors.find((o) => o.name === name).meshes[0].geometry;
      part.setAttribute(
        'mount',
        new THREE.BufferAttribute(new Uint8Array(part.attributes.position.count).fill(i), 1),
      );
      return part;
    }),
  );
  const counter = new THREE.InstancedBufferAttribute(new Float32Array(16 * 2), 2);
  counter.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('counter', counter);
  const material = new THREE.ShaderMaterial({ vertexShader: disc, fragmentShader: metal });
  // One draw for the player and any cars running wheel-to-wheel.
  const rings = new THREE.InstancedMesh(geometry, material, 16);
  rings.name = 'Brake rotors';
  rings.setColorAt(0, new THREE.Color());
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rings.instanceColor.setUsage(THREE.DynamicDrawUsage);
  rings.frustumCulled = false;
  rings.visible = false;
  rings.count = 0;
  scene.add(rings);
  const local = new THREE.Matrix4(),
    matrix = new THREE.Matrix4(),
    offset = new THREE.Matrix4();
  const color = new THREE.Color();
  function add(car, hub, scale, face, front, left, spin, flip) {
    const state = car.coat.state;
    const dx = (face - 0.015 * scale) * (left ? -1 : 1);
    matrix.multiplyMatrices(car.root.matrix, hub).multiply(offset.makeTranslation(dx, 0, 0));
    if (left) matrix.multiply(tilt);
    matrix.multiply(offset.makeScale(scale, scale, scale));
    color.setRGB(front ? state.frontHeat : state.rearHeat, state.wet, state.single ? 1 : 0);
    // Wheel rotation is about X. The opposite hub is mirrored, and the
    // rear caliper sits ahead of that axle rather than behind the wheel.
    const orient = flip ? -1 : 1;
    counter.setXY(rings.count, orient * spin[5], orient * spin[9] * (left ? -1 : 1));
    rings.setMatrixAt(rings.count, matrix);
    rings.setColorAt(rings.count++, color);
  }
  return (cars, cam) => {
    rings.count = 0;
    for (const car of cars) {
      if (!car.coat || (!car.axles && !car.wheels) || !car.root.visible || rings.count === 16) continue;
      const m = car.root.matrix.elements;
      const d = (m[12] - cam.position.x) ** 2 + (m[13] - cam.position.y) ** 2 + (m[14] - cam.position.z) ** 2;
      if (d > 18 * 18) continue;
      if (car.axles) {
        for (let i = 0; i < 4; i++) {
          const axle = car.axles[i];
          if (!axle) continue;
          // The GP rig mirrors the left hub with a half-turn already.
          add(
            car,
            axle,
            i < 2 ? 0.92 : 0.875,
            i < 2 ? 0.1115 : 0.1565,
            i < 2,
            false,
            axle.elements,
            i === 0 || i === 3,
          );
        }
      } else {
        const id = car.vehicle ?? 0;
        for (const wheel of car.wheels) {
          const { s, z, spin } = wheel.userData;
          wheel.updateMatrix();
          spin.updateMatrix();
          local.multiplyMatrices(wheel.matrix, spin.matrix);
          const scale = (shafts[id] / 0.18) * (z < 0 ? 1 : 0.927);
          add(car, local, scale, faces[id], z < 0, s < 0, spin.matrix.elements, s < 0 === z < 0);
        }
      }
    }
    rings.visible = rings.count > 0;
    if (rings.visible) {
      counter.needsUpdate = true;
      rings.instanceMatrix.needsUpdate = true;
      rings.instanceColor.needsUpdate = true;
    }
  };
}
