// Низкий туман вдоль бульвара и в тоннеле. Координата улицы не совпадает
// с осью Z, поэтому плотность зависит от положения в самом порту.
export const eveningFog = `
  uniform float fr,gy,hasS;
  uniform vec4 lp[8], ld[8];
  uniform vec3 sunD, sunC;
  uniform mat4 SM;
  uniform highp sampler2DShadow sh;
  float visibleSun(vec3 p) {
    vec3 uvw=(SM*vec4(p,1.)).xyz;
    if(hasS<.5||min(uvw.x,uvw.y)<.002||max(uvw.x,uvw.y)>.998||uvw.z>1.) return 1.;
    return texture(sh,uvw-vec3(0.,0.,.00032));
  }
  float lamp(vec3 q,int i,float dark){
    vec3 r=q-lp[i].xyz;
    float d2=dot(r,r);
    float along=dot(r,ld[i].xyz);
    if(along<0. || along>35. || along*along<.855*d2) return 0.;
    float angle=along*inversesqrt(max(.002,d2));
    float cone=.36*smoothstep(.934,.988,angle)+smoothstep(.976,.999,angle);
    float loss=1./(1.5+along*.53+d2*.036);
    return lp[i].w*cone*loss*smoothstep(.18,1.94,along)*(1.-smoothstep(24.,35.,along))*(1.+dark*1.6);
  }
  void main(){
    vec3 dir=wpos(uv_)-eye;
    float len=length(dir);
    dir/=len; len=min(94.,len);
    float j=fract(ign(gl_FragCoord.xy)+.618*fr);
    float sunward=pow(max(0.,dot(dir,sunD)),9.);
    float trans=1.,last=0.;
    vec3 scattered=vec3(0.);
    // Исключаем пары фар, до которых луч заведомо не дотянется.
    int activePairs=0;
    for(int k=0;k<8;k+=2) {
      if(lp[k].w<=0.) continue;
      vec3 centre=lp[k].xyz+ld[k].xyz*15.-eye;
      vec3 nearest=centre-dir*clamp(dot(centre,dir),0.,len);
      if(dot(nearest,nearest)<23.*23.) activePairs|=(1<<k);
    }
    for(int i=0;i<FOG_STEPS;i++){
      float f=(float(i)+j)/float(FOG_STEPS);
      float z=len*f*(.4+.6*f), dz=z-last;
      last=z;
      vec3 q=eye+dir*z;
      float height=max(q.y-gy,0.);
      if(height>20.) break;
      #ifdef CIRCUIT
      float tunnel=0.;
      float dark=.32*vn(q.xz*.0143);
      #else
      float boulevard=smoothstep(29.,64.,q.x)*(1.-smoothstep(215.,246.,q.x))
        *(1.-smoothstep(26.,49.,abs(q.z+214.)));
      float tunnel=smoothstep(363.,399.,q.x)*smoothstep(-271.,-223.,q.z)*(1.-smoothstep(-143.,-112.,q.z));
      float dark=max(.72*boulevard,tunnel);
      #endif
      float low=exp(-height*.285);
      float patches=vn(q.xz*.19+q.y*.23);
      float density=(.006+dark*.011)*low*(.42+1.18*patches);
      vec3 light=mix(vec3(.33,.37,.54),vec3(.08,.106,.157),dark);
      light+=sunC*(.019+.20*sunward)*visibleSun(q)*(1.-.94*tunnel);
      float head=0.;
      if(height<6. && activePairs!=0) {
        for(int k=0;k<8;k+=2) {
          if((activePairs&(1<<k))!=0) head+=lamp(q,k,dark)+lamp(q,k+1,dark);
        }
      }
      // Плавное ограничение, если в повороте сходятся лучи нескольких машин.
      light+=vec3(1.,.82,.54)*head/(1.05+.47*head);
      scattered+=trans*light*(density*dz);
      trans*=max(.01,1.-density*dz*.86);
    }
    gl_FragColor=vec4(scattered,trans);
  }`;

// Цвет основного кадра и ореолов остаётся линейным до конца цепочки.
export const eveningGrade = `
  uniform sampler2D t,b0,b1,b2,b3,b4;
  uniform float seed,ex;
  #ifdef CIRCUIT
  uniform vec2 px;
  #endif
  vec3 curve(vec3 x){
    x=max(vec3(0.),x)*.74;
    return (x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
  }
  vec3 displayRGB(vec3 x){
    x=clamp(x,0.,1.);
    return mix(12.92*x,1.055*pow(x,vec3(1./2.4))-.055,step(.0031308,x));
  }
  void main(){
    vec2 p=uv_-.5;
    float r=dot(p,p);
    vec2 shift=.004*p*r;
    #ifdef CIRCUIT
    // The existing colour-fringe taps cover subpixel edges in the distance.
    // Log distance in alpha keeps the nearby player car sharp.
    vec4 center=texture2D(t,uv_);
    float farMix=smoothstep(1.70,4.25,abs(center.a));
    vec2 delta=mix(shift,px*(center.a<0. ? .41 : .32),farMix);
    vec3 plus=texture2D(t,uv_+delta).rgb;
    vec3 minus=texture2D(t,uv_-delta).rgb;
    vec3 balanced=min(.5*(plus+minus),1.8*center.rgb+.9);
    vec3 rgb=mix(vec3(plus.r,center.g,minus.b), .69*balanced+.31*center.rgb, farMix);
    #else
    vec3 rgb=vec3(texture2D(t,uv_+shift).r,texture2D(t,uv_).g,texture2D(t,uv_-shift).b);
    #endif
    vec3 c=curve(ex*rgb);
    vec3 glare=texture2D(b0,uv_).rgb*.33+texture2D(b1,uv_).rgb*.27+texture2D(b2,uv_).rgb*.20
       +texture2D(b3,uv_).rgb*.13+texture2D(b4,uv_).rgb*.07;
    c+=.26*glare/(1.+glare*.72)*(1.-c*.82);
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,1.058);
    c*=mix(vec3(.90,.976,1.086),vec3(1.041,1.003,.94),smoothstep(.02,.71,l));
    c=mix(c,c*c*(3.-2.*c),.2);
    c*=1.-.24*smoothstep(.10,.51,r);
    #ifdef CIRCUIT
    // Static dithering of one display level avoids flicker in dark skies.
    gl_FragColor=vec4(displayRGB(c)+(ign(gl_FragCoord.xy)-.5)/255.,1.);
    #else
    float grain=ign(gl_FragCoord.xy+fract(seed*.732)*155.)-.5;
    c+=grain*.038*sqrt(max(.001,l))*(1.-l*.78);
    gl_FragColor=vec4(displayRGB(c),1.);
    #endif
  }`;
