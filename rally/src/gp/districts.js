import * as THREE from 'three';
import { U } from '../world.js';
import { point, barrier, pitProgress } from './tracks.js';
import anchors from './landmarks.json' with { type: 'json' };

export const underCover = (track, s) => track.key === 'monaco' && s > 1531 && s < 1881;
export const lightsStep = 41;
const { abs, PI } = Math;

// The offsets below are in metres from the timing line, on the same ribbon
// the game and Blender use. Static buildings never enter the driving area.
export function districts(track, venue, root, terrain, place, random) {
  const { key, length } = track;
  const shore = venue.water;
  const reserves = [];
  for (const [name, s, d, scale = 1, yaw] of anchors[key] ?? []) {
    const p = point(track, s, d);
    if (abs(d) > 38) p.y = terrain(p.x, p.z).y - 1;
    place(name, p, scale, yaw ?? (d < 0 ? PI : 0));
    const radius =
      { Dome: 63, Stadium: 102, Wheel: 31, Flames: 90, Sands: 127, Biosphere: 31, Yas: 63, Arch: 49 }[name] ??
      12;
    reserves.push([p.x, p.z, radius * scale]);
  }
  const away = (p, r) => reserves.every(([x, z, d]) => (x - p.x) ** 2 + (z - p.z) ** 2 > (d + r) ** 2);
  if (key === 'shanghai')
    for (let s of [330, 1380, 2250, 2890, 4410])
      for (let i = 0; i < 5; i++) place('Parasol', point(track, s + i * 26, -37), 1.2);
  if (key === 'monaco') for (let s = 1535; s < 1878; s += 6) place('Tunnel', point(track, s));
  if (key === 'baku')
    for (let s = 2560; s < 3020; s += 11.7) {
      const p = point(track, s, 10.8);
      if (terrain.clear(p.x, p.z, 1)) place('Castle', p, 1.04);
    }
  if (venue.night) {
    // Visible luminaires and the two local light sources share a metre grid.
    for (let s = 0; s < length - 9; s += lightsStep) {
      if (abs(pitProgress(track, s)) < 165) continue;
      const d = Math.max(barrier(track, s, 1), barrier(track, s, -1));
      place('FloodArc', point(track, s), Math.max(1, (d + 0.7) / 14));
    }
  }
  // Keep the skyline behind the main landmark, leaving a viewing corridor
  // from the approach on both sides of the waterfront.
  const sight = [];
  for (const [name, s, d] of anchors[key] ?? [])
    if (name === 'Dome' || name === 'Sands') {
      const end = point(track, s, d);
      for (const start of name === 'Dome' ? [1755, 1812, 1920] : [2880, 2960, 3490, 3720]) {
        const p = point(track, start);
        const dx = end.x - p.x,
          dz = end.z - p.z,
          rr = dx * dx + dz * dz;
        sight.push((x, z) => {
          const t = ((x - p.x) * dx + (z - p.z) * dz) / rr;
          return (
            t >= 0 &&
            t <= 1.26 &&
            Math.abs((x - p.x) * dz - (z - p.z) * dx) <
              (20 + t * (name === 'Dome' ? 70 : 112)) * Math.sqrt(rr)
          );
        });
      }
    }
  const inView = (p) => sight.some((test) => test(p.x, p.z));
  if (venue.skyline) {
    for (let i = 0; i < venue.skyline; i++) {
      const s = random() * length,
        side = random() < 0.5 ? 1 : -1;
      const p = point(track, s, side * (99 + random() * 212));
      const g = terrain(p.x, p.z);
      const k = 0.74 + random() * (venue.urban ? 1.38 : 1.75);
      if (g.distance < 58 || !away(p, 16 * k) || inView(p)) continue;
      p.y = g.y - 3;
      place(venue.night ? 'Hotel' + (i % 3) : 'Highrise', p, k, random() * 0.91);
      reserves.push([p.x, p.z, k * 14]);
    }
  }
  if (venue.urban) {
    for (let s = 235; s < length - 238; s += 21.25)
      for (const side of [-1, 1]) {
        if (shore && side === shore[2] && s > shore[0] - 38 && s < shore[1] + 38) continue;
        if (underCover(track, s) || (key === 'baku' && side === 1 && s > 2530 && s < 3080)) continue;
        if (venue.stands.some(([a, k, n]) => side === k && abs(s - a) < 14 * n + 17)) continue;
        if (random() > (venue.night ? 0.695 : 0.88)) continue;
        const high = venue.night || random() < 0.27;
        const depth = high ? 28 : 0;
        const k = high ? 0.64 + random() * 0.44 : 0.97 + random() * 0.33;
        const p = point(track, s, side * (barrier(track, s, side) + 5.6 + depth + random() * 5));
        if (inView(p) || !terrain.clear(p.x, p.z, high ? 19 : 5) || !away(p, high ? 15 : 7.7)) continue;
        if (!high) {
          const x = p.x + 4.4 * k * side * Math.cos(p.h),
            z = p.z + 4.4 * k * side * Math.sin(p.h);
          if (!terrain.clear(x, z, 10.4 * k)) continue;
        }
        const name = high
          ? venue.night
            ? 'Hotel' + Math.floor(random() * 3)
            : 'Highrise'
          : 'Terrace' + Math.floor(random() * 3);
        if (high) reserves.push([p.x, p.z, 15 * k]);
        place(name, p, k, side < 0 ? PI : 0);
      }
  }
  if (shore) {
    // Quay strips follow the waterfront bends. Check the opposing lane
    // before growing the water or placing a yacht alongside the armco.
    const [a, b, side] = shore;
    const pos = [],
      indices = [];

    for (let s = a; s <= b; s += 6) {
      const offset = barrier(track, s, side) + 0.6;
      const q = point(track, s, side * offset);
      const lon = point(track, s, side * (offset + 37));
      const grade = point(track, s).y;
      const height = grade - 0.55;
      const width = terrain.clear(lon.x, lon.z, 12) ? 65 : 19;
      const end = point(track, s, side * (offset + width));
      const i = pos.length / 3;
      pos.push(q.x, height, q.z, end.x, height, end.z);
      if (i > 0) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
      if (s % 36 === a % 36 && width > 30 && key !== 'melbourne' && key !== 'montreal') {
        const d = 23 + random() * 6;
        const p = point(track, s, d * side);
        const scale = 0.77 + random() * 0.65;
        if (!terrain.clear(p.x, p.z, 8.5) || !away(p, 8)) continue;
        p.y = height - 0.64;
        place('Yacht', p, scale, side * (1.34 + 0.42 * random()));
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mat = new THREE.MeshStandardMaterial({
      color: venue.night ? 0x12335b : 0x16899d,
      side: THREE.DoubleSide,
      roughness: 0.23,
      metalness: 0.39,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.seaTime = U.time;
      shader.fragmentShader =
        'uniform float seaTime;\n' +
        shader.fragmentShader.replace(
          '#include <normal_fragment_begin>',
          `
        #include <normal_fragment_begin>
        vec3 st=(vec4(-vViewPosition,0.)*viewMatrix).xyz+cameraPosition;
        vec2 wave=vec2(sin(st.x*4.+sin(st.z*3.+seaTime)*1.6),sin(st.z*6.37+cos(st.x*2.7+seaTime)));
        normal=normalize(mat3(viewMatrix)*vec3(.078*wave.x,1.,.092*wave.y));
        diffuseColor.rgb*=.85+.22*wave.x+.09*wave.y;
      `,
        );
    };
    const surface = new THREE.Mesh(geo, mat);
    surface.receiveShadow = true;
    root.add(surface);
    return surface;
  }
}

// Material overrides for lit windows, structural neon and the LED screen.
// A single program for each class works for all transforms of that mesh.
export function architecture(venue, pores) {
  const cache = new Map();
  function dress(kind, fragment, double = false) {
    if (cache.has(kind)) return cache.get(kind);
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: double ? THREE.DoubleSide : THREE.FrontSide,
    });
    mat.customProgramCacheKey = () => 'playne-' + kind;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.gpTime = U.time;
      sh.uniforms.gpPores = { value: pores };
      sh.vertexShader =
        'varying vec3 gpLocal; varying float blockKey;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          gpLocal=position;
          blockKey=fract(dot(instanceMatrix[3].xz,vec2(.12479,.07681)));
        `);
      sh.fragmentShader =
        'varying vec3 gpLocal; varying float blockKey; uniform float gpTime; uniform sampler2D gpPores;\n' +
        sh.fragmentShader.replace('#include <opaque_fragment>', fragment + '\n#include <opaque_fragment>');
    };
    cache.set(kind, mat);
    return mat;
  }
  return function material(name, fallback) {
    if (['Palm', 'Turbine', 'Petal'].includes(name)) return dress('thin', '', true);
    if (name === 'Castle' || name === 'Turret') {
      // Circumference is an integer number of blocks so the mortar joins
      // continuously at the back of each round tower.
      const round = name === 'Turret';
      return dress(
        round ? 'turret' : 'sandstone',
        `
        vec3 p = gpLocal;
        float around=${round ? 'atan(p.z,p.x-4.5)*(29./6.28318531)' : '(p.x+p.z)*1.13'};
        vec2 face = vec2(around,p.y*2.18);
        vec4 grit = texture2D(gpPores,face*vec2(.22,.115));
        float closeUp=1.-smoothstep(42.,122.,length(vViewPosition));
        face += .035*(grit.ab-.5);
        face.x+=floor(face.y)*.5;
        vec2 cell=floor(face);
        float key=fract(sin(dot(cell,vec2(23.37,113.12)))*1495.7);
        vec2 brick=fract(face);
        vec2 bevel=min(brick,1.-brick)*vec2(1.9,1.);
        float joint=1.-smoothstep(.007,.058,min(bevel.x,bevel.y));
        float rim=(1.-smoothstep(.033,.15,1.-brick.y))*(1.-joint);
        float patina=1.-smoothstep(-2.,5.,p.y+grit.a);
        outgoingLight*=.92+.19*grit.a+(.28*(key-.5)+.22*(grit.b-.5)+.24*rim-.45*joint)*closeUp;
        outgoingLight*=1.-patina*vec3(.31,.28,.39);
      `,
      );
    }
    if (
      name.startsWith('Terrace') ||
      ['Garage', 'GarageSlim', 'Wing'].includes(name) ||
      (!venue.night &&
        ['Highrise', 'Skywalk', 'Stadium', 'Bridge', 'Pagoda', 'Pylon', 'Deck', 'Viaduct'].includes(name))
    ) {
      return dress(
        venue.night ? 'night-glass' : 'day-glass',
        `
        vec2 wall=vec2(gpLocal.x+gpLocal.z,gpLocal.y);
        vec4 grain=texture2D(gpPores,wall*.29);
        float nearFacade = 1.-smoothstep(38.,126.,length(vViewPosition));
        float metal = step(vColor.r*1.48+.034,vColor.b);
        vec2 panel=wall*vec2(.716,.42);
        vec2 edge=abs(fract(panel+.5)-.5);
        vec2 alias=max(fwidth(panel),vec2(.001));
        vec2 seam = 1.-smoothstep(vec2(.003),vec2(.017)+alias*.6,edge);
        float mullion=max(seam.x,seam.y)*nearFacade;
        float shade=fract(sin(dot(floor(panel),vec2(30.174,69.243)))*1974.24);
        vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        float horizon=smoothstep(-.21,.34,ray.y+.07*(grain.a-.5));
        float sky=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
        vec3 tint=mix(vec3(.026,.036,.053),vec3(.5,.71,.83),horizon);
        vec3 windowLight=tint*(.125+.23*sky+.085*shade);
        ${venue.night ? 'windowLight=vec3(.066,.116,.22)*(.36+.24*sky)+vec3(.93,.64,.34)*step(.70,shade);' : ''}
        vec3 glass=outgoingLight*(.42+.26*shade)+windowLight;
        glass*=1.-.6*mullion;
        float base=1.-smoothstep(-1.,4.,gpLocal.y+.45*grain.a);
        outgoingLight*=1.-.31*base+(.29*(grain.a-.5)+.11*(grain.b-.5))*nearFacade;
        outgoingLight=mix(outgoingLight,glass,metal);
      `,
      );
    }
    if (name === 'Dome')
      return dress(
        'dome',
        `
      vec3 n=normalize(gpLocal-vec3(0.,45.,0.));
      float u=atan(n.z,n.x),v=asin(n.y);
      float angle=u*4.+7.*v+1.15*sin(3.*u-gpTime*.6+v*5.)-.65*gpTime;
      vec3 c=.5+.5*cos(angle+vec3(.08,4.1,2.4));
      float lit=.64+.36*sin(angle*2.5+.6*sin(8.*u+4.*v));
      outgoingLight = (.095+lit)*vec3(2.35,.96,2.84)*c*c+.02;
    `,
      );
    if (name === 'Tunnel')
      return dress(
        'tunnel',
        `
      if(vColor.r>.93&&vColor.g>.75)outgoingLight+=vec3(3.9,3.54,2.65);
      else {
        vec2 panel=vec2(gpLocal.x+gpLocal.z,gpLocal.y);
        vec4 grain=texture2D(gpPores,panel*vec2(.31,.24));
        vec2 bevel=abs(fract(panel*vec2(.295,.681)+.5)-.5);
        float joint=1.-smoothstep(.001,.019,min(bevel.x,bevel.y));
        float nearWall=1.-smoothstep(26.,103.,length(vViewPosition));
        float stain=1.-smoothstep(.2,2.4,gpLocal.y+.4*grain.a);
        outgoingLight+=diffuseColor.rgb*.14;
        outgoingLight*=1.-.35*stain+nearWall*(.32*(grain.a-.5)+.14*(grain.b-.5)-.34*joint);
        float underLamp = 1.-smoothstep(.35,2.98,abs(abs(gpLocal.x)-4.65));
        outgoingLight+=vec3(.21,.17,.12)*underLamp*smoothstep(4.,5.9,gpLocal.y);
      }
    `,
      );
    if (!venue.night) return fallback;
    if (name === 'FloodArc' || name === 'Flood')
      return dress(
        'flood',
        `
      if(vColor.r>.93&&vColor.b>.58)outgoingLight+=vec3(6.,7.,8.5);
    `,
      );
    if (name === 'Yas')
      return dress(
        'lattice',
        `
      outgoingLight+=diffuseColor.rgb*vec3(1.47,.84,2.56)*(vColor.r+vColor.g>.53?1.57:.46);
    `,
        true,
      );
    if (name.startsWith('Hotel') || name === 'Sands' || name === 'Highrise')
      return dress(
        'windows',
        `
      // Glass bays around a deep reveal. Filter the sill, mullions and
      // light level into their average as they shrink below a pixel.
      vec2 uv=vec2((gpLocal.x+gpLocal.z)*(.39+.105*blockKey),gpLocal.y*.321);
      vec2 room=floor(uv);
      vec2 sub=fract(uv);
      vec2 aa=clamp(.53*fwidth(uv),vec2(.008),vec2(.49));
      float coverage=1.-smoothstep(.19,1.,max(aa.x,aa.y)*2.);
      vec3 seed=fract(vec3(room.x,room.y,room.y+blockKey*113.)*vec3(.1031,.103,.0973));
      seed+=dot(seed,seed.yzx+33.33);
      vec3 fade=fract((seed.xxy+seed.yzz)*seed.zyx);
      vec2 edge=min(sub,1.-sub);
      vec2 frame=smoothstep(vec2(.065,.19)-aa,vec2(.065,.19)+aa,edge);
      float mid=smoothstep(.018-aa.x,.018+aa.x,abs(sub.x-.5));
      float pane=frame.x*frame.y*(.53+.47*mid);
      float blind=smoothstep(.46+.43*fade.z-aa.y,.46+.43*fade.z+aa.y,sub.y);
      float lamp=smoothstep(.55,.65,fade.x)*(.13+.83*fade.z*fade.z);
      float warm=smoothstep(.23,.41,fade.y);
      vec3 led=mix(vec3(.32,.54,.96),vec3(1.48,.93,.45),warm);
      vec3 interior=led*(lamp*pane)*(.48+.74*sub.y)*(1.-.6*blind);
      vec3 horizon=vec3(.012,.022,.061)*(.47+sub.y*.31);
      vec3 wall=outgoingLight*.38+horizon*(.61+pane);
      wall*=.64+.36*smoothstep(-1.,6.,gpLocal.y);
      vec3 tail=vec3(.081,.061,.045);
      outgoingLight=wall+mix(tail,interior,coverage);
      if(max(vColor.r,vColor.g)>.61)outgoingLight=vColor.rgb*(1.65+.65*blockKey)+wall*.44;
    `,
      );
    if (['Wheel', 'Expo', 'Skywalk', 'Garages', 'Garage', 'Stand'].includes(name))
      return dress(
        'night-frame',
        `
       outgoingLight+=vColor.rgb*step(.69,vColor.r)*.54;
    `,
      );
    return fallback;
  };
}

// Keep the contrast in the HDR clouds and dim the sun below the brightness
// of the circuit lights. Rebuild the environment map from the same pixels.
export function nightSky(hdr) {
  const { data, width, height } = hdr.image;
  const half = hdr.type === THREE.HalfFloatType;
  const get = half ? THREE.DataUtils.fromHalfFloat : (x) => x;
  const put = half ? THREE.DataUtils.toHalfFloat : (x) => x;
  for (let i = 0; i < height; i++) {
    const horizon = Math.exp(-10 * Math.abs(i / height - 0.47));
    for (let j = 0; j < width; j++) {
      const o = (i * width + j) * 4;
      const cloud = Math.log1p(Math.max(0, get(data[o + 1]))) * 0.014;
      const glow = horizon * (0.76 + 0.24 * Math.cos((8 * Math.PI * j) / width));
      data[o] = put(0.0017 + cloud * 0.35 + 0.032 * glow);
      data[o + 1] = put(0.0031 + cloud * 0.62 + 0.033 * glow);
      data[o + 2] = put(0.0109 + cloud * 1.72 + 0.113 * glow);
    }
  }
  hdr.needsUpdate = true;
}

export function lightsAtNight(scene, track) {
  const spots = [0, 1, 2].map(() => {
    const light = new THREE.SpotLight(0xe4f0ff, 850, 61, 1.016, 0.86, 1.93);
    scene.add(light, light.target);
    return light;
  });
  return (s) => {
    const i = Math.round(s / lightsStep);
    for (let j = -1; j < 2; j++) {
      const n = (i + j) * lightsStep;
      const side = (i + j) % 2 === 0 ? 1 : -1;
      const p = point(track, n, 7.75 * side);
      const q = point(track, n, -3 * side);
      const beam = spots[j + 1];
      const fade = Math.min(1, Math.max(0, 3 - (2 * Math.abs(s - n)) / lightsStep));
      beam.intensity = 1050 * fade;
      beam.position.set(p.x, p.y + 15, p.z);
      beam.target.position.set(q.x, q.y, q.z);
    }
  };
}
