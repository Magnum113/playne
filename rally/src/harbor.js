import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { V, A, U, tex } from './world.js';
import { road } from './circuit.js';
import { library } from './models.js';
import layout from './city-layout.json' with { type: 'json' };

// Панорама для отражений и неба. Прямой свет идёт от солнца с картой теней.
async function daylight(scene) {
  const hdr = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(A('lagoon.hdr'));
  const pixels = hdr.image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const k = 22 / Math.max(22, pixels[i], pixels[i + 1], pixels[i + 2]);
    for (let j = 0; j < 3; j++) pixels[i + j] *= k;
  }
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;
  scene.environment = hdr;
  scene.environmentIntensity = 2.21;
  scene.environmentRotation.y = 1.1;
  scene.fog = new THREE.FogExp2(new THREE.Color(0.94, 1.31, 1.66), 0.00375);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 20),
    new THREE.ShaderMaterial({
      uniforms: { hdr: { value: hdr }, sun: U.sunD },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
    varying vec3 d;
    void main() {
      d=position;
      gl_Position=(projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.)).xyww;
    }`,
      fragmentShader: `
    varying vec3 d;
    uniform sampler2D hdr; uniform vec3 sun;
    void main(){
      vec3 v=normalize(d);
      vec2 uv=vec2(fract(atan(v.z,v.x)/6.283185+.64),.5+asin(clamp(v.y+.095,.12,.999))/3.141593);
      vec3 sky=texture2D(hdr,uv).rgb*vec3(3.2,4.35,5.);
      sky=mix(vec3(1.,1.4,1.64),sky,smoothstep(-.035,.112,v.y));
      float a=clamp(dot(v,sun),0.,1.);
      sky+=vec3(1.0,.84,.64)*(2.7*pow(a,80.)+8.*pow(a,1700.)+15.*smoothstep(.99985,.99995,a));
      gl_FragColor=vec4(sky,1.);
    }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(3800, 3800).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { time: U.time, sun: U.sunD },
      vertexShader: `
      varying vec3 worldPos;
      void main(){worldPos=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);}`,
      fragmentShader: `
      varying vec3 worldPos;
      uniform float time;
      uniform vec3 sun;
      void main(){
        vec3 delta = cameraPosition-worldPos;
        vec2 st = worldPos.xz;
        float ripples = .55*sin(1.9*st.y + cos(st.x*2.7+time) + 1.48*time)
                         + .22*sin(st.x*3.1+st.y*6.7-time*1.72) + .36*cos(st.y*.91-st.x*.66+.8*time);
        vec3 n=normalize(vec3(.096*ripples,1.,.09*sin(2.5*st.y+time+ripples)));
        float F=pow(1.-clamp(dot(n,normalize(delta)),0.,1.),4.);
        vec3 c=mix(vec3(.018,.28,.36),vec3(.11,.44,.69),F)*(.99+ripples*.22);
        c+=vec3(4.,3.7,3.2)*pow(max(0.,dot(normalize(normalize(delta)+sun),n)),165.);
        gl_FragColor=vec4(mix(c,vec3(.97,1.36,1.67),smoothstep(112.,573.,length(delta))),1.);
      }`,
    }),
  );
  sea.position.y = -1.52;
  scene.add(sea);
}

// Метры по ширине и вдоль кольца хранятся в UV. Полосы, решётка старта,
// следы резины и тени машин повторяют кривизну асфальта без накладных плоскостей.
function pavement(map, normalMap) {
  map.repeat.set(0.19, 0.19);
  normalMap.repeat.copy(map.repeat);
  const material = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.47, 0.47),
    roughness: 0.72,
  });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.cars = U.cars;
    sh.vertexShader =
      'varying vec2 metre; varying vec3 onRoad;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n metre = uv; onRoad = position;',
      );
    sh.fragmentShader =
      `
      uniform mat4 cars[4];
      varying vec2 metre;
      varying vec3 onRoad;
      float paintLine(float d, float halfWidth){
        float aa=clamp(fwidth(d)*.62,.007,.28);
        return 1.-smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
      }
    ` +
      sh.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      float d=metre.x, s=metre.y, a=abs(d);
      float bend=sin(s*.037);
      float rubber=1.-smoothstep(.11,.71,abs(abs(d-bend*.42)-.89));
      rubber+=.73*(1.-smoothstep(.13,.49,abs(abs(a-3.66)-.86)));
      float gutter=smoothstep(6.6,8.94,a);
      float chip=smoothstep(.002,.086,diffuseColor.g);
      float patchTone=texture2D(map,vec2(d*.031,s*.013)).g;
      diffuseColor.rgb*=vec3(.61,.68,.78)*(.88+patchTone*1.4-.23*rubber-.45*gutter);
      float edge = paintLine(a-6.94,.09);
      float dash = paintLine(a-2.27,.065)*(1.-smoothstep(1.43,1.54,abs(mod(s,8.)-4.)));
      float box = 0.;
      for(int i=0;i<4;i++) {
        float ds=s-float(i)*6.4-2.57;
        float dx=abs(d-(mod(float(i),2.)<.5?2.4:-2.4));
        box=max(box,paintLine(ds,.082)*step(dx,1.44));
        box=max(box,paintLine(dx-1.37,.07)*step(-1.22,ds)*step(ds,0.));
      }
      float line=max(edge,max(box,dash));
      float finish=step(min(s,2000.-s),.776)*step(a,7.05);
      float cell=mod(floor(d/.39)+floor(s/.39),2.);
      vec3 pigment=mix(vec3(.91,.91,.85),mix(vec3(.012,.017,.024),vec3(.94),cell),finish);
      line=max(line,finish);
      diffuseColor.rgb=mix(diffuseColor.rgb,pigment,line*(.56+.34*chip));
      float tunnel=smoothstep(584.,600.,s)*(1.-smoothstep(719.,731.,s));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.53,.67,.85)*(.9+.15*cos(s*.7854)),tunnel);
      float contact=1.;
      for(int i=0;i<4;i++){
        vec3 local=(cars[i]*vec4(onRoad,1.)).xyz;
        vec2 q=max(abs(local.xz)-vec2(.65,1.65),vec2(0.));
        contact*=1.-.86*exp(-dot(q,q)*4.-abs(local.y)*2.1);
      }`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      outgoingLight*=contact;
      #include <opaque_fragment>`,
        );
  };
  material.customProgramCacheKey = () => 'marks';
  return material;
}

function architecture() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.84 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader =
      'varying vec3 facade;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n facade=position;');
    sh.fragmentShader =
      'varying vec3 facade;\n' +
      sh.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      float glass=step(diffuseColor.r*1.34,diffuseColor.b)*step(.047,diffuseColor.b);
      roughnessFactor=mix(.82,.18,glass);
      diffuseColor.rgb*=.72+.28*smoothstep(-1.,7.,facade.y);
      diffuseColor.rgb*=1.-glass*.41;`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
      #include <metalnessmap_fragment>
      metalnessFactor=mix(.02,.53,glass);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      if(glass>.5) {
        vec3 reflection = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        float side = abs(facade.x)>9.31 ? facade.z : facade.x;
        float column=floor((side+10.55)/3.08);
        vec2 cell = vec2(column, floor((facade.y-.96)/3.1));
        float tint=fract(14.03*sin(dot(cell,vec2(4.09,15.46))));
        float street=atan(reflection.x,reflection.z)*5.;
        float skyline=fract(5.78*sin(floor(street)*76.43))*.33;
        float horizon = smoothstep(.02+skyline,.045+skyline,reflection.y);
        vec3 sky=mix(vec3(.11,.18,.27),vec3(.39,.67,.95),horizon);
        float blinds=1.-smoothstep(.007,.027,abs(fract(facade.y*3.4)-.5));
        float edge=smoothstep(.35,.47,abs(fract((side+10.55)/3.08)-.5));
        float ends=1.-smoothstep(42.,116.,length(vViewPosition));
        outgoingLight=mix(outgoingLight,outgoingLight+sky*(.14+.24*tint),.82);
        outgoingLight+=ends*(.19*blinds+.06*edge)*tint;
        outgoingLight*=.69+.38*tint;
      }
      #include <opaque_fragment>`,
        );
  };
  m.customProgramCacheKey = () => 'hotels';
  return m;
}

function panel(text, accent = false, arrow = 0) {
  const c = document.createElement('canvas'),
    ctx = c.getContext('2d');
  c.width = arrow ? 384 : 1536;
  c.height = 192;
  ctx.fillStyle = arrow ? '#111723' : accent ? '#e84412' : '#081424';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = arrow ? '#ffcd32' : accent ? '#161c29' : '#ff5b16';
  if (arrow) {
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(64 + i * 128, 96);
      ctx.scale(arrow, 1);
      ctx.beginPath();
      for (const [x, y] of [
        [-55, -78],
        [9, -78],
        [62, 0],
        [9, 78],
        [-55, 78],
        [-1, 0],
      ])
        ctx.lineTo(x, y);
      ctx.fill();
      ctx.restore();
    }
  } else {
    ctx.transform(1, 0, -0.21, 1, 16, 0);
    for (const a of [104, 1328]) for (let i = 0; i < 3; i++) ctx.fillRect(a + i * 43, 35, 34, 122);
    ctx.font = '900 117px Rally, sans-serif';
    ctx.fillStyle = '#fffbeb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 768, 101, 960);
  }
  const map = new THREE.CanvasTexture(c);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, color: new THREE.Color(1.7, 1.7, 1.7) });
}

function signage(scene) {
  const marks = ['PLAYNE', 'ПОРТ АВРОРА', 'МАРИНА', 'PLAYNE', 'МОСТ', 'ФИНИШ'];
  const plane = new THREE.PlaneGeometry(19.95, 2.38);
  layout.Gate.forEach(([x, y, z, a], i) => {
    const sign = new THREE.Mesh(plane, panel(marks[i], i === 0 || i === 3));
    sign.position.set(x, y + 7.46, z);
    sign.rotation.y = a;
    sign.translateZ(0.662);
    scene.add(sign);
  });
  const arrows = [panel('', false, -1), panel('', false, 1)];
  const turnGeometry = new THREE.PlaneGeometry(4.4, 1.97);
  const blade = new THREE.PlaneGeometry(8.7, 1.55);
  const sponsors = [panel('PLAYNE'), panel('АВРОРА', true)];
  const fascia = new THREE.PlaneGeometry(5.9, 0.65);
  const stores = ['МАРИНА', 'БОКСЫ', 'МОТОР', 'ПОРТ АВРОРА'].map((name, i) => panel(name, !!(i % 2)));
  layout.Store.forEach(([x, y, z, a], i) => {
    const sign = new THREE.Mesh(fascia, stores[i % stores.length]);
    sign.position.set(x, y + 3.79, z);
    sign.rotation.y = a;
    sign.translateZ(0.322);
    scene.add(sign);
  });
  const at = (s, d, h, geo, mat, rot) => {
    const r = road(s, d),
      o = new THREE.Mesh(geo, mat);
    o.position.set(r.x, r.y + h, r.z);
    o.rotation.y = rot - r.angle;
    scene.add(o);
  };
  for (const [s, d] of [
    [145, 1],
    [336, -1],
    [476, 1],
    [754, 1],
    [973, -1],
    [1267, 1],
    [1722, 1],
  ]) {
    for (let i = 0; i < 4; i++)
      at(s + i * 10, -d * 10.4, 1.72, turnGeometry, arrows[d > 0 ? 1 : 0], d * 0.94);
  }
  for (const s of [52, 220, 425, 516, 850, 1130, 1360, 1852, 1952]) {
    for (let i = 0; i < 3; i++) {
      const side = s % 3 === 0 ? 1 : -1;
      at(s + i * 9, side * 10.01, 1.56, blade, sponsors[i % 2], (-side * Math.PI) / 2);
    }
  }
}

export async function harbor(scene) {
  const [parts, map, normals] = await Promise.all([
    library('harbor.glb'),
    tex('asphalt.webp', true),
    tex('tarmac.webp', false),
    daylight(scene),
    document.fonts.load('900 36px Rally', 'ПОРТ АВРОРА'),
  ]);
  const meshes = Object.fromEntries(parts.map(({ name, meshes }) => [name, meshes[0].geometry]));
  const common = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const glass = architecture();
  const concrete = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  concrete.onBeforeCompile = (sh) => {
    sh.vertexShader =
      'varying vec3 street;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n street=position;');
    sh.fragmentShader =
      'varying vec3 street;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 joint=abs(fract(street.xz*.58)-.5);
      float slab=smoothstep(.002,.016,min(joint.x,joint.y));
      float roof=abs(normalize(cross(dFdx(street),dFdy(street))).y);
      float blend=roof*(1.-smoothstep(17.,62.,length(vViewPosition)));
      diffuseColor.rgb*=1.-blend*.24*(1.-slab);`,
      );
  };
  concrete.customProgramCacheKey = () => 'curbs';
  const light = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    color: new THREE.Color(5, 5, 5),
  });
  for (const key of ['Road', 'Walk', 'Tunnel', 'Neon', 'Quay', 'Bridge', 'Cliffs']) {
    const m = key === 'Road' ? pavement(map, normals) : key === 'Neon' ? light : concrete;
    const o = new THREE.Mesh(meshes[key], m);
    o.castShadow = ['Bridge', 'Tunnel', 'Cliffs'].includes(key);
    o.receiveShadow = true;
    scene.add(o);
  }
  const tmp = new THREE.Object3D();
  const groups = [];
  for (const [key, poses] of Object.entries(layout)) {
    const hotel = ['Arc', 'Crown', 'Market', 'Hotel', 'Riviera', 'Jet', 'Sky'].includes(key);
    // Делим повторяющиеся модули на небольшие участки для отсечения за камерой.
    const cells = new Map();
    for (const p of poses) {
      const cell = Math.floor(p[0] / 94) + ',' + Math.floor(p[2] / 94);
      if (!cells.has(cell)) cells.set(cell, []);
      cells.get(cell).push(p);
    }
    for (const batch of cells.values()) {
      const o = new THREE.InstancedMesh(meshes[key], hotel ? glass : common, batch.length);
      batch.forEach(([x, y, z, a, sx, sy, sz], i) => {
        tmp.position.set(x, y, z);
        tmp.rotation.y = a;
        tmp.scale.set(sx, sy, sz);
        tmp.updateMatrix();
        o.setMatrixAt(i, tmp.matrix);
      });
      o.castShadow = key !== 'Boat';
      o.receiveShadow = true;
      o.computeBoundingSphere();
      scene.add(o);
      const far = hotel || key === 'Wheel' ? 550 : key === 'Boat' ? 325 : 248;
      groups.push([o, (far + o.boundingSphere.radius) ** 2]);
    }
  }
  signage(scene);
  return {
    common,
    meshes,
    near(eye) {
      for (const [o, radius] of groups) o.visible = eye.distanceToSquared(o.boundingSphere.center) < radius;
    },
  };
}
