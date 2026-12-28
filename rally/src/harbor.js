import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { V, A, U, tex, batch, stationary } from './world.js';
import { road } from './circuit.js';
import { tarmac, reliefMap, poolVisibility } from './asphalt.js';
import { tunnelLining } from './tunnel.js';
import { shadeMaterial } from './occlusion.js';
import { library } from './models.js';
import { boulevard, leafy } from './foliage.js';
import layout from './city-layout.json' with { type: 'json' };

// Draw the original panorama only where the depth buffer is still empty.
// Assigning an equirectangular image to scene.background makes Three create
// a second six-face target and its depth renderbuffers. The PMREM below is
// independent and still supplies filtered lighting for every PBR material.
function panorama(scene, hdr, rotation) {
  const intensity = { value: scene.backgroundIntensity };
  const transform = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(-rotation));
  const material = new THREE.ShaderMaterial({
    uniforms: { skyMap: { value: hdr }, skyRotation: { value: transform }, intensity },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    allowOverride: false,
    vertexShader: `
      varying vec3 skyDirection;
      uniform mat3 skyRotation;
      void main() {
        skyDirection = skyRotation * position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      #include <common>
      varying vec3 skyDirection;
      uniform sampler2D skyMap;
      uniform float intensity;
      void main() {
        vec2 uv = equirectUv(normalize(skyDirection));
        gl_FragColor = vec4(texture2D(skyMap, uv).rgb * intensity, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  dome.name = 'Panorama';
  dome.frustumCulled = false;
  dome.renderOrder = 999;
  dome.layers.enableAll();
  dome.onBeforeRender = () => {
    intensity.value = scene.backgroundIntensity;
  };
  scene.add(dome);
}

// Belfast Sunset. В исходной панораме центр солнца лежит на u=0.609375.
// У неба и отражений одинаковый азимут, включая локальный зонд для машин.
export async function evening(scene, renderer, circuit = false) {
  const hdr = await new HDRLoader().loadAsync(A('lagoon.hdr'));
  if (typeof circuit === 'function') circuit(hdr);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const sun = U.sunD.value;
  const rotation = 0.109375 * 2 * Math.PI - Math.atan2(sun.z, sun.x);
  scene.backgroundIntensity = 1.02;
  panorama(scene, hdr, rotation);
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromEquirectangular(hdr).texture;
  generator.dispose();
  scene.environmentRotation.y = rotation;
  scene.environmentIntensity = 0.89;
  scene.fog = new THREE.FogExp2(new THREE.Color(0.79, 0.81, 1.08), 0.0042);
  if (circuit) return;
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
        vec3 c=mix(vec3(.02,.104,.15),vec3(.52,.48,.64),F)*(.99+ripples*.22);
        c+=vec3(8.,4.2,2.)*pow(max(0.,dot(normalize(normalize(delta)+sun),n)),165.);
        gl_FragColor=vec4(mix(c,vec3(1.34,.99,.94),smoothstep(112.,573.,length(delta))),1.);
      }`,
    }),
  );
  sea.position.y = -1.52;
  scene.add(sea);
}

// Метры по ширине и вдоль кольца хранятся в UV. Полосы, решётка старта,
// следы резины и тени машин повторяют кривизну асфальта без накладных плоскостей.
function pavement(map, normalMap, tread, grit, FX, visibleWater) {
  map.repeat.set(0.19, 0.19);
  normalMap.repeat.copy(map.repeat);
  const material = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.47, 0.47),
    roughness: 0.72,
  });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      cars: U.cars,
      hubs: FX.MB.u.hubs,
      bounds: FX.MX.u.bounds,
      tread: { value: tread },
      grit: { value: grit },
      wetImage: U.tRefl,
      wetView: U.RM,
      visibleWater,
    });
    sh.vertexShader =
      'attribute vec2 finish; varying vec2 metre, coat; varying vec3 onRoad;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n metre = uv; coat=finish; onRoad = position;',
      );
    sh.fragmentShader =
      `
      uniform mat4 cars[4];
      uniform vec4 hubs[16];
      uniform vec2 bounds[4];
      uniform sampler2D tread, grit, wetImage;
      uniform mat4 wetView;
      uniform float visibleWater;
      varying vec2 metre, coat;
      varying vec3 onRoad;
      float paintLine(float d, float halfWidth, float aa){
        return 1.-smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
      }
    ` +
      sh.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      float d=metre.x, s=metre.y, a=abs(d);
      float bend=sin(s*.0376991);
      float lane=d-bend*.42;
      float wear=abs(lane)>1.87 ? lane-sign(lane)*3.81 : lane;
      vec3 rut=texture2D(tread,vec2(wear/6.4+.5,s/9.6)).rgb;
      vec3 gravel=texture2D(grit,onRoad.xz/2.5).rgb;
      float verge=smoothstep(5.65,7.21,a);
      float rubber=rut.b*(1.-verge)*(.81+.19*coat.y);
      float chipGrain=gravel.b-.5;
      float pooling=coat.x+.27*chipGrain+.09*(coat.y-.5)-.28*rubber;
      float wet=smoothstep(.15,.83,pooling)*(1.-verge);
      float gutter=smoothstep(6.6,8.94,a);
      float chip=smoothstep(.002,.086,diffuseColor.g);
      float patchTone=texture2D(map,vec2(d*.031,s*.013)).g;
      diffuseColor.rgb*=mix(vec3(.52,.56,.63),vec3(.98,.95,.93),coat.y)
                        *(.91+patchTone*1.4-.48*rubber-.45*gutter+.29*chipGrain);
      // Узкие швы между участками отремонтированного покрытия.
      float cut=abs(coat.y+.03*chipGrain-.57);
      float seam=(1.-smoothstep(.002,.011,cut))*smoothstep(.19,.62,coat.x+patchTone);
      diffuseColor.rgb*=1.-.4*seam;
      // Размер пикселя в метрах считаем до разрыва на границе повторения.
      float footprint=fwidth(s);
      float ax=clamp(fwidth(d)*.62,.007,.28), az=clamp(footprint*.62,.007,.28);
      float edge=paintLine(a-6.94,.09,ax);
      float stripe=paintLine(mod(s,8.)-4.,1.485,az+.055);
      float dash=paintLine(a-2.27,.065,ax)*mix(stripe,.37125,smoothstep(2.,8.,footprint));
      float box=0.;
      if(s<23.) {
        float slot=clamp(floor(s/6.4),0.,3.);
        float ds=s-slot*6.4-2.57;
        float dx=abs(d-(mod(slot,2.)<.5?2.4:-2.4));
        box=max(paintLine(ds,.082,az)*paintLine(dx,1.44,ax),
                paintLine(dx-1.37,.07,ax)*paintLine(ds+.61,.61,az));
      }
      float line=max(edge,max(box,dash));
      float finish=paintLine(min(s,2000.-s),.776,az)*paintLine(a,7.05,ax);
      float cell=mix(mod(floor(d/.39)+floor(s/.39),2.),.5,smoothstep(.18,.78,footprint));
      vec3 pigment=mix(vec3(.91,.91,.85),mix(vec3(.012,.017,.024),vec3(.94),cell),finish);
      line=max(line,finish);
      diffuseColor.rgb=mix(diffuseColor.rgb,pigment,line*(.56+.34*chip));
      float tunnel=smoothstep(584.,600.,s)*(1.-smoothstep(719.,731.,s));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.53,.67,.85)*(.9+.15*cos(s*.7854)),tunnel);
      float aggregate=1.-smoothstep(.12,.52,footprint);
      float darkEdge=1.-smoothstep(.02,.34,abs(a-7.03));
      diffuseColor.rgb*=(1.-wet*.48)*(1.-.36*darkEdge-.25*gutter+
        aggregate*(.31*chipGrain-.2*smoothstep(.72,.93,gravel.b)*line));
      float contact=1.;
      if(length(vViewPosition)<90.) for(int i=0;i<4;i++){
        vec3 local=(cars[i]*vec4(onRoad,1.)).xyz;
        if(abs(local.x)>2.6||abs(local.z)>4.4||abs(local.y)>2.) continue;
        vec2 q=max(abs(local.xz)-bounds[i]*vec2(.62,.67),vec2(0.));
        float body=exp(-dot(q,q)*4.-abs(local.y)*2.1);
        // Для данной точки ближайшая ступица определяется четвертью кузова.
        int index=4*i+(local.x>0.?1:0)+(local.z>0.?2:0);
        vec4 hub=hubs[index];
        vec2 wheel=(local.xz-hub.xz)/vec2(.175,.255);
        float lift=max(0.,hub.y-local.y-sqrt(hub.w)/.94);
        float tyre=exp(-dot(wheel,wheel)-lift*9.);
        contact*=(1.-.85*body)*(1.-.86*tyre);
      }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          float roughnessFactor=mix(mix(.8,.5,rubber),.08,wet);
          roughnessFactor=mix(roughnessFactor,.57,line*.6);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          vec3 bumps=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
          bumps.xy*=normalScale;
          bumps.xy+=mix((rut.rg-.5)*.81,(gravel.rg-.5)*1.12,verge);
          bumps.xy*=1.-.91*wet;
          normal=normalize(tbn*bumps);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      if(visibleWater>0. && wet>.015) {
        vec4 projected=wetView*vec4(onRoad,1.);
        vec2 st=projected.xy/max(.001,projected.w);
        vec2 edgeUV=min(st,1.-st);
        float fade=smoothstep(.0,.045,min(edgeUV.x,edgeUV.y))
          *(1.-smoothstep(41.,78.,length(vViewPosition)))*visibleWater;
        vec2 wobble=(gravel.rg-.5)*vec2(.013,.029)+(rut.rg-.5)*.021;
        float glossy=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),4.);
        vec2 stepUV=vec2(.0016,.004)*roughnessFactor;
        vec3 reflected=.5*texture2D(wetImage,st+wobble).rgb
          +.25*(texture2D(wetImage,st+wobble+stepUV).rgb+texture2D(wetImage,st+wobble-stepUV).rgb);
        float weight=mix(.11,.96,glossy)*fade*wet;
        outgoingLight=mix(outgoingLight,reflected,weight);
      }
      if (tunnel > .001) {
        float beam=abs(a-4.68);
        float over=.64+.36*cos((s-3.)*.785398);
        float sideLight=exp2(-abs(8.7-a)*1.68);
        float reflectedGlow=exp2(-beam*beam*.84)*over;
        outgoingLight*=1.-tunnel*(.27+.32*gutter);
        outgoingLight+=tunnel*((.9+chipGrain)*vec3(.079,.067,.042)*reflectedGlow
          +vec3(.012,.148,.23)*sideLight);
      }
      outgoingLight*=contact*(1.-.56*rubber*(1.-line));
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
      float blindWidth=fwidth(facade.y)*3.4;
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
        // Далёкие жалюзи отражают среднюю яркость, когда ламели мельче пикселя.
        float blinds=1.-smoothstep(.007,.027,abs(fract(facade.y*3.4)-.5));
        blinds=mix(blinds,.034,smoothstep(.03,.52,blindWidth));
        float edge=smoothstep(.35,.47,abs(fract((side+10.55)/3.08)-.5));
        float ends=1.-smoothstep(42.,116.,length(vViewPosition));
        outgoingLight=mix(outgoingLight,outgoingLight+sky*(.14+.24*tint),.82);
        outgoingLight+=ends*(.12*blinds+.05*edge)*tint;
        outgoingLight*=.69+.38*tint;
        float litWindow=smoothstep(.842,.88,tint)*smoothstep(2.,6.,facade.y);
        outgoingLight+=vec3(1.63,.69,.22)*litWindow*(.81-.35*blinds-.47*edge);
      }
      #include <opaque_fragment>`,
        );
  };
  m.customProgramCacheKey = () => 'hotels';
  return m;
}

function makePanel(text, accent, arrow) {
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
  // Gates and shopfronts share several 1536px signs. Build, upload and
  // generate the mip chain once per distinct design, before the race.
  const signs = new Map();
  function panel(text, accent = false, arrow = 0) {
    const key = [text, accent, arrow].join('|');
    if (!signs.has(key)) signs.set(key, makePanel(text, accent, arrow));
    return signs.get(key);
  }
  const marks = ['PLAYNE', 'ПОРТ АВРОРА', 'МАРИНА', 'PLAYNE', 'МОСТ', 'ФИНИШ'];
  const plane = new THREE.PlaneGeometry(19.95, 2.38);
  layout.Gate.forEach(([x, y, z, a], i) => {
    const sign = new THREE.Mesh(plane, panel(marks[i], i === 0 || i === 3));
    sign.position.set(x, y + 7.46, z);
    sign.rotation.y = a;
    sign.translateZ(0.662);
    scene.add(stationary(sign));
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
    scene.add(stationary(sign));
  });
  const at = (s, d, h, geo, mat, rot) => {
    const r = road(s, d),
      o = new THREE.Mesh(geo, mat);
    o.position.set(r.x, r.y + h, r.z);
    o.rotation.y = rot - r.angle;
    scene.add(stationary(o));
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

// Один тайл щебня проецируется по трём осям. На вертикальном срезе
// скалы и на вершине одинаковый размер зёрен, без полярного растяжения.
function stone(grit) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.grit = { value: grit };
    sh.vertexShader =
      'varying vec3 rock;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rock=position;');
    sh.fragmentShader =
      'uniform sampler2D grit; varying vec3 rock;\n' +
      sh.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
        vec3 N=inverseTransformDirection(normal,viewMatrix);
        vec3 w=N*N;w*=w;w/=dot(w,vec3(1.));
        vec3 X=texture2D(grit,rock.zy/2.5).rgb-.5;
        vec3 Y=texture2D(grit,rock.xz/2.5).rgb-.5;
        vec3 Z=texture2D(grit,rock.xy/2.5).rgb-.5;
        vec3 dv=w.x*vec3(0.,X.y,X.x)+w.y*vec3(Y.x,0.,Y.y)+w.z*vec3(Z.xy,0.);
        normal=normalize(normal+mat3(viewMatrix)*dv*1.95);
        diffuseColor.rgb*=1.+.85*dot(w,vec3(X.b,Y.b,Z.b));`,
      );
  };
  m.customProgramCacheKey = () => 'cliffs';
  return m;
}

export async function harbor(scene, renderer, FX, warmup = scene) {
  const [parts, map, normals, trees, foliage] = await Promise.all([
    library('harbor.glb'),
    tex('asphalt.webp', true),
    tex('tarmac.webp', false),
    boulevard(),
    tex('leaf.webp', true, false),
    evening(scene, renderer),
    document.fonts.load('900 36px Rally', 'ПОРТ АВРОРА'),
  ]);
  const meshes = Object.fromEntries(parts.map(({ name, meshes }) => [name, meshes[0].geometry]));
  const common = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const glass = architecture();
  shadeMaterial(glass);
  Object.assign(meshes, trees);
  const leaves = leafy(foliage),
    grit = reliefMap(false),
    rock = stone(grit);
  const visibleWater = { value: 0 },
    pools = poolVisibility();
  const roadMaterial = pavement(map, normals, reliefMap(true), grit, FX, visibleWater);
  const { strip, focus } = tarmac(roadMaterial);
  scene.add(stationary(strip));
  const lamp = common.clone();
  lamp.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      outgoingLight+=vec3(5.,3.55,1.97)*step(.81,diffuseColor.g);
      #include <opaque_fragment>`,
    );
  };
  lamp.customProgramCacheKey = () => 'lanterns';
  const concrete = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  concrete.onBeforeCompile = (sh) => {
    sh.uniforms.grit = { value: grit };
    sh.vertexShader =
      'varying vec3 street;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n street=position;');
    sh.fragmentShader =
      'uniform sampler2D grit; varying vec3 street;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 joint=abs(fract(street.xz*.58)-.5);
      float slab=smoothstep(.002,.016,min(joint.x,joint.y));
      float roof=abs(normalize(cross(dFdx(street),dFdy(street))).y);
      float blend=roof*(1.-smoothstep(17.,62.,length(vViewPosition)));
      diffuseColor.rgb*=1.-blend*.24*(1.-slab);
      diffuseColor.rgb*=1.+blend*.38*(texture2D(grit,street.xz/2.5).b-.5);`,
      );
  };
  concrete.customProgramCacheKey = () => 'curbs';
  const light = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    color: new THREE.Color(5, 5, 5),
  });
  for (const key of ['Walk', 'Tunnel', 'Neon', 'Quay', 'Bridge', 'Cliffs']) {
    const m =
      key === 'Tunnel'
        ? tunnelLining(meshes[key], grit)
        : key === 'Cliffs'
          ? rock
          : key === 'Neon'
            ? light
            : concrete;
    const o = new THREE.Mesh(meshes[key], m);
    o.castShadow = ['Bridge', 'Tunnel', 'Cliffs'].includes(key);
    o.receiveShadow = true;
    // The first bend exposes these three materials at once. Prime them
    // with the actual race lights and then restore normal frustum culling.
    const parent = m === concrete ? scene : warmup;
    parent.add(o);
  }
  // Собираем один список видимых экземпляров на тип, а не на квартал.
  // В отражениях видны и верхушки, вышедшие за границу основной камеры.
  const tmp = new THREE.Object3D(),
    groups = [];
  const buildings = ['Arc', 'Crown', 'Market', 'Hotel', 'Riviera', 'Jet', 'Sky'];
  const count = buildings.reduce((n, name) => n + layout[name].length, 0);
  // Тысячи балконов и окон одного дома отбрасывают тень как единый объём.
  // В цветовом кадре этот блок ничего не рисует, виден настоящий фасад.
  const blocks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(19.2, 1, 15.4),
    new THREE.MeshBasicMaterial({ depthWrite: false, colorWrite: false }),
    count,
  );
  blocks.castShadow = true;
  // Do not share depth state with textured props entering the sun frustum.
  // The building proxy only ever needs a solid instanced shadow.
  blocks.customDepthMaterial = new THREE.MeshDepthMaterial();
  blocks.geometry.setDrawRange(0, 0);
  blocks.onBeforeShadow = () => blocks.geometry.setDrawRange(0, Infinity);
  blocks.onAfterShadow = () => blocks.geometry.setDrawRange(0, 0);
  blocks.name = 'BuildingShadows';
  scene.add(blocks);
  let block = 0;
  for (const [key, poses] of Object.entries(layout)) {
    const hotel = buildings.includes(key);
    const tree = key === 'Tree' || key === 'Palm';
    const material = hotel ? glass : key === 'Lamp' ? lamp : tree || key === 'TreeLow' ? leaves : common;
    function group(name) {
      const o = new THREE.InstancedMesh(meshes[name], material, poses.length);
      o.castShadow = !hotel && key !== 'Boat';
      o.receiveShadow = true;
      o.name = name;
      // The first bend brings several facades into the reflection at once.
      (hotel ? warmup : scene).add(stationary(o));
      return batch(o);
    }
    const close = group(key),
      far = tree ? group(key + 'Low') : null;
    const geo = meshes[key];
    const distance = hotel || key === 'Wheel' ? 540 : key === 'Boat' ? 325 : key === 'TreeLow' ? 125 : 250;
    if (hotel) geo.computeBoundingBox();
    const instances = poses.map(([x, y, z, rot, sx, sy, sz]) => {
      tmp.position.set(x, y, z);
      tmp.rotation.y = rot;
      tmp.scale.set(sx, sy, sz);
      tmp.updateMatrix();
      const matrix = tmp.matrix.clone();
      const sphere = geo.boundingSphere.clone().applyMatrix4(matrix);
      if (hotel) {
        const h = sy * (geo.boundingBox.max.y - 0.65);
        tmp.position.y += h * 0.5;
        tmp.scale.y = h;
        tmp.updateMatrix();
        blocks.setMatrixAt(block++, tmp.matrix);
      }
      return { sphere, matrix, limit: (distance + sphere.radius) ** 2 };
    });
    groups.push({ instances, close, far, shadows: !hotel && key !== 'Boat' });
  }
  signage(warmup);
  return {
    common,
    meshes,
    strip,
    roadMaterial,
    visibleWater,
    focusWater(eye, frustum) {
      visibleWater.value = pools(eye, frustum);
      return visibleWater.value;
    },
    near(eye, main, mirror, sun) {
      focus(eye);
      for (const { instances, close, far, shadows } of groups) {
        for (let i = 0; i < instances.length; i++) {
          const { sphere, matrix, limit } = instances[i];
          const dist = eye.distanceToSquared(sphere.center);
          if (dist > limit) continue;
          const visible = !main || main.intersectsSphere(sphere) || mirror?.intersectsSphere(sphere);
          if (!visible && (!shadows || !sun?.intersectsSphere(sphere))) continue;
          (far && dist > 78 ** 2 ? far : close).add(i, matrix);
        }
        close.finish();
        far?.finish();
      }
    },
  };
}
