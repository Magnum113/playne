import * as THREE from 'three';
import { road } from './circuit.js';

// Unwrap the curved gallery once, using the same two-metre stations as
// the Blender mesh. Each strip retains its grade through the long bend.
export function tunnelLining(geometry, grit) {
  const pos = geometry.attributes.position;
  const local = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const stations = Array.from({ length: 81 }, (_, i) => road(578 + i * 2));
  for (let i = 0; i < pos.count; i++) {
    let best = Infinity,
      slot = 0;
    for (let j = 0; j < stations.length; j++) {
      const p = stations[j];
      const d = (p.x - pos.getX(i)) ** 2 + (p.z - pos.getZ(i)) ** 2;
      if (d < best) {
        best = d;
        slot = j;
      }
    }
    const p = stations[slot],
      x = pos.getX(i) - p.x,
      z = pos.getZ(i) - p.z;
    local.setXYZ(i, 578 + slot * 2 + x * p.sin - z * p.cos, x * p.cos + z * p.sin, pos.getY(i) - p.y);
  }
  geometry.setAttribute('station', local);
  const lining = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  lining.customProgramCacheKey = () => 'port-lining';
  lining.onBeforeCompile = (sh) => {
    sh.uniforms.grit = { value: grit };
    sh.vertexShader =
      'attribute vec3 station; varying vec3 panel;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n panel=station;');
    sh.fragmentShader =
      'uniform sampler2D grit; varying vec3 panel;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float s=panel.x, a=abs(panel.y), h=panel.z;
        float ceiling=step(7.84,h);
        vec2 face=vec2(s,mix(h,panel.y,ceiling));
        vec4 stone=texture2D(grit,face*.46);
        float dist=length(vViewPosition);
        vec2 tile=face*vec2(.5,.91);
        vec2 aa=clamp(fwidth(tile)*.55,.001,.34);
        vec2 edges=abs(fract(tile+.5)-.5);
        vec2 joint=1.-smoothstep(vec2(.003),vec2(.013)+aa,edges);
        float seam=max(joint.x,joint.y)*(1.-smoothstep(.15,.55,aa.x));
        float nearTile=1.-smoothstep(32.,109.,dist);
        float damp=(1.-smoothstep(.45,2.1,h+.38*(stone.b-.5)));
        float rail=abs(h-2.6);
        float beam=abs(a-4.68);
        float lampPool=.65+.35*cos((s-3.)*.785398);
        float fittings=1.-smoothstep(.06,.22,abs(beam-.36));
        float streak=texture2D(grit,vec2(s*.128,h*.064)).b-.5;
        outgoingLight*=.79-.38*damp+nearTile*(.35*(stone.b-.5)+.46*streak-.5*seam);
        outgoingLight*=1.-ceiling*(.21+.53*fittings);
        outgoingLight+=vec3(.01,.085,.134)*exp2(-3.85*rail);
        outgoingLight+=vec3(.205,.172,.12)*ceiling*lampPool*exp2(-2.2*beam);
        outgoingLight+=vec3(.071,.061,.042)*lampPool*smoothstep(3.,7.,h);
        outgoingLight+=vec3(.086,.023,.002)*exp2(-5.1*abs(h-1.08))*smoothstep(-.2,.7,cos((s-1.)*1.0472));
        #include <opaque_fragment>
      `,
      );
  };
  return lining;
}
