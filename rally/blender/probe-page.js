// Offline only. Render the shipped track assets and their materials from
// the racing line without drivers, HUD, translucent effects or post-processing.
import * as THREE from 'three';
import { buildVenue } from '../src/battle-venue.js';
import { library } from '../src/models.js';
import { leafy } from '../src/foliage.js';
import { branchMaterial } from '../src/gp/detail.js';
import { graphics } from '../src/graphics.js';
import { harbor } from '../src/harbor.js';
import * as W from '../src/world.js';
import { Z, LEN } from '../src/plan.js';
import { road, LAP } from '../src/circuit.js';
import { point, tracks } from '../src/gp/tracks.js';
import {
  PROBE_EDGE as tile,
  PROBE_COLUMNS as cols,
  PROBE_PEAK as peak,
  HORIZON,
  PROBE_WIDTH,
  probeCount,
} from '../src/probe-layout.js';

async function winter(scene, renderer) {
  const az = 0.37,
    el = (11 * Math.PI) / 180;
  const dir = W.U.sunD.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  W.U.sunC.value.set(12, 6.96, 3.84);
  for (const [k, file] of Object.entries({
    tSnow: 'snow',
    tTrackN: 'track_n',
    tTrackM: 'track_m',
    tRockN: 'rock_n',
    tIce: 'ice',
    tRockC: 'rock_c',
    tMount: 'mount',
  }))
    W.U[k].value = await W.tex(file + '.webp', k === 'tRockC');
  scene.environment = (await W.sky(scene, renderer, az)).env;
  scene.environmentRotation.y = Math.atan2(-dir.z, dir.x);
  scene.environmentIntensity = 0.62;
  const land = W.terrain(),
    ice = W.lake();
  scene.add(land, ice);
  const trees = await W.forest(scene),
    stones = W.rocks(scene),
    peaks = await W.mountains(scene);

  const all = { includes: () => true };
  return {
    dir,
    length: LEN,
    at(s) {
      const p = W.V(W.roadX(s), W.surf(0, s), -s);
      W.U.night.value = W.zone(s + 4, Z.dark, 24);
      ice.visible = s > W.LAKE.a - 330 && s < W.LAKE.b + 85;
      trees.near(p, 95, all);
      stones.near(p, all);
      land.lod(p.z);
      peaks.position.set(120, 0.006 * s, -300 - 0.82 * s);
      peaks.focus?.(all);
      return p;
    },
  };
}

async function make(key, { R, FX, scene }, sun) {
  if (key === 'snow') {
    sun.color.setRGB(1, 0.68, 0.44);
    sun.intensity = 17.5;
    return winter(scene, R);
  }
  if (key === 'port') {
    const a = road(0).angle + Math.PI / 12;
    const dir = W.U.sunD.value.set(Math.sin(a), Math.tan(Math.PI / 18), -Math.cos(a)).normalize();
    W.U.sunC.value.set(10, 5.6, 2.7);
    const world = await harbor(scene, R, FX);
    return {
      dir,
      length: LAP,
      at(s) {
        const p = road(s);
        world.near(W.V(p.x, p.y, p.z));
        return p;
      },
    };
  }
  const track = tracks.find((t) => t.key === key);
  const venue = await buildVenue(scene, R, track, false, sun, new THREE.PointLight());
  return {
    dir: venue.dir,
    length: track.length,
    at(s) {
      venue.update(s);
      return point(track, s);
    },
  };
}

async function standIn(name) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(448, 704);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-5.3, 5.3, 16.66, 0, 0.1, 100);
  camera.position.set(0, 0, 24);
  const parts = await library('gp-tracks.glb');
  const geo = (key) => parts.find((p) => p.name === key).meshes[0].geometry;
  const needle = name === 'Needles';
  const map = await W.tex(needle ? 'branch_c.webp' : 'leaf.webp', true, false);
  map.flipY = false;
  const normal = needle ? await W.tex('branch_n.webp', false, false) : null;
  if (normal) normal.flipY = false;
  const mat = needle ? branchMaterial(map, normal) : leafy(map, true);
  const stock = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader) => {
    stock(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      outgoingLight=diffuseColor.rgb*(.85+.21*normal.y);
      #include <opaque_fragment>
    `,
    );
  };
  const bough = new THREE.InstancedMesh(geo(name), mat, 1);
  bough.setMatrixAt(0, new THREE.Matrix4().makeRotationY(0.43));
  scene.add(bough);
  scene.add(new THREE.Mesh(geo('Trunk'), new THREE.MeshBasicMaterial({ color: 0x493a2b })));
  renderer.render(scene, camera);
  return { image: renderer.domElement.toDataURL('image/webp', 0.94), count: 1 };
}

export async function bake(key) {
  if (key === 'Spruce') return spruceCards();
  if (key === 'Crown' || key === 'Needles') return standIn(key);
  const view = graphics(document.querySelector('canvas'), key !== 'snow');
  const { R, scene } = view;
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.57, 0.29), 11.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(768, 512);
  Object.assign(sun.shadow.camera, { left: -58, right: 58, top: 32, bottom: -26, near: 1, far: 460 });
  sun.shadow.camera.updateProjectionMatrix();
  Object.assign(sun.shadow, { bias: -0.00032, normalBias: 0.055, radius: 1.75 });
  scene.add(sun, sun.target);
  for (const mat of W.U.cars.value) mat.makeTranslation(0, 999, 0);
  const { dir, length, at } = await make(key, view, sun);
  const count = probeCount(length),
    width = PROBE_WIDTH,
    height = tile * Math.ceil(count / cols);
  const cube = new THREE.WebGLCubeRenderTarget(48, { type: THREE.HalfFloatType, generateMipmaps: false });
  const probe = new THREE.CubeCamera(0.11, key === 'snow' ? 14000 : 2100, cube);
  const atlas = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2);
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { image: { value: cube.texture }, edge: { value: tile }, peak: { value: peak } },
      vertexShader: `varying vec2 st;
      void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `varying vec2 st;
      uniform samplerCube image;
      uniform float edge,peak;
      vec3 sampleAt(vec2 xy){
        vec2 p=(xy-.5)*2.*edge/(edge-1.);
        vec3 n=vec3(p.x,1.-abs(p.x)-abs(p.y),p.y);
        float k=max(0.,-n.y);
        n.xz-=(2.*step(vec2(0.),n.xz)-1.)*k;
        return min(textureCube(image,n).rgb,vec3(peak*2.));
      }
      void main(){
        vec2 dp=vec2(.34)/edge,dm=vec2(-dp.x,dp.y);
        vec3 l=sampleAt(st)*.28+.18*(sampleAt(st+dp)+sampleAt(st-dp)+sampleAt(st+dm)+sampleAt(st-dm));
        gl_FragColor=vec4(sqrt(clamp(l/peak,0.,1.)),1.);
      }`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  quad.frustumCulled = false;
  R.setRenderTarget(atlas);
  R.clear();
  for (let i = 0; i < count; i++) {
    const p = at((i * length) / count);
    probe.position.set(p.x, p.y + 1.12, p.z);
    sun.target.position.set(p.x, p.y + 2, p.z);
    sun.position.copy(sun.target.position).addScaledVector(dir, 213);
    R.shadowMap.needsUpdate = true;
    probe.update(R, scene);
    atlas.viewport.set((i % cols) * tile, Math.floor(i / cols) * tile, tile, tile);
    R.setRenderTarget(atlas);
    R.autoClear = false;
    R.render(quad, lens);
    R.autoClear = true;
    if (i % 16 === 15) await new Promise(requestAnimationFrame);
  }
  const pixels = new Uint8Array(width * height * 4);
  R.readRenderTargetPixels(atlas, 0, 0, width, height, pixels);
  horizonStrip(pixels, count, width, height, key !== 'snow');
  const gl = R.getContext();
  if (gl.isContextLost() || gl.getError()) throw Error('WebGL ' + key);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), 0, 0);
  return { image: c.toDataURL('image/webp', 0.78), count };
}

// For rough tarmac, integrate a wide lobe over the lower sky and surrounding
// buildings. Filter the original linear radiance before encoding it again.
// In-game bilinear filtering then interpolates both azimuth and lap distance.
function horizonStrip(pixels, count, width, height, loop) {
  const inset = tile * cols;
  const lobes = Array.from({ length: HORIZON }, (_, j) => {
    const taps = [];
    for (let k = -2; k <= 2; k++) {
      let u = (4 * ((j + k * 0.37 + HORIZON) % HORIZON)) / HORIZON - 2;
      const z = 1 - Math.abs(u),
        x = Math.sign(u) * (1 - Math.abs(z));
      for (const h of [0.063, 0.124, 0.193, 0.265, 0.36, 0.48]) {
        const norm = 1 + h * Math.hypot(x, z);
        const pixel = (n) => Math.round((tile - 1) * (0.5 + (0.5 * n) / norm));
        taps.push((pixel(x) + width * pixel(z)) * 4);
      }
    }
    return taps;
  });
  for (let i = 0; i < height; i++) {
    const station = i < count ? i : loop ? 0 : count - 1;
    const origin = 4 * tile * ((station % cols) + width * Math.floor(station / cols));
    for (let j = 0; j < HORIZON + 4; j++) {
      const index = (i * width + inset + j) * 4;
      const offsets = lobes[(j + HORIZON - 1) % HORIZON];
      for (let c = 0; c < 3; c++) {
        let energy = 0;
        for (const offset of offsets) energy += pixels[origin + offset + c] ** 2;
        pixels[index + c] = Math.round(Math.sqrt(energy / offsets.length));
      }
      pixels[index + 3] = 255;
    }
  }
}

// Bake the multisampled forest atlas once. Keep the original bottom-up
// orientation and linear colour so sampling the WebP matches the target.
async function spruceCards() {
  const renderer = new THREE.WebGLRenderer();
  const map = await W.tex('branch_c.webp', true, false);
  map.anisotropy = 4;
  const tileW = 256,
    H = 512,
    rt = new THREE.WebGLRenderTarget(tileW * 6, H, {
      samples: 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    }),
    sc = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-4.5, 4.5, 18, 0, 0.1, 60);
  cam.position.set(0, 0, 30);
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide }),
    old = renderer.getRenderTarget(),
    ca = new THREE.Color();
  renderer.getClearColor(ca);
  const al = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x1c261d, 0);
  renderer.clear();
  W.spruces().forEach((k, i) => {
    const m = new THREE.Mesh(k.g, mat);
    sc.clear();
    sc.add(m);
    rt.viewport.set(i * tileW, 0, tileW, H);
    rt.scissor.set(i * tileW, 0, tileW, H);
    rt.scissorTest = true;
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
  });
  rt.scissorTest = false;
  rt.viewport.set(0, 0, tileW * 6, H);
  renderer.setRenderTarget(old);
  renderer.setClearColor(ca, al);

  const data = new Uint8Array(rt.width * rt.height * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, data);
  const c = document.createElement('canvas');
  c.width = rt.width;
  c.height = rt.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer), c.width, c.height), 0, 0);
  rt.dispose();
  return { image: c.toDataURL('image/webp', 0.98), count: 6 };
}
