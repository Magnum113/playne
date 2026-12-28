import * as THREE from 'three';

const paints = {
  monza: ['#0c985f', '#d61e2d', '#318f6a'],
  spa: ['#d12a37', '#f7c81f', '#268e79'],
  silverstone: ['#151925', '#f4f4ef', '#149978'],
  spielberg: ['#ed273b', '#ffffff', '#258777'],
  suzuka: ['#f22d34', '#fafaf9', '#219868'],
  interlagos: ['#197848', '#ffd53f', '#36a175'],
  austin: ['#d52539', '#f7f3f5', '#254181'],
  melbourne: ['#009666', '#fffbee', '#15839a'],
  shanghai: ['#da3538', '#fdf6f6', '#6a9c5d'],
  miami: ['#26d3d8', '#f65eae', '#106497'],
  montreal: ['#e62b28', '#f5fff6', '#189161'],
  monaco: ['#e52f40', '#f4f2e7', '#754f51'],
  barcelona: ['#dc2d26', '#fffaf4', '#61a76e'],
  hungaroring: ['#dd2c27', '#fffbf9', '#33845c'],
  zandvoort: ['#f04419', '#fffdfb', '#e36c28'],
  madrid: ['#e22432', '#fff3e1', '#426ca1'],
  baku: ['#cd2b3c', '#f0f5ff', '#1e6688'],
  sepang: ['#d33831', '#fbfefe', '#409055'],
  singapore: ['#c63336', '#fdf2f0', '#336463'],
  mexico: ['#138857', '#f8f5e6', '#e44240'],
  vegas: ['#f73378', '#eef9fa', '#7c2d86'],
  lusail: ['#941939', '#f5f6ea', '#45addb'],
  yasmarina: ['#f43b3a', '#ffefed', '#21baba'],
};

// The road and pit slab have a shared continuous UV in metres: lateral
// displacement / distance down the lap. No coplanar planes for the paint,
// no extra draw calls for the rubbered line, marshalling or grid stencils.
export function raceSurface(track, asphalt, maps, venue) {
  const mat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.88 });
  mat.customProgramCacheKey = () => 'gp-track-v2-' + track.key;
  mat.onBeforeCompile = (shader) => {
    const [stripe1, stripe2, apron] = paints[track.key];
    shader.uniforms.gpTire = { value: maps.tread };
    shader.uniforms.gpGrain = { value: maps.grain };
    for (const [k, v] of Object.entries({ stripe1, stripe2, apron }))
      shader.uniforms[k] = { value: new THREE.Color(v) };
    shader.vertexShader =
      'attribute vec3 lane; varying vec3 vLane; varying vec3 gpPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLane = lane; gpPos = position;',
      );
    shader.fragmentShader =
      `
      varying vec3 vLane;
      varying vec3 gpPos;
      uniform sampler2D gpTire, gpGrain;
      uniform vec3 stripe1, stripe2, apron;
      float paint(float x, float width, float aa) {
        return 1. - smoothstep(width-aa, width+aa, abs(x));
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      float s = vMapUv.y;
      float d = vMapUv.x;
      float q = abs(d) - ${(track.width * 0.5).toFixed(2)};
      float aax = clamp(fwidth(d)*.45,.002,.22);
      float footprint = fwidth(s);
      float aay = clamp(footprint*.45,.003,.43);
      vec3 white = vec3(.90,.92,.89);
      vec3 green = vec3(.09,.89,.54);
      vec2 roadUv = vec2(d,s);
      vec2 p = vec2(d*.11 + .16*sin(s*.027), s*.104);
      vec3 paving = mix(texture2D(map,p).rgb,texture2D(map,p.yx*1.72).rgb,.39);
      float grit = clamp(paving.r*4. + .57,.71,1.42);
      float rubber = texture2D(map,vec2(d*.77 + .02*sin(s*.34), s*.031)).r;
      float delta = d-vLane.x;
      vec4 tireTile = texture2D(gpTire,vec2(delta/6.4+.5,s/9.6));
      vec4 grainTile = texture2D(gpGrain,gpPos.xz/2.5);
      float rubberLine = abs(delta)-.83;
      float driven = paint(delta,1.56,.7);
      float scrub = paint(rubberLine+(.5-tireTile.a)*.17,.40,.32);
      float stress = .27+.73*vLane.y;
      float tyre = tireTile.b*driven*.81 + .31*driven + scrub*stress*(.46+.43*tireTile.a);
      float pooled = texture2D(gpGrain,vec2(d*.027,s*.0057)).a +
        .14*texture2D(gpGrain,vec2(d*.092,s*.024)).a;
      float pond = smoothstep(.651,.783,pooled)*(1.-smoothstep(-.4,.2,q));
      float wet = clamp((.88-roughness)*2.5,0.,1.);
      float tread = paint(abs(abs(d)-2.65)-.83,.19,.12);
      float groove = smoothstep(.7,1.,vLane.y);
      vec3 color = (.68*paving + .012)*vec3(.78,.93,1.16);
      // Lighter aggregate off line, polished tyre bands on the racing line,
      // and the thin joint between adjacent paver runs.
      float seam = paint(abs(d)-3.83,.034,.018+aax);
      float nearRoad=1.-smoothstep(.19,1.36,footprint);
      float chips=smoothstep(.57,.84,grainTile.b)*nearRoad;
      float debris=smoothstep(-2.2,-.18,q)*(.56+.44*groove);
      color *= (.97+1.24*rubber)*(1.-(.31+.09*groove)*tyre-.14*tread);
      color *= 1.-.33*seam-.36*chips*debris+.21*(grainTile.a-.5);
      float l = d * ${track.pitSide.toFixed(1)};
      float roadSide = ${(track.width * 0.5).toFixed(2)};
      float gate = smoothstep(${-track.pitIn - 40}.,${-track.pitIn}.,s)*(1.-smoothstep(${track.pitOut}.,${track.pitOut + 40}.,s));
      float pit = step(.0, l)*gate;
      // Average repeating paint when its period falls below one screen pixel.
      float bands = 1.-smoothstep(.85,3.8,footprint);
      float flip = mix(.5,smoothstep(-.02-aay,.02+aay,sin(s*1.67)),bands);
      vec3 border = mix(stripe1,stripe2,flip);
      vec3 dirt = mix(vec3(.12,.214,.047),vec3(.475,.358,.216),groove);
      dirt *= .57 + .63*grainTile.a + .23*grainTile.b;
      float verge = smoothstep(2.69,2.83,q)*(1.-pit);
      float curb = (1.-pit)*paint(q-.56,.57,aax);
      vec3 shoulder = mix(dirt,apron,1.-smoothstep(2.69,2.77,q));
      shoulder = mix(shoulder,white,paint(q-2.67,.077,aax));
      ${
        track.key === 'austin'
          ? `
        shoulder = mix(apron,mix(stripe1,stripe2,step(.67,fract((q-s*.65)*.26))),step(3.,q));
      `
          : ''
      }
      shoulder = mix(shoulder,border,1.-smoothstep(1.14-aax,1.16+aax,q));
      float rib=sin(s*10.)*nearRoad;
      shoulder *= (.94+.06*rib)*(1.-.24*scrub*groove-.35*chips);
      color = mix(color,shoulder*grit, (1.-pit)*smoothstep(-aax,aax,q));
      color = mix(color,white*grit,paint(q+.12,.102,aax)*(1.-pit*.67));
      if (s > -89. && s < 3. && q < -.18) {
        float gridIndex = floor((-s-1.)/8.);
        float ds = -s-6.-8.*gridIndex;
        float dx = abs(d - (mod(gridIndex,2.)*2.-1.)*2.65);
        float startMarks = max(paint(ds+2.55,.09,aay) * (1.-smoothstep(1.46,1.51,dx)),
          paint(dx-1.42,.073,aax)*paint(ds,2.56,aay));
        color = mix(color,white*grit,startMarks*step(0.,gridIndex)*step(gridIndex,10.));
        color = mix(color,vec3(.98,.77,.13),paint(ds+1.6,.057,aay)*paint(dx,.73,aax));
        float check = mix(step(1.,mod(floor(d*2.)+floor(s*2.),2.)),.5,smoothstep(.22,.96,footprint));
        color = mix(color,mix(vec3(.021),white,check),paint(s,1.,aay));
        color = mix(color,white,paint(abs(s)-1.04,.07,aay));
      }
      if (pit > .01) {
        float dx = l-roadSide-7.;
        float ds = s+36.;
        float box = abs(mod(ds+10.,20.)-10.);
        float divider = mix(.5,smoothstep(-.19,.18,sin(s*1.76)),bands)*paint(dx+5.,.105,aax);
        color = mix(color,white,divider*gate);
        color = mix(color,white,paint(dx+1.5,.096,aax)*paint(ds-21.,138.,aay));
        color = mix(color,white,paint(dx-3.5,.126,aax)*paint(ds-21.,138.,aay));
        color = mix(color,green,paint(dx-3.92,.29,aax)*paint(ds-21.,138.,aay));
        float pitch = paint(dx,1.37,aax)*paint(box-3.07,.098,aay);
        pitch = max(pitch,paint(abs(dx)-1.37,.094,aax)*paint(box,3.07,aay));
        color = mix(color,abs(ds)<8. ? green : vec3(.92,.56,.11),pitch*paint(ds,106.,aay));
        color = mix(color,green,paint(ds,.098,aay)*paint(dx,1.36,aax));
      }
      float faded = mix(.93,1.06,tireTile.a);
      diffuseColor.rgb *= color*vLane.z*faded;
      /* GP_PUDDLES */
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      float wear = clamp(tyre*.62 + .22*tread,0.,1.);
      roughnessFactor = clamp(roughnessFactor + (grainTile.a-.57)*.21 - wear*.32 - curb*.15,.12,.98);
      roughnessFactor = mix(roughnessFactor,.85,verge);
      roughnessFactor = mix(roughnessFactor,.08,pond*wet);
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      #include <normal_fragment_maps>
      vec3 dpdx = dFdx(-vViewPosition);
      vec3 dpdy = dFdy(-vViewPosition);
      vec2 ddx = dFdx(roadUv), ddy = dFdy(roadUv);
      vec3 tangent = normalize(dpdx*ddy.y-dpdy*ddx.y);
      vec3 axis = normalize(cross(normal,tangent));
      vec2 ramp = (tireTile.rg-.5)*vec2(.55,.29)+(grainTile.rg-.5)*.045;
      ramp.y += curb*.073*rib;
      ramp = mix(ramp,(grainTile.rg-.5)*.64,verge)*(1.-.91*wet*pond);
      normal = normalize(normal + tangent*ramp.x + axis*ramp.y);
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      #if NUM_DIR_LIGHTS > 0
        float against = max(0.,dot(normalize(-vViewPosition),directionalLights[0].direction));
        outgoingLight += directionalLights[0].color*vec3(.093,.082,.016)*
          verge*(1.-groove)*smoothstep(.42,.85,grainTile.b)*pow(against,3.);
      #endif
      ${
        venue.night
          ? `
        float lampPool=pow(.5+.5*cos(s*.153247),2.);
        float shoulders=smoothstep(.35,6.7,abs(d));
        outgoingLight*=.79+lampPool*(.48+.92*shoulders);
        float spill=lampPool*(.62+wear)*(.62+.57*grainTile.a);
        outgoingLight+=vec3(.052,.073,.105)*spill;
        outgoingLight+=stripe1*.085*shoulders*shoulders*(.38+.62*lampPool);
      `
          : track.key === 'monaco'
            ? `
        float insideTunnel=smoothstep(1529.,1538.,s)*(1.-smoothstep(1871.,1883.,s));
        outgoingLight=mix(outgoingLight,outgoingLight*vec3(.27,.205,.135)+
           diffuseColor.rgb*vec3(.54,.42,.29)*(.8+.24*cos(s*1.0472)),insideTunnel);
      `
            : ''
      }
      #include <opaque_fragment>
    `,
        );
  };
  return mat;
}
