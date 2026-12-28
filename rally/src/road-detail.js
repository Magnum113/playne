import * as THREE from 'three';
import { RoadState } from './road-state.js';
import wearUrl from './materials/wear.webp?inline';

// A single filtered atlas is shared by the glass, paint and tyres. The URL
// is inline in both builds, so it requires no extra network request.
const mask = { value: null };
let loading;
export function prepareWear() {
  return (loading ??= new THREE.TextureLoader().loadAsync(wearUrl).then((map) => {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    mask.value = map;
  }));
}

// The heat and dirt model is independent of the loaded mesh, so a change
// of opponent LOD can never swap the damage or restart the tyre wear.
export function coating(winter = false, single = false) {
  const state = new RoadState(winter, single);
  const film = new THREE.Vector4();
  const ends = new THREE.Vector4();
  const side = new THREE.Vector2();
  const flex = new THREE.Vector4();
  const pose = new THREE.Vector4(0, 0, 1, 0);
  const radii = new THREE.Vector2(0.335, 0.335);
  const shared = {
    wearMask: mask,
    roadFilm: { value: film },
    roadScars: { value: ends },
    roadFlank: { value: side },
  };
  const contact = { roadPose: { value: pose }, roadFlex: { value: flex }, roadRadius: { value: radii } };
  function update(matrix) {
    const m = matrix.elements;
    pose.set(m[12], m[14], m[0], m[2]);
    film.set(state.dust, state.wet, state.wear, state.pickup);
    ends.set(state.frontSide, state.frontHit, state.rearSide, state.rearHit);
    side.set(state.flank, state.sideHit);
    flex.set(
      state.compression(-1, true),
      state.compression(1, true),
      state.compression(-1, false),
      state.compression(1, false),
    );
  }
  return { state, update, shared, contact, radii, winter };
}

const declarations = `
  uniform sampler2D wearMask;
  uniform vec4 roadFilm, roadScars;
  uniform vec2 roadFlank;
`;

// Positions are fixed to the paint, not camera coordinates. A late hit on
// the opposite end therefore cannot move the earlier scrape across the car.
export function coatShader(shader, coat, { glass = false, formula = false } = {}) {
  Object.assign(shader.uniforms, coat.shared);
  const pos = formula ? 'gpPos' : 'shellPos';
  const base = `
    vec3 loc = ${pos};
    float tail = smoothstep(.30, 1.48, loc.z);
    float sidePanel = smoothstep(.45, .91, abs(loc.x));
    float lower = 1.-smoothstep(.24, ${formula ? '.97' : '1.22'},loc.y);
    vec2 printUV = vec2(loc.x+.85*loc.z,loc.y-.105*loc.z+.067*abs(loc.x));
    vec3 pat = texture2D(wearMask,printUV*vec2(.76,.97)).rgb;
    float spray = clamp(.33+sidePanel*.78+tail*.78,0.,1.26)*lower;
    float spots = smoothstep(.53,.87,pat.r);
    float soil = roadFilm.x*clamp((pat.r*.87+spots*1.52)*spray,0.,1.);
    float bead = roadFilm.y*spots;
    vec2 endHit = mix(roadScars.xy,roadScars.zw,step(0.,loc.z));
    float along = smoothstep(.66,1.69,abs(loc.z));
    float endMask = endHit.y*along*(1.-smoothstep(.14,1.06,abs(loc.x-.78*endHit.x)));
    float rub = roadFlank.y*sidePanel*(1.-smoothstep(.39,1.8,abs(loc.z)))*
      (.04+.96*step(0.,loc.x*roadFlank.x));
    float distress = max(endMask,rub);
  `;
  if (glass) {
    shader.fragmentShader =
      declarations +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      {
        ${base}
        float other = step(.67,abs(loc.x))*(1.-smoothstep(.54,1.03,abs(loc.z)));
        float origin = mix(.46*endHit.x,.18*roadFlank.x,other);
        vec2 st = vec2(mix(loc.x,loc.z,other)-origin,loc.y-.91);
        vec2 cell = st*vec2(.93,1.35)+.5;
        float crack = texture2D(wearMask,clamp(cell,.002,.998)).b;
        float reach = max(distress, endHit.y*along*.68+rub*.2);
        float damage = smoothstep(.23,.71,max(reach,panelHit));
        outgoingLight = mix(outgoingLight,vec3(.27,.20,.14),.24*soil);
        outgoingLight += vec3(.24,.31,.38)*bead*.23;
        outgoingLight = mix(outgoingLight,vec3(.69,.85,.98),damage*crack*.96);
      }
      #include <opaque_fragment>
    `,
      );
  } else {
    shader.fragmentShader =
      declarations +
      shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `
      {
        ${base}
        vec3 mud = ${coat.winter ? 'vec3(.75,.85,.97)' : 'mix(vec3(.33,.211,.106),vec3(.094,.067,.045),roadFilm.y)'};
        float smear = smoothstep(.12,.81,distress);
        float scuff = smoothstep(.12,.72,pat.g)*smear;
        float peeled = clamp(scuff + .31*smear*spots,0.,1.);
        diffuseColor.rgb = mix(diffuseColor.rgb,mud*(.41+pat.r),soil*.91);
        diffuseColor.rgb *= 1.-smear*(.16+.44*pat.r);
        diffuseColor.rgb = mix(diffuseColor.rgb,${formula ? 'vec3(.067,.07,.084)' : 'vec3(.42,.45,.48)'},peeled);
        roughnessFactor = mix(roughnessFactor,.88,min(.98,soil+scuff*.9));
        roughnessFactor = mix(roughnessFactor,.105,min(.88,roadFilm.y*.27+.62*bead));
        metalnessFactor *= 1.-soil*.88;
        ${formula ? '' : 'metalnessFactor = mix(metalnessFactor,.73,peeled);'}
      }
      #include <lights_physical_fragment>
    `,
      );
  }
}

// The wheel spins in model space. Projecting the world up vector into that
// frame keeps the flat contact patch underneath the hub at every angle.
// The axle is X on road cars, Y in the original rally wheel GLB.
export function flexShader(shader, coat, rally = false) {
  Object.assign(shader.uniforms, coat.contact);
  shader.vertexShader =
    `
    uniform vec4 roadPose, roadFlex;
    uniform vec2 roadRadius;
    varying vec3 rubberPos;
  ` +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
    #include <begin_vertex>
    {
      vec2 xy = modelMatrix[3].xz - roadPose.xy;
      float rightWheel = step(0.,dot(xy,roadPose.zw));
      float rearWheel = step(0.,dot(xy,vec2(-roadPose.w,roadPose.z)));
      float radius = mix(roadRadius.x,roadRadius.y,rearWheel);
      vec2 sink = mix(roadFlex.xy,roadFlex.zw,rearWheel);
      float flatten = mix(sink.x,sink.y,rightWheel);
      vec3 up = vec3(modelMatrix[0].y,modelMatrix[1].y,modelMatrix[2].y);
      float h = dot(up,position);
      float axial = position.${rally ? 'y' : 'x'};
      float contact = smoothstep(.74,.975,-h/radius);
      float pressed = min(flatten,max(0.,-h-radius+flatten+.002));
      transformed += up*pressed;
      transformed.${rally ? 'y' : 'x'} += .71*flatten*contact*clamp(axial*12.,-1.,1.);
      rubberPos = vec3(axial,position.${rally ? 'x' : 'y'},position.z)/radius;
    }
  `,
    );
}

export function tyreShader(material, coat, rally = false) {
  const old = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-tread-' + (rally ? 'stud' : 'road') + Number(coat.winter);
  material.onBeforeCompile = function (shader, renderer) {
    old.call(this, shader, renderer);
    flexShader(shader, coat, rally);
    Object.assign(shader.uniforms, coat.shared);
    shader.fragmentShader =
      declarations +
      'varying vec3 rubberPos;\n' +
      shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `
      {
        float rad=length(rubberPos.yz);
        float tread=smoothstep(.84,.98,rad);
        float sideWall=smoothstep(.73,.84,rad);
        vec3 fleck=texture2D(wearMask,vec2(rubberPos.x*.68+rubberPos.y*.22,rubberPos.z*.81)).rgb;
        float shoulder=smoothstep(.22,.41,abs(rubberPos.x));
        float lines=sin(rubberPos.x*143.+rubberPos.z*1.32);
        float grain=(1.-smoothstep(.011,.05,fwidth(rubberPos.x)))*lines;
        float wear=roadFilm.z*(.44*shoulder+fleck.r*1.46);
        // The shoulder collects dirt first. Raised circumferential ribs
        // and mould marks fade when they are smaller than a screen pixel.
        float mud=sideWall*clamp(roadFilm.w*(.068+fleck.r*.76)+roadFilm.x*smoothstep(.54,.91,fleck.r),0.,1.);
        float nearRubber=1.-smoothstep(.006,.036,fwidth(rad));
        float angle=atan(rubberPos.y,rubberPos.z);
        float ridge=1.-smoothstep(.003,.012,abs(rad-.923));
        float rib=sin(rad*226.0);
        float mould=smoothstep(.48,.8,sin(66.*angle+rad*24.))*(1.-smoothstep(.011,.026,abs(rad-.881)));
        float bead=sideWall*(1.-smoothstep(.94,.99,rad))*nearRubber;
        diffuseColor.rgb*=1.+bead*(.163*rib+.52*ridge+.27*mould);
        diffuseColor.rgb+=vec3(.009,.009,.011)*bead*(ridge+mould);
        float groove=1.-smoothstep(.008,.024+min(.12,fwidth(rubberPos.x)),abs(abs(rubberPos.x)-.185));
        diffuseColor.rgb*=(1.+tread*(.12*grain-.58*groove+.83*wear));
        diffuseColor.rgb=mix(diffuseColor.rgb,${coat.winter ? 'vec3(.64,.72,.84)' : 'vec3(.168,.104,.066)'},.67*mud);
        roughnessFactor=mix(roughnessFactor,mix(.91,.42,roadFilm.y),sideWall);
      }
      #include <lights_physical_fragment>
    `,
      );
  };
}
