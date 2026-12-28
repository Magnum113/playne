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
      light+=sunC*(.018+.137*sunward)*visibleSun(q)*(1.-.94*tunnel);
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
  vec3 curve(vec3 x){
    x=max(vec3(0.),x)*.77;
    // Leave headroom for sun glints and white bodywork. Let bright
    // pigments approach white together instead of clipping red first.
    float hi=max(x.r,max(x.g,x.b));
    vec3 film=(x*(2.24*x+.042))/(x*(2.32*x+.742)+.129);
    float peak=(2.24*hi+.042)/(hi*(2.32*hi+.742)+.129);
    return mix(film,x*peak,.19*smoothstep(.22,1.,hi)/(1.+hi*.19));
  }
  vec3 grade(vec3 rgb, float r){
    vec3 c=curve(ex*rgb);
    vec3 glare=texture2D(b0,uv_).rgb*.33+texture2D(b1,uv_).rgb*.27+texture2D(b2,uv_).rgb*.20
       +texture2D(b3,uv_).rgb*.13+texture2D(b4,uv_).rgb*.07;
    c+=.19*glare/(1.+glare*.87)*(1.-c*.81);
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,1.024);
    c*=mix(vec3(.926,.985,1.048),vec3(1.037,1.012,.972),smoothstep(.04,.77,l));
    c=mix(c,c*c*(3.-2.*c),.15);
    c*=1.-.24*smoothstep(.10,.51,r);
    return c;
  }`;
