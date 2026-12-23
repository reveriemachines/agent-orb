/**
 * orb.js: an animated presence for a voice agent. No dependencies, WebGL2.
 *
 *   import { createOrb } from './orb.js';
 *   const orb = createOrb(document.querySelector('#orb'), { form: 'silk', palette: 'tide' });
 *
 *   orb.setState('listening');        // muted | idle | listening | thinking | speaking
 *   orb.attach('mic', micStream);     // MediaStream, AudioNode or <audio> element
 *   orb.attach('voice', ttsAudioEl);  // drives the speaking state
 *   orb.setLevel(0.4);                // or push a 0..1 level yourself, e.g. from a socket
 *   orb.pulse();                      // one ripple, e.g. on wake word
 *   orb.set({ palette: 'ember' });    // change any option live
 *
 *   form: 'mixed' uses a different form for each state and turns one into the next. To choose them:
 *   form: { idle: 'bloom', listening: 'stream', thinking: 'vortex', speaking: 'ribbon' }
 *
 *   Colors can differ by state too, with any form:
 *   palette: { idle: 'tide', listening: 'lagoon', thinking: 'orchid', speaking: 'ember' }
 *
 *   Forms: flock, drift, duet, orbit (small dots that carry the last second of sound), ribbon, bloom, vortex, stream (3D light with a glow pass) and silk, halo, dust.
 *   orb.destroy();
 *
 * The container needs a size. The canvas fills it, and the background is transparent.
 */

export const STATES = ['muted', 'idle', 'listening', 'thinking', 'speaking'];

/** deep body color, then three light colors. Pass your own array of 4 hex strings as `palette`. */
export const PALETTES = {
  tide:  ['#06303d', '#17dccb', '#ff6a55', '#ffe3ad'],
  ember: ['#2a0a08', '#ff5a36', '#ffb03b', '#ff9ec4'],
  moss:  ['#07210f', '#5fe08a', '#d8f26a', '#4cc9f0'],
  pearl: ['#1b1d22', '#f4f1ea', '#a9c7ff', '#ffc9b8'],
  dusk:    ['#0c1747', '#4f86ff', '#ff8a4f', '#ffd3e4'],
  lagoon:  ['#03263b', '#0aa8ff', '#2ff5a8', '#eaffc2'],
  orchid:  ['#2a0a30', '#ff5aa5', '#6f8dff', '#ffd9ee'],
  citrus:  ['#2e1a02', '#ffc814', '#ff5c39', '#f2ff9c'],
  glacier: ['#06203f', '#3fa9ff', '#9fe8ff', '#ffffff'],
  velvet:  ['#2b0416', '#ff2e63', '#ff9d3c', '#cdb2ff'],
};

/** flow/spin are speeds, fps is the cap for that state. Muted stops drawing once it has settled. */
const MOTION = {
  muted:     { flow: 0.0,  spin: 0.0,  fps: 30 },
  idle:      { flow: 0.32, spin: 0.1,  fps: 30 },
  listening: { flow: 0.75, spin: 0.18, fps: 60 },
  thinking:  { flow: 0.95, spin: 1.5,  fps: 60 },
  speaking:  { flow: 0.85, spin: 0.28, fps: 60 },
};

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime, uFlow, uSpin, uLevel, uPulse, uPaper;
uniform vec3 uBands;   // low, mid, high
uniform vec4 uW;       // how much we are listening, thinking, speaking, muted
uniform vec3 uC[4];
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
// Colors are mixed in linear light and travel first -> pale -> second, so opposites never turn grey.
vec3 lin(int i){ return uC[i]*uC[i]; }
vec3 ramp(float t){ t=clamp(t,0.,1.);
  return t<.5 ? mix(lin(1),lin(3),smoothstep(.12,1.,t*2.)) : mix(lin(3),lin(2),smoothstep(0.,.88,t*2.-1.)); }
`;

const QUAD = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

/* ---------- silk: folded sheets of light inside a glass ball ---------- */
const SILK = HEAD + `
out vec4 o;
void main(){
  vec2 p=(2.*gl_FragCoord.xy-uRes)/min(uRes.x,uRes.y);
  float listen=uW.x, think=uW.y, speak=uW.z, mute=uW.w, live=1.-mute;
  float r=length(p);
  vec2 c=p/max(r,1e-4);

  float R=.60*(1.+.016*sin(uTime*1.25)*live+.05*listen-.04*think-.05*mute+uLevel*(.07*listen+.11*speak));
  float e=sin(c.x*3.+uFlow*1.9)+sin(c.y*4.-uFlow*1.6)+.6*sin((c.x+c.y)*5.+uFlow*2.6);
  R*=1.+e*live*(.004+.022*uLevel);

  vec2 q=p/R;
  float rr=dot(q,q), px=2./(min(uRes.x,uRes.y)*R);
  float inside=1.-smoothstep(1.-px*1.5,1.+px*1.5,sqrt(rr));
  vec3 col=vec3(0); float al=0.;

  if(inside>0.){
    float z=sqrt(max(0.,1.-rr));
    vec3 n=vec3(q,z);
    const int N=20;
    float dt=2.*z/float(N);
    vec3 acc=vec3(0);
    mat2 A=rot(uSpin), B=rot(.55+.25*sin(uFlow*.35));
    const float E1=.085, E2=.10;
    float p1=0., p2=0., t1=0., t2=0.;
    for(int i=0;i<=N;i++){
      vec3 s=vec3(q*.96, z-float(i)*dt);
      float rad=length(s);
      s.yz*=B; s.xz*=A;
      s.xz*=rot(think*(3.4*(1.-rad)+1.6*s.y));
      vec3 w=s*(1.55+.3*listen);
      float f=1.;
      for(int k=0;k<4;k++){
        w+=.66*sin(w.yzx*1.6*f+uFlow*vec3(1.,.83,1.19)+vec3(0.,2.1,4.2))/f;
        f*=1.65;
      }
      float d1=w.y+.4*sin(w.x*1.2), d2=w.z-.5+.3*sin(w.y*1.6);
      float a1=atan(d1/E1), a2=atan(d2/E2);
      if(i>0){
        // the light a thin sheet gives off between two samples, exactly, so there is no banding
        float s1=d1-p1, s2=d2-p2;
        float g1=abs(s1)>1e-3?(a1-t1)/s1:1./(E1*(1.+d1*d1/(E1*E1)));
        float g2=abs(s2)>1e-3?(a2-t2)/s2:1./(E2*(1.+d2*d2/(E2*E2)));
        float hue=.5+.5*sin(w.x*1.5+uFlow*.4)+.22*speak-.30*listen;
        float env=smoothstep(1.03,.35,rad);
        float wave=max(.15,1.+speak*uLevel*1.4*sin(rad*10.-uFlow*7.));
        acc+=(ramp(hue)*g1*.42+ramp(1.-hue)*g2*.26)*env*wave*dt;
        acc+=lin(3)*exp(-rad*rad*(12.-5.*uLevel))*dt*(.3*listen+.5*think+1.25*uLevel*(.6*listen+speak));
      }
      p1=d1; p2=d2; t1=a1; t2=a2;
    }
    acc*=.80+.25*listen+.25*think+.55*uLevel;
    float peak=max(max(acc.r,acc.g),acc.b);
    acc*=1.25*peak/(peak+.30);   // sinks the haze, keeps the folds bright
    vec3 deep=lin(0);
    vec3 body=deep*(.5+1.5*(.5+.5*q.y)*z)+mix(lin(2),lin(1),.5+.5*q.y)*(.008+.07*(1.-z)*(1.-z));
    body*=1.+2.4*uPaper;
    float grey=dot(acc,vec3(.3,.55,.15));
    acc=mix(acc,vec3(grey)*.10,mute);
    body=mix(body,vec3(dot(body,vec3(.33)))*.8+.006,mute*.8);

    float F=pow(1.-z,3.);
    vec3 rim=ramp(.5-.62*q.y);
    rim=mix(rim,vec3(.16),mute*.85);
    col=body+acc+rim*F*(.55+.5*listen+.8*uLevel);
    vec3 L=normalize(vec3(-.42,.66,.62));
    float sp=max(dot(n,L),0.);
    col+=vec3(1.)*(pow(sp,110.)*.55+pow(sp,16.)*.035);
    col+=lin(2)*pow(max(dot(n,normalize(vec3(.4,-.8,.28))),0.),6.)*.38*live;
    col=sqrt(1.-exp(-col*1.25));
    al=inside; col*=inside;
  }

  float fade=smoothstep(1.,.72,r);
  vec3 gc=sqrt(ramp(.5-.75*c.y*min(1.,r*2.)-.35*listen+.3*speak));
  float glow=exp(-max(r-R,0.)*7.5)*(.20+.16*listen+.12*think+.75*uLevel)*fade*live*(1.-inside);
  float ring=exp(-pow((r-R-uPulse*.38)/.016,2.))*pow(1.-uPulse,2.)*step(.001,uPulse)*fade*(1.-inside);
  col+=gc*(glow+ring*.9);
  al+=(glow+ring)*mix(.45,.9,uPaper);
  o=vec4(col,clamp(al,0.,1.));
}`;

/* ---------- halo: filaments of light around an empty centre ---------- */
const HALO = HEAD + `
out vec4 o;
void main(){
  vec2 p=(2.*gl_FragCoord.xy-uRes)/min(uRes.x,uRes.y);
  float listen=uW.x, think=uW.y, speak=uW.z, mute=uW.w, live=1.-mute;
  float r=length(p), a=atan(p.y,p.x);
  float R=.56*(1.+.02*sin(uTime*1.25)*live+.07*listen-.07*think+.05*uLevel);
  vec3 col=vec3(0);
  float base=live*(.050+.012*listen+.030*think);
  for(int i=0;i<9;i++){
    float k=float(i), s=k-4.;
    float dir=mod(k,2.)*2.-1.;
    float A1=a*2.+dir*uFlow*1.1+k*.75, A2=a*3.-dir*uFlow*1.5+k*1.7, A3=a*7.+uFlow*2.4*dir+k*.9;
    float m1=base+.13*uBands.x*(listen+speak), m2=base*.7+.075*uBands.y*(listen+speak), m3=.035*uBands.z*(listen+speak);
    float q=.45+.14*abs(s);
    float off=q*(sin(A1)*m1+sin(A2)*m2+sin(A3)*m3);
    float dr=q*(2.*cos(A1)*m1+3.*cos(A2)*m2+7.*cos(A3)*m3);
    float d=abs(r-(R+off))/sqrt(1.+dr*dr/max(r*r,.05));
    float comet=pow(.5+.5*cos(a+uSpin*1.7*dir+k*.7),5.)*3.2;
    float b=mix(1.,comet,think*.88);
    float thin=.0011+.0009*uLevel;
    float g=(thin/(d+.0016)+.10*thin/(d*d*9.+.008))*b;
    g*=smoothstep(.42,.0,d)*smoothstep(.04,.30,r);
    col+=ramp(.5+.62*sin(a+uFlow*.6+k*.42)+.2*speak-.2*listen)*g;
  }
  float inner=exp(-pow((r-R)/.16,2.))*.018+exp(-r*r*8.)*(.02*listen+.22*uLevel);
  vec2 sw=rot(uFlow*.5)*p;
  col+=ramp(.5+sw.y*1.4)*inner*live;
  float ring=exp(-pow((r-R-uPulse*.38)/.014,2.))*pow(1.-uPulse,2.)*step(.001,uPulse);
  col+=lin(1)*ring*.9;
  col*=mix(1.,.10,mute); col=mix(col,vec3(dot(col,vec3(.33))),mute*.85);
  col*=smoothstep(1.,.78,r);
  col=sqrt(1.-exp(-col*1.7));
  float m=max(max(col.r,col.g),col.b);
  vec3 ink=col/max(m,1e-3);
  ink=mix(ink,ink*ink*.82,uPaper);
  float al=clamp(m*mix(.85,1.15,uPaper),0.,1.);
  o=vec4(mix(col,ink*al,uPaper),al);
}`;

/* ---------- dust: thousands of motes that change formation ---------- */
const DUST_COUNT = 12000;
const DUST_V = HEAD + `
uniform float uCount;
out vec4 vC;
float h(float n){ return fract(sin(n*12.9898)*43758.5453); }
void main(){
  float i=float(gl_VertexID), listen=uW.x, think=uW.y, speak=uW.z, mute=uW.w, live=1.-mute;
  float y=1.-2.*(i+.5)/uCount, ph=i*2.39996323, rnd=h(i), rn2=floor(h(i+71.3)*100.)/100.;
  float cr=sqrt(1.-y*y);
  vec3 dir=vec3(cos(ph)*cr,y,sin(ph)*cr);

  vec3 w=dir*2.1;
  w+=.6*sin(w.yzx*1.6+uFlow*vec3(1.,.8,1.2)); w+=.35*sin(w.zxy*2.7-uFlow*vec3(.9,1.3,.7));
  float n=sin(w.x+w.y*1.3)*sin(w.z*1.1);
  float shell=mix(1.,.55+.45*rn2,.35*rnd);
  vec3 ball=dir*shell*(.60+.07*n*live+.015*sin(uTime*1.25)*live);

  float ripple=sin(length(dir.xz)*11.-uFlow*8.);
  vec3 bowl=vec3(dir.x*.82,-.10+.20*cr*cr*cr*sign(y)*.35+ripple*(.012+.16*uLevel)*(1.-.5*cr),dir.z*.82)*mix(1.,.94,rnd);
  bowl.yz*=rot(-.62);

  float ta=ph+uSpin*(.7+.9*rn2), tb=y*9.4248+uSpin*1.9+ta*2.;
  float tr=.15*sqrt(rnd)+.05;
  vec3 knot=vec3(cos(ta)*(.50+tr*cos(tb)),tr*sin(tb)*1.5,sin(ta)*(.50+tr*cos(tb)));
  knot.yz*=rot(-.95);

  float lobes=sin(dir.y*6.-uFlow*6.+n*1.2)*.5+.5;
  vec3 burst=dir*shell*(.53+.05*n+uLevel*(.04+.26*lobes*(.35+.9*rnd)));

  // Turn each formation, not the blend: scaling a long-running angle would whip round between states.
  mat2 Y=rot(uSpin*.9); ball.xz*=Y; bowl.xz*=Y; burst.xz*=Y;
  vec3 pos=ball*(1.-listen)*(1.-think)*(1.-speak)+bowl*listen+knot*think+burst*speak;
  pos/=max(.4,(1.-listen)*(1.-think)*(1.-speak)+listen+think+speak);
  pos*=mix(1.,.86,mute);
  float persp=1.9/(1.9-pos.z);
  vec2 xy=pos.xy*persp;
  xy*=min(uRes.x,uRes.y)/uRes;
  gl_Position=vec4(xy,0.,1.);

  float depth=clamp(.5+pos.z*.8,0.,1.);
  float big=step(.985,rnd);
  float unit=min(uRes.x,uRes.y)/640.;
  gl_PointSize=max(1.3,(2.4+3.2*depth+big*7.+2.*uLevel*rn2)*unit*persp);
  vec3 cc=sqrt(ramp(.5+.75*n-pos.y*.7+.25*speak-.3*listen+(rn2-.5)*.35));
  float tw=.75+.25*sin(uTime*2.2+rnd*40.)*live;
  float al=mix(.10+.62*depth*depth,.22+.9*depth*depth,uPaper)*tw*(1.+.6*uLevel+1.1*think*(1.-uPaper));
  cc=mix(cc,vec3(dot(cc,vec3(.33))),mute*.9); al*=mix(1.,.35,mute);
  cc=mix(cc,cc*cc*.7,uPaper); al*=mix(1.,1.15,uPaper);
  vC=vec4(cc,min(al,1.));
}`;
const DUST_F = `#version 300 es
precision highp float;
uniform float uPaper; in vec4 vC; out vec4 o;
void main(){
  float d=length(gl_PointCoord*2.-1.);
  float a=vC.a*(1.-smoothstep(.25,1.,d));
  o=vec4(vC.rgb*a,a*mix(.04,1.,uPaper));
}`;

/* ====================================================================================
   The four forms below are built in 3D and drawn as light into a high-range buffer, then
   given a real glow. They share one rule: sound never bulges the shape. It travels through
   it as light, inward while listening and outward while speaking.
   ==================================================================================== */
const SPACE = HEAD + `
uniform float uIn, uOut, uCast;   // arriving 0 to 1, leaving 0 to 1, and whether forms are being mixed
const float TAU=6.2831853, CAM=2.7;
float shown(){ return smoothstep(0.,.75,uIn)*(1.-smoothstep(.40,.97,uOut)); }
float h(float n){ return fract(sin(n*12.9898)*43758.5453); }
float h2(float n){ return floor(h(n)*100.)/100.; }   // for speeds, so the clock can wrap unseen
float rest(){ return (1.-uW.x)*(1.-uW.y)*(1.-uW.z); }
float pose(float i,float l,float t,float s){ float r=rest(); return (i*r+l*uW.x+t*uW.y+s*uW.z)/max(.3,r+uW.x+uW.y+uW.z); }
vec3 pose(vec3 i,vec3 l,vec3 t,vec3 s){ float r=rest(); return (i*r+l*uW.x+t*uW.y+s*uW.z)/max(.3,r+uW.x+uW.y+uW.z); }
float zoom(vec3 p){ return CAM/(CAM-p.z); }
vec4 place(vec3 p){ return vec4(p.xy*zoom(p)*min(uRes.x,uRes.y)/uRes,0.,1.); }
/** light running along x: inward while listening, outward while speaking */
float run(float x,float k){
  float a=.5+.5*sin(x*k+uFlow*6.), b=.5+.5*sin(x*k-uFlow*6.);
  return uLevel*(a*a*a*uW.x+b*b*b*uW.z);
}
/** a direction square to the path, that never flips as the path turns */
void frame(vec3 c,vec3 T,out vec3 R,out vec3 B){ R=normalize(c-T*dot(c,T)+vec3(1e-4)); B=cross(T,R); }
vec3 eight(float a){ return vec3(sin(a)*.74,sin(2.*a)*.31,cos(a)*.22); }
vec3 sway(vec3 p){ p.xz*=rot(.62*sin(uSpin*.5)); p.yz*=rot(.45*cos(uSpin*.5)); return p; }
vec3 roll(vec3 p,float tilt){ p.xz*=rot(uFlow*.15); p.yz*=rot(-tilt-.12*sin(uFlow*.5)); p.xy*=rot(.22*sin(uFlow*.3)); return p; }
vec3 trefoil(float a){ return vec3(sin(a)+2.*sin(2.*a),1.05*sin(3.*a),cos(a)-2.*cos(2.*a)); }
`;
/** Turns gl_VertexID into sheets of cloth, NU x NV cells each. */
const CLOTH = (nu, nv) => `
out vec3 vN,vP; out vec4 vL;
void cell(out float layer,out vec2 uv){
  int q=gl_VertexID/6, k=gl_VertexID%6;
  layer=float(q/${nu * nv}); q=q%${nu * nv};
  vec2 c=k==0?vec2(0,0):(k==1||k==3)?vec2(1,0):k==4?vec2(1,1):vec2(0,1);
  uv=(vec2(float(q%${nu}),float(q/${nu}))+c)/vec2(${nu}.,${nv}.);
}`;
const CLOTH_F = HEAD + `
in vec3 vN,vP; in vec4 vL; out vec4 o;   // vL: hue, brightness, edge, weave
void main(){
  vec3 V=normalize(vec3(0.,0.,2.7)-vP), n=normalize(vN);
  float f=abs(dot(n,V));
  float cloth=.085/(f+.085);               // thin cloth is brightest where it turns edge-on
  float sheen=pow(max(abs(dot(n,normalize(V+vec3(-.45,.75,.5)))),0.),28.);
  float weave=.88+.12*sin(vL.w);
  float near=clamp(.62+.55*vP.z,.22,1.3);
  float e=smoothstep(0.,.22,vL.z), hem=exp(-pow((vL.z-.10)/.05,2.));
  vec3 c=ramp(vL.x)*(.05+.85*cloth)*weave*e+ramp(vL.x+.25)*hem*.22+lin(3)*sheen*.20*e;
  c*=vL.y*near;
  c=mix(c,vec3(dot(c,vec3(.33)))*.45,uW.w);
  o=vec4(c,1.);
}`;

/* ---------- ribbon: silk wound round a turning loop, folds into a knot to think ---------- */
const RIBBON_V = SPACE + CLOTH(220, 14) + `
vec3 path(float a){
  vec3 i=vec3(cos(a),.17*sin(a*2.+uFlow*.7),sin(a))*.60;
  vec3 l=vec3(cos(a),.06*sin(a*2.-uFlow*.9),sin(a))*.64;
  vec3 t=trefoil(a)*.232;
  vec3 s=vec3(cos(a),.10*sin(a*2.-uFlow*.9),sin(a))*.62;
  return pose(i,l,t,s)*mix(1.,.9,uW.w)*(1.-.62*uOut*uOut);
}
vec3 surf(float u,float v,float k){
  float a=u*TAU;
  vec3 c=path(a), T=normalize(path(a+.012)-c), R, B; frame(c,T,R,B);
  float th=a+k*TAU/3.+uFlow*.5+.30*sin(a*2.-uFlow*.6);
  float w=pose(.185,.205,.165,.195)*(1.-.16*k)*(1.+.12*uLevel)*mix(1.,.55,uW.w)*mix(.12,1.,smoothstep(.15,1.,uIn))*(1.-.5*uOut);
  vec3 D=R*cos(th)+B*sin(th), N=cross(T,D);
  return c+D*v*w+N*w*(.20*sin(v*2.6+a*2.+uFlow*1.1+k)+.09*sin(v*6.-a*5.+uFlow*1.4));
}
vec3 turn(vec3 p){
  if(uCast>.5) return roll(p,1.05);           // the same turn as the vortex, so one can become the other
  p.xz*=rot(uSpin); p.yz*=rot(-pose(.88,1.22,1.08,1.02)-.10*sin(uFlow*.4)); return p; }
void main(){
  float k; vec2 uv; cell(k,uv);
  float v=uv.y*2.-1., a=uv.x*TAU, d=.004;
  vec3 p=turn(surf(uv.x,v,k));
  vN=cross(turn(surf(uv.x+d,v,k))-p,turn(surf(uv.x,v+d*4.,k))-p)*1e4; vP=p;
  float hue=.5+.55*sin(a+k*1.5+uFlow*.3)+v*.22+.16*uW.z-.20*uW.x;
  float lit=pose(.62,.72,.80,.72)*(1.-.18*k)+1.9*run(a,4.)+.35*uLevel;
  vL=vec4(hue,lit*shown(),1.-abs(v),v*60.);
  gl_Position=place(p);
}`;

/* ---------- bloom: petals of light, open to listen, spiral to think ---------- */
const BLOOM_V = SPACE + CLOTH(12, 26) + `
const float P=7.;
vec3 surf(float s,float t,float ring,float idx){
  float beat=sin(uFlow*1.6-ring*1.5);
  float open=pose(.72+.05*sin(uTime*1.25-ring*.6),1.10,.80+.34*beat,.92)+.20*uLevel;
  open=mix(open,.16,uW.w)*mix(.50,1.22,ring*.5)*mix(.12,1.,smoothstep(0.,1.,uIn))+.55*uOut;
  float len=mix(.46,.86,ring*.5);
  float a0=.08+open*.22, a1=max(.05,open*1.55);
  float r=(cos(a0)-cos(a0+a1*s))/a1*len, y=(sin(a0+a1*s)-sin(a0))/a1*len;
  r+=.09*sin(s*3.1416)*(1.1-.5*open);
  float w=sin(3.1416*pow(s,.66)); w=pow(max(w,0.),.72)*(1.-.25*s);
  float az=idx*TAU/P+ring*.449+uSpin*(1.-.25*ring)+s*(pose(.35,.18,1.55,.35)+1.4*(1.-uIn)+.9*uOut)+t*w*TAU/P*.66;
  y+=.10*t*t*w*len+.022*s*sin(t*3.+s*5.-uFlow*1.5+idx*2.);
  return vec3(cos(az)*r,y,sin(az)*r);
}
vec3 turn(vec3 p){ p.y-=pose(.26,.16,.22,.20); p.yz*=rot(-pose(.72,1.12,1.02,.92)-.06*sin(uFlow*.4)); return p*pose(1.26,1.10,1.20,1.16)*mix(.30,1.,smoothstep(0.,1.,uIn))*(1.+.16*uOut); }
void main(){
  float n; vec2 uv; cell(n,uv);
  float ring=floor(n/P), idx=mod(n,P), t=uv.x*2.-1., s=uv.y, d=.004;
  vec3 p=turn(surf(s,t,ring,idx));
  vN=cross(turn(surf(s,t+d*2.,ring,idx))-p,turn(surf(s+d,t,ring,idx))-p)*1e4; vP=p;
  float hue=1.02-s*.95-ring*.10+.10*sin(idx*1.8+uFlow*.4)+.15*uW.z-.10*uW.x;
  float lit=pose(.60,.62,.76,.62)*(1.-.12*ring)*(.55+.95*s)+1.9*run(s,7.)*(1.-.4*s)+.35*uLevel*(1.-s);
  vL=vec4(hue,lit*shown()*smoothstep(0.,.10,s),(1.-abs(t))*smoothstep(1.,.93,s),t*24.);
  gl_Position=place(p);
}`;

/* ---------- vortex: a river of motes round a ring, knots itself to think ---------- */
const VORTEX_V = SPACE + `
out vec4 vC;
vec3 path(float a){
  return pose(vec3(cos(a),0.,sin(a))*.58,vec3(cos(a),0.,sin(a))*.68,trefoil(a)*.238,vec3(cos(a),0.,sin(a))*(.60+.05*uLevel));
}
void main(){
  float i=float(gl_VertexID), r1=h(i), r2=h2(i+71.3), r3=h(i+13.7), r4=h(i+301.1), r5=h(i+55.5);
  float a=r1*TAU+uSpin*(.45+.55*r2)+uFlow*.12;
  bool strand=r3<.74;
  float b=strand ? TAU*floor(r4*11.)/11.+a*3.+uFlow*.6+(r5-.5)*.16 : r4*TAU+a*2.+uSpin*(.8+r2);
  float tube=pose(.165,.13,.105,.17);
  float rad=strand ? tube*(1.+.05*sin(a*2.+uFlow)) : tube*(.25+1.05*sqrt(r5));
  float loose=step(.90,r3);                         // the loosest motes lift off evenly, like heat
  rad+=loose*(.05+.10*r5*r5+uLevel*(.10+.26*r5*r5))*(1.-uW.w);
  vec3 c=path(a), T=normalize(path(a+.012)-c), R, B; frame(c,T,R,B);
  vec3 p=c+(R*cos(b)+B*sin(b))*rad*mix(1.,.45,uW.w)*(1.-.72*uOut);

  // one mote in seven leaves the ring: drawn to the centre by your voice, sent out by its own
  float ray=step(.86,r4), go=fract(r5+uFlow*(.7+.6*r2)/TAU), sp=r1*TAU+uSpin*.3;
  float rin=mix(.66,.03,go), rout=mix(.60,1.02,go);
  vec3 pin=vec3(cos(sp+go*2.4)*rin,.10*(r3-.5)*(1.-go),sin(sp+go*2.4)*rin);
  vec3 pout=vec3(cos(sp+go*.5)*rout,.20*(r3-.5)*go,sin(sp+go*.5)*rout);
  float away=ray*(uW.x+uW.z), puff=sin(go*3.1416);
  p=mix(p,(pin*uW.x+pout*uW.z)/max(uW.x+uW.z,.01),away);

  p=roll(p,pose(.95,1.25,1.05,1.05));
  if(uIn<1.){
    float arrive=smoothstep(r5*.45,.55+r5*.45,uIn);
    vec3 from=sway(eight(a)*(1.+.25*(r3-.5))+vec3(0.,(r4-.5)*.16,(r5-.5)*.16));
    p=mix(from,p,arrive);
    p.xy*=rot(1.1*(1.-arrive)*arrive*2.);
  }

  float hue=.5+.62*sin(a+uFlow*.35)+(strand?.18*sin(b):.0)+.16*uW.z-.22*uW.x;
  hue=mix(hue,.15*uW.x+.8*uW.z,away);
  float near=clamp(.42+.95*p.z,.07,1.5);
  float glint=step(.988,r5)*(.5+.5*sin(uTime*2.+r1*40.));
  float lit=(strand?.62:.34)*near*(1.+2.6*run(a,3.)+.7*uLevel+5.*glint);
  lit=mix(lit,puff*(.15+1.7*uLevel)*.8,away);
  lit*=shown()*(1.-2.6*uW.y*(1.-uW.y))*smoothstep(1.,.80,length(p.xy)*zoom(p)); // dims as the knot passes through itself
  vec3 col=ramp(hue)*lit;
  col=mix(col,vec3(dot(col,vec3(.33)))*.35,uW.w);
  vC=vec4(col,1.);
  gl_Position=place(p);
  gl_PointSize=max(1.6,(3.0+2.2*near+4.*glint)*zoom(p)*min(uRes.x,uRes.y)/760.);
}`;
const VORTEX_F = `#version 300 es
precision highp float;
in vec4 vC; out vec4 o;
void main(){ vec2 d=gl_PointCoord*2.-1.; float r=dot(d,d); if(r>1.) discard; o=vec4(vC.rgb*exp(-r*2.6)*(1.-r),1.); }`;

/* ---------- stream: a sheaf of threads, a voice wave with depth, loops to think ---------- */
const STREAM_LINES = 144, STREAM_STEPS = 132;
const STREAM_V = SPACE + `
out vec4 vC; out float vE;
vec3 thread(float u,float j,float k){
  float x=u*2.-1., live=1.-uW.w, m=sqrt(x*x+.02);
  float env=pow(max(cos(x*1.5708),0.),1.15);
  // open pose: a twisted sheet of threads, pinched at both ends
  float tw=x*(1.7+.5*k)+uFlow*(.4+.1*k)+k*1.05;
  float spread=pose(.17,.24,.2,.20)*(1.+.5*uLevel);
  float y=.11*sin(x*2.4+uFlow*.8+k*.9);
  float wi=sin(m*10.+uFlow*6.+j*1.2+k*1.3), wo=sin(m*10.-uFlow*6.+j*1.2+k*1.3);
  float voice=(wi*uW.x+wo*uW.z)*(.05*uBands.y+.17*uLevel)*(.55+.45*cos(k*2.+j));
  float reach=mix(.14,1.,smoothstep(0.,1.,uIn))*(1.-.65*uOut*uOut);
  spread*=reach; voice*=reach; x*=reach;
  vec3 line=vec3(x*.94,env*(y+j*spread*cos(tw)+voice)*live,env*(j*spread*sin(tw)*1.6+voice*.8)*live);
  // thinking pose: the ends meet and it chases itself round a figure of eight
  float a=u*TAU;
  vec3 c=eight(a), T=normalize(eight(a+.012)-c), R, B; frame(c,T,R,B);
  float th=a+uFlow*.9+k*TAU/3.;
  vec3 loop=c+(R*cos(th)+B*sin(th))*j*.15;
  loop=sway(loop);
  return mix(line,loop,smoothstep(0.,1.,uW.y));
}
void main(){
  int seg=gl_VertexID/6, v=gl_VertexID%6, ln=seg/${STREAM_STEPS}, st=seg%${STREAM_STEPS};
  float along=(v==1||v==3||v==4)?1.:0., side=(v==2||v==4||v==5)?1.:-1.;
  float u=(float(st)+along)/${STREAM_STEPS}.;
  float k=float(ln%3), id=float(ln/3), j=id/${STREAM_LINES / 3 - 1}.*2.-1.;
  vec3 p=thread(u,j,k);
  vec2 scale=uRes*.5;
  vec4 A=place(p), Z=place(thread(min(u+.004,1.),j,k)), Y=place(thread(max(u-.004,0.),j,k));
  vec2 dir=(Z.xy-Y.xy)*scale; dir=dir/max(length(dir),1e-5);
  float rn=h(float(ln)+3.), near=clamp(.55+1.1*p.z,.12,1.5);
  float px=max(1.5,(.0022+.0016*near)*min(uRes.x,uRes.y)*.5*zoom(p)*1.6);
  gl_Position=vec4(A.xy+vec2(-dir.y,dir.x)*side*px/scale,0.,1.);
  vE=side;
  float x=u*2.-1., m=abs(x);
  float ends=mix(smoothstep(1.,.55,m),1.,uW.y);
  float spark=pow(.5+.5*sin(u*TAU*2.-uFlow*2.+rn*TAU),14.);
  float hue=.5+j*.42+.30*sin(x*2.2*(1.-uW.y)+u*TAU*uW.y+uFlow*.5+k)+.14*uW.z-.18*uW.x;
  float lit=(.045+.085*rn)*near*ends*(1.+3.2*spark+4.*run(m,8.)+.6*uLevel)*(1.-.22*uW.y);
  vec3 c=ramp(hue)*lit*shown();
  c=mix(c,vec3(dot(c,vec3(.33)))*.12,uW.w);
  vC=vec4(c,1.);
}`;
const STREAM_F = `#version 300 es
precision highp float;
in vec4 vC; in float vE; out vec4 o;
void main(){ o=vec4(vC.rgb*exp(-vE*vE*3.2)*(1.-vE*vE*.6),1.); }`;

/* ====================================================================================
   Flocks: tens of thousands of dots small enough to read as birds. While listening and
   speaking they carry the last second of real sound. Each syllable is a pulse that crosses
   the flock, in from the ends when you talk and out from the middle when the agent does.
   ==================================================================================== */
const HEARD = 48, HEARD_STEP = 0.025; // samples kept, and seconds between them
const FLOCK = SPACE + `
uniform float uHeard[${HEARD}], uPart, uDot;
out vec4 vC;
float heard(float age){                       // 0 is now, 1 is about a second ago
  float i=max(clamp(age,0.,1.)*${HEARD - 2}.-uPart,0.), f=fract(i); int k=int(i);
  return mix(uHeard[k],uHeard[min(k+1,${HEARD - 1})],f*f*(3.-2.*f));
}
/** the sound at m, where 0 is the middle and 1 the far end */
float voice(float m){ return heard(m*.92)*(1.-.25*m)*uW.z+heard((1.-m)*.92)*(1.-.25*(1.-m))*uW.x; }
/** evenly scattered, so a sheet of dots has no clumps or gaps of its own */
vec2 even(int i){ uint u=uint(i); return vec2(float(u*3242174889u),float(u*2447445414u))/4294967296.; }
/** some birds turn a moment before others */
vec4 turning(float late){
  vec3 w=smoothstep(vec3(.42*late),vec3(.58+.42*late),uW.xyz);
  float r=(1.-w.x)*(1.-w.y)*(1.-w.z); return vec4(w,r)/max(r+w.x+w.y+w.z,.3);
}
/** slow billows, so the flock folds over itself and thickens where it does */
vec3 billow(vec3 p,float much){
  p+=much*.115*sin(p.yzx*3.1+uFlow*vec3(1.1,.9,1.3)+vec3(0.,2.,4.));
  p+=much*.050*sin(p.zxy*6.7-uFlow*vec3(1.7,1.4,1.9)+vec3(1.,3.,5.));
  return p;
}
vec3 flutter(float a,float b,float c){
  return .009*sin(uTime*vec3(1.1+floor(a*20.)/10.,1.3+floor(b*20.)/10.,.9+floor(c*20.)/10.)+vec3(a,b,c)*40.);
}
void bird(vec3 p,float hue,float lit,float rnd){
  float arrive=smoothstep(rnd*.4,.6+rnd*.4,uIn);
  p=mix(p*1.35+vec3(0.,.10*(rnd-.5),0.),p,arrive)*(1.-.5*uOut*uOut);
  float near=clamp(.60+.80*p.z,.16,1.5), wing=.82+.18*sin(uTime*(5.+floor(rnd*40.)/10.)+rnd*50.);
  vec3 c=ramp(hue)*lit*near*wing*shown()*smoothstep(1.02,.84,length(p.xy)*zoom(p));
  c=mix(c,vec3(dot(c,vec3(.33)))*.10,uW.w);
  vC=vec4(c,1.);
  gl_Position=place(p);
  gl_PointSize=max(1.5,(1.55+.95*near)*uDot*zoom(p)*min(uRes.x,uRes.y)/740.);
}
`;
const BIRD_F = `#version 300 es
precision highp float;
in vec4 vC; out vec4 o;
void main(){ vec2 d=gl_PointCoord*2.-1.; float r=dot(d,d); if(r>1.) discard; o=vec4(vC.rgb*(1.-r*r),1.); }`;

/* ---------- flock: a murmuration, bunches into a waveform, chases its tail to think ---------- */
const FLOCK_V = FLOCK + `
void main(){
  float i=float(gl_VertexID); vec2 e=even(gl_VertexID);
  float r1=h(i), r2=h(i+71.3), r3=h(i+13.7), r4=h(i+301.1);
  float s=e.x*2.-1., b=e.y*TAU, d=pow(r1,.62), body=sqrt(max(1.-s*s,0.));
  vec4 w=turning(.5+.5*s*(r4<.5?1.:.9));
  vec2 disc=vec2(cos(b),sin(b))*d;

  // roaming: a wide sheet of birds that stretches, twists and folds over itself
  float q0=(e.y*2.-1.)*body, st=1.+.22*sin(uFlow*.63);
  vec3 roam=vec3(s*.74*st,q0*.37/st,(r1-.5)*.12*body);
  roam.yz*=rot(s*1.5+uFlow*.5);
  roam.y+=.19*sin(s*2.4-uFlow*1.1); roam.z+=.26*sin(s*3.1-uFlow*.9+q0*2.);
  roam=billow(roam,1.3);
  roam.xz*=rot(.75*sin(uFlow*.31)); roam.xy*=rot(.34*sin(uFlow*.47));
  roam+=vec3(.07*sin(uFlow*.7),.06*sin(uFlow*.9+1.),0.);

  // a waveform: thick where the sound was loud
  float m=clamp(abs(s)+(r2-.5)*.05,0.,1.), v=voice(m), taper=pow(max(1.-s*s,0.),.55);
  float thick=(.060+.050*body+.47*v)*taper;
  float line=.05*sin(s*2.6+uFlow*1.1)*body;
  vec3 wave=vec3(s*.89,line+disc.x*thick*(.55+.45*r3),disc.y*thick*.95);
  wave.yz*=rot(.25*sin(uFlow*.6)); wave=billow(wave,.34);

  // chasing its own tail
  float a=s*2.35+uSpin*1.2, fat=pow(max(1.-abs(s*.9+.25),0.),.55);
  vec3 c=vec3(cos(a)*.54,.20*sin(a*2.+.5),sin(a)*.54);
  float tw=a*1.5+uFlow*.8;
  vec2 q=vec2(disc.x*.25,disc.y*.09)*fat;
  vec3 out3=vec3(cos(a),0.,sin(a));
  vec3 chase=c+out3*(q.x*cos(tw)-q.y*sin(tw))+vec3(0.,1.,0.)*(q.x*sin(tw)+q.y*cos(tw));
  chase=billow(chase,.45); chase.yz*=rot(-.62-.18*sin(uFlow*.4));

  vec3 rest3=vec3(s*.80,disc.x*.035*body,disc.y*.035*body);
  vec3 p=wave*(w.x+w.z)+chase*w.y+roam*w.w;
  p=mix(p,rest3,uW.w)+flutter(r1,r2,r3)*(1.-uW.w);
  float shiver=.5+.5*sin(s*8.-uFlow*3.2+d*1.5);     // the dark band that runs through a flock when it turns
  float hue=.5+.40*sin(s*2.2+uFlow*.5)+disc.x*.28+.24*w.z-.26*w.x;
  float tips=mix(1.,smoothstep(1.,.55,abs(s)),w.y);
  bird(p,hue,(.20+.34*shiver*shiver)*(1.-.45*(w.x+w.z)+1.6*v+.35*w.y)*tips,r4);
}`;

/* ---------- drift: the stream's folded sheets, drawn by dots that travel along them ---------- */
const DRIFT_V = FLOCK + `
void main(){
  float i=float(gl_VertexID); vec2 e=even(gl_VertexID/3);
  float k=float(gl_VertexID%3), r1=h(i), r2=h(i+71.3), r3=h(i+13.7);
  float u=fract(e.x+k*.33+uFlow*.22/TAU), j=e.y*2.-1., x=u*2.-1.;
  vec4 w=turning(abs(x));
  float env=pow(max(cos(x*1.5708),0.),.9), m=min(sqrt(x*x+.004),1.);
  float v=(voice(max(m-.06,0.))+2.*voice(m)+voice(min(m+.06,1.)))*.25;

  float tw=x*(1.9+.5*k)+uFlow*(.42+.1*k)+k*1.05, calm=w.w+w.y;
  float spread=.27*calm+.20*(w.x+w.z)+.16*v;
  float y=.13*sin(x*2.4+uFlow*.8+k*.9);
  float carry=sin(m*8.5+k*2.094+j*.7-uFlow*2.4);
  float lift=carry*v*.30;
  vec3 line=vec3(x*.94,env*(y+j*spread*cos(tw)+lift),env*(j*spread*sin(tw)*1.7+.5*lift*sin(k*2.+j)));
  line=mix(billow(line,.35*env),vec3(x*.80,0.,0.),uW.w);

  float a=u*TAU;
  vec3 c=eight(a), T=normalize(eight(a+.012)-c), R, B; frame(c,T,R,B);
  float th=a+uFlow*.9+k*TAU/3.;
  vec3 loop=billow(sway(c+(R*cos(th)+B*sin(th))*j*.19),.22);

  vec3 p=mix(line,loop,w.y)+flutter(r1,r2,r3)*.8*(1.-uW.w);
  float ends=mix(smoothstep(1.,.72,abs(x)),1.,w.y);
  float hue=.5+j*.42+.30*sin(x*2.2*(1.-w.y)+a*w.y+uFlow*.5+k)+.16*w.z-.20*w.x;
  bird(p,hue,(.26+.18*r1)*ends*(1.+1.7*v+.5*w.y),r3);
}`;

/* ---------- duet: two flocks, yours and the agent's; whoever talks makes the wave ---------- */
const DUET_V = FLOCK + `
void main(){
  float i=float(gl_VertexID); vec2 e=even(gl_VertexID/2);
  float g=float(gl_VertexID%2), sg=g*2.-1., r1=h(i), r2=h(i+71.3), r3=h(i+13.7), r4=h(i+301.1);
  float s=e.x*2.-1., b=e.y*TAU, d=pow(r1,.6), body=sqrt(max(1.-s*s,0.));
  vec4 w=turning(.5+.5*s*sg);
  vec2 disc=vec2(cos(b),sin(b))*d;

  // circling each other
  float t=uFlow*.85-s*1.25+g*3.1416;
  vec3 roam=vec3(.50*cos(t),.19*sin(t*2.+.6*sg)+.05*sg,.46*sin(t));
  float fold=s*2.6+uFlow*.6+g*1.7, fat=pow(max(1.-abs(s*.9-.1),0.),.6);
  vec2 sh=vec2(disc.x*.36,disc.y*.10)*fat;
  roam+=vec3(cos(t),0.,sin(t))*(sh.x*cos(fold)-sh.y*sin(fold))+vec3(0.,1.,0.)*(sh.x*sin(fold)+sh.y*cos(fold));
  roam=billow(roam,1.15); roam.yz*=rot(-.62-.12*sin(uFlow*.4));

  // whoever is talking is the wave, and the other flock draws itself round it to follow
  float mine=g<.5?w.x:w.z, theirs=g<.5?w.z:w.x;
  float m=clamp(abs(s)+(r2-.5)*.04,0.,1.), v=voice(m), taper=pow(max(1.-s*s,0.),.55);
  float thick=(.050+.035*body+.34*v)*taper;
  float swing=.17*v*sin(abs(s)*15.-uFlow*2.2)*taper;
  vec3 talk=vec3(s*.89,swing+disc.x*thick*(.6+.4*r3),disc.y*thick);
  float side=r4<.5?-1.:1., late=voice(clamp(m+.05,0.,1.));
  vec3 hear=vec3(s*.89,side*taper*(.15+.40*late+.03*sin(s*4.+uFlow*1.3*side))+disc.x*(.030+.05*r3*r3),(disc.y*.07+.10*side*sin(s*3.+uFlow))*body);

  // braided
  float a=s*3.1416+uSpin*.55, br=a*3.+uFlow*1.1+g*3.1416;
  vec3 o3=vec3(cos(a),0.,sin(a));
  vec3 braid=o3*(.56+.15*cos(br))+vec3(0.,.17*sin(br),0.);
  float tb=a*3.+uFlow*sg; vec2 q=vec2(disc.x*.125,disc.y*.05);
  braid+=o3*(q.x*cos(tb)-q.y*sin(tb))+vec3(0.,1.,0.)*(q.x*sin(tb)+q.y*cos(tb));
  braid=billow(braid,.25); braid.yz*=rot(-.98-.12*sin(uFlow*.5));

  vec3 rest3=vec3(s*.80,.03*sg+disc.x*.008,disc.y*.01);
  vec3 p=talk*mine+hear*theirs+braid*w.y+roam*w.w;
  p=mix(p,rest3,uW.w)+flutter(r1,r2,r3)*(1.-uW.w);
  float shiver=.5+.5*sin(s*8.-uFlow*3.*sg);
  float hue=g<.5 ? .02+.26*r1+.12*disc.x : .98-.26*r1-.12*disc.x;
  bird(p,hue,(.24+.30*shiver*shiver)*(1.-.35*mine+1.8*v*mine-.30*theirs+.25*w.y),r4);
}`;

/* ---------- orbit: a slow galaxy; the voice crosses it as rings on water ---------- */
const ORBIT_V = FLOCK + `
void main(){
  float i=float(gl_VertexID); vec2 e=even(gl_VertexID);
  float r1=h(i), r2=h(i+71.3), r3=h(i+13.7), r4=h(i+301.1);
  float g=(r1+r2+r3)*.6667-1.;                       // roughly bell shaped, -1 to 1
  vec4 w=turning(r4);

  // two loose arms
  float rad=.07+.80*pow(e.x,.62), arm=floor(e.y*2.)*3.1416;
  float ga=arm-log(rad+.12)*2.5+g*(1.15-.55*rad)+uSpin*.75;
  vec3 disc=vec3(cos(ga)*rad,g*(.13*exp(-rad*5.)+.028)+.045*sin(rad*8.-uFlow*1.6+ga),sin(ga)*rad);
  disc.yz*=rot(-.80-.10*sin(uFlow*.4)); disc.xy*=rot(.20);

  // the arms relax into an even disc, and each syllable crosses it as a ring
  float pr=.03+.85*sqrt(e.x), pa=e.y*TAU+uSpin*.75;
  float v=voice(clamp(pr/.88,0.,1.));
  vec3 pond=vec3(cos(pa)*pr,(.40*v+.012*sin(pr*16.-uFlow*3.))*(1.-.35*pr)-.07+g*.012,sin(pa)*pr);
  pond.yz*=rot(-.50-.05*sin(uFlow*.4)); pond.xy*=rot(.05*sin(uFlow*.5));

  // three rings turning inside each other, each with a bright head and a fading tail
  float k=floor(r4*3.), R=.72-.17*k, wa=e.x*TAU+uSpin*(1.3+.3*k);
  vec3 gy=vec3(cos(wa)*R,(r1-r2)*.040,sin(wa)*R)*(1.+g*.045);
  gy.yz*=rot(uSpin*(.45+.15*k)+k*1.1); gy.xy*=rot(uSpin*(.35-.25*k)+k*.8);

  vec3 p=pond*(w.x+w.z)+gy*w.y+disc*w.w;
  p=mix(p,disc*.92,uW.w)+flutter(r1,r2,r3)*(1.-uW.w);
  float hue=(.18+.62*pr)*w.x+(.88-.62*pr)*w.z+(.10+.40*k+.12*sin(wa))*w.y+(1.05-rad*1.15+.12*g)*w.w;
  float lit=(.26+.30*(1.-rad))*w.w+(.13+1.05*v)*(w.x+w.z)+(.07+.55*e.x*e.x*e.x)*w.y;
  bird(p,hue,lit*(.75+.5*r2)*(1.+5.*uW.w),r4);
}`;

/* ---------- the glow: blurred copies of the light, then film-style tone ---------- */
const GLOW = HEAD + `
uniform sampler2D uTex; uniform float uGlow; out vec4 o;
vec3 spline(vec2 uv,float l){
  vec2 size=max(floor(uRes/exp2(l)),1.), p=uv*size-.5, f=fract(p), i=p-f, f2=f*f, f3=f2*f;
  vec2 w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3;
  vec2 a=w0+w1, b=w2+w3, pa=(i-.5+w1/a)/size, pb=(i+1.5+w3/b)/size;
  return (textureLod(uTex,pa,l).rgb*a.x+textureLod(uTex,vec2(pb.x,pa.y),l).rgb*b.x)*a.y
        +(textureLod(uTex,vec2(pa.x,pb.y),l).rgb*a.x+textureLod(uTex,pb,l).rgb*b.x)*b.y;
}
vec3 soft(vec2 uv,float l){ l=max(l,1.); float a=floor(l); return mix(spline(uv,a),spline(uv,a+1.),l-a); }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes, p=(2.*gl_FragCoord.xy-uRes)/min(uRes.x,uRes.y);
  float top=log2(min(uRes.x,uRes.y));
  vec3 c=texelFetch(uTex,ivec2(gl_FragCoord.xy),0).rgb;
  vec3 g=soft(uv,top-6.6)*.45+soft(uv,top-5.4)*.55+soft(uv,top-4.2)*.75;
  float r=length(p);
  float ring=exp(-pow((r-.55-uPulse*.40)/.018,2.))*pow(1.-uPulse,2.)*step(.001,uPulse);
  c+=(g*uGlow*(1.+.5*uLevel)+lin(1)*ring*.12)*smoothstep(1.,.70,r);
  if(uPaper<.5){
    float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    vec3 t=max(sqrt(1.-exp(-c*1.7))+grain/200.*smoothstep(0.,.02,c.r+c.g+c.b),0.);
    o=vec4(t,max(max(t.r,t.g),t.b)*.35);
  } else {
    float m=max(max(c.r,c.g),c.b);
    vec3 ink=sqrt(c/max(m,1e-4)); ink=ink*ink*.86;
    ink=mix(ink,vec3(.42),uW.w);
    float a=1.-exp(-m*(2.6+9.*uW.w));
    o=vec4(ink*a,a);
  }
}`;

const FORMS = {
  silk: { vs: QUAD, fs: SILK, draw: gl => gl.drawArrays(gl.TRIANGLES, 0, 3) },
  halo: { vs: QUAD, fs: HALO, draw: gl => gl.drawArrays(gl.TRIANGLES, 0, 3) },
  dust: { vs: DUST_V, fs: DUST_F, blend: true, draw: gl => gl.drawArrays(gl.POINTS, 0, DUST_COUNT) },
  ribbon: { vs: RIBBON_V, fs: CLOTH_F, cloth: true, glow: 0.42, spin: { thinking: 0.62 }, draw: gl => gl.drawArrays(gl.TRIANGLES, 0, 220 * 14 * 6 * 3) },
  bloom:  { vs: BLOOM_V, fs: CLOTH_F, cloth: true, glow: 0.42, spin: { thinking: 0.7 }, draw: gl => gl.drawArrays(gl.TRIANGLES, 0, 12 * 26 * 6 * 21) },
  vortex: { vs: VORTEX_V, fs: VORTEX_F, glow: 0.6, spin: { idle: 0.2, listening: 0.3, thinking: 0.95, speaking: 0.4 }, draw: gl => gl.drawArrays(gl.POINTS, 0, 20000) },
  stream: { vs: STREAM_V, fs: STREAM_F, glow: 0.5, spin: { thinking: 0.7 }, draw: gl => gl.drawArrays(gl.TRIANGLES, 0, STREAM_LINES * STREAM_STEPS * 6) },
  flock: { vs: FLOCK_V, fs: BIRD_F, glow: 0.30, dots: true, flow: { idle: 0.5 }, spin: { thinking: 0.95 }, draw: gl => gl.drawArrays(gl.POINTS, 0, 30000) },
  drift: { vs: DRIFT_V, fs: BIRD_F, glow: 0.30, dots: true, spin: { thinking: 0.7 }, draw: gl => gl.drawArrays(gl.POINTS, 0, 36000) },
  duet:  { vs: DUET_V, fs: BIRD_F, glow: 0.30, dots: true, flow: { idle: 0.5 }, spin: { thinking: 0.9 }, draw: gl => gl.drawArrays(gl.POINTS, 0, 32000) },
  orbit: { vs: ORBIT_V, fs: BIRD_F, glow: 0.30, dots: true, spin: { idle: 0.16, thinking: 0.9 }, draw: gl => gl.drawArrays(gl.POINTS, 0, 32000) },
};
export const FORM_NAMES = Object.keys(FORMS);
/** The forms that can be mixed, because they share one light buffer and know how to arrive and leave. */
/** The forms made of small dots, which `dotSize` applies to. */
export const DOTTED = FORM_NAMES.filter(n => FORMS[n].dots);
export const MIXABLE = FORM_NAMES.filter(n => FORMS[n].glow);
/** `form: 'mixed'` gives each state its own form. Pass an object like this one to choose your own. */
export const MIX = { idle: 'bloom', listening: 'stream', thinking: 'vortex', speaking: 'ribbon' };

/** Returns state -> form when forms are mixed, or null for a single form. */
function readForm(form) {
  if (form === 'mixed') form = MIX;
  if (typeof form === 'string') {
    if (!FORMS[form]) throw new Error(`Unknown orb form "${form}". Use mixed, ${FORM_NAMES.join(', ')}.`);
    return null;
  }
  const cast = { ...MIX, ...form };
  cast.muted = form.muted ?? cast.idle; // the idle form, put to sleep
  for (const n of Object.values(cast))
    if (!MIXABLE.includes(n)) throw new Error(`"${n}" can't be mixed. Use ${MIXABLE.join(', ')}.`);
  return cast;
}

const UNIFORMS = ['uRes', 'uTime', 'uFlow', 'uSpin', 'uLevel', 'uPulse', 'uPaper', 'uBands', 'uW', 'uC', 'uCount', 'uTex', 'uGlow', 'uIn', 'uOut', 'uCast', 'uHeard', 'uPart', 'uDot'];
// Shader speeds have at most three decimals, so wrapping the clocks here is seamless. Left to grow, they
// would lose precision and start to jitter on a page that stays open for days.
const WRAP = Math.PI * 2 * 1000;
const LABELS = {
  muted: 'Assistant microphone is off', idle: 'Assistant is waiting', listening: 'Assistant is listening',
  thinking: 'Assistant is thinking', speaking: 'Assistant is speaking',
};
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** frame-rate independent smoothing */
const ease = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);

// One audio context for the page. Browsers keep it suspended until the first click or key press.
let shared = null;
const audio = () => {
  if (!shared) {
    shared = new AudioContext();
    const start = () => shared.resume().catch(() => {});
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, start, { capture: true });
    start();
  }
  return shared;
};
// An <audio> element can be captured only once, and from then on plays through the context, so keep it.
const captured = new WeakMap();

/** Turns an audio source into a level and three bands, ignoring steady room noise. */
class Ear {
  constructor(source) {
    if (source instanceof AudioNode) this.src = source;
    else if (source instanceof MediaStream) this.src = audio().createMediaStreamSource(source);
    else {
      this.src = captured.get(source);
      if (!this.src) {
        this.src = audio().createMediaElementSource(source);
        this.src.connect(audio().destination);
        captured.set(source, this.src);
      }
    }
    this.ctx = this.src.context;
    this.an = new AnalyserNode(this.ctx, { fftSize: 1024, smoothingTimeConstant: 0.6 });
    this.src.connect(this.an);
    this.time = new Float32Array(this.an.fftSize);
    this.freq = new Uint8Array(this.an.frequencyBinCount);
    this.floor = -55;
  }
  read(dt) {
    this.an.getFloatTimeDomainData(this.time);
    let sum = 0;
    for (const v of this.time) sum += v * v;
    const db = Math.max(-90, 10 * Math.log10(sum / this.time.length + 1e-12));
    // The noise floor drops quickly and creeps up slowly, so a fan stops registering after a while.
    this.floor = clamp(ease(this.floor, db, db < this.floor ? 3 : 0.04, dt), -80, -30);
    const level = clamp((db - this.floor - 7) / 30);
    this.an.getByteFrequencyData(this.freq);
    const hz = this.ctx.sampleRate / this.an.fftSize;
    const band = (lo, hi) => {
      const a = Math.floor(lo / hz), b = Math.max(a + 1, Math.ceil(hi / hz));
      let s = 0;
      for (let i = a; i < b; i++) s += this.freq[i];
      return clamp(s / (b - a) / 190) * Math.min(1, level * 2.5);
    };
    return { level, bands: [band(80, 350), band(350, 1800), band(1800, 6000)] };
  }
  close() {
    try { this.src.disconnect(this.an); } catch {}
  }
}

export function createOrb(container, options = {}) {
  const opt = {
    form: 'silk', palette: 'tide', state: 'idle',
    energy: 1,          // how strongly it reacts to sound
    speed: 1,           // overall motion speed
    dotSize: 1,         // for flock, drift, duet and orbit
    onLight: false,     // true when it sits on a light background
    maxPixelRatio: 2,
    maxFps: 60,
    stats: false,       // adds GPU time to orb.stats where the browser can measure it
    ...options,
  };
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  canvas.setAttribute('role', 'img');
  container.append(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'low-power',
  });
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ears = {};
  const s = {
    state: opt.state, w: [0, 0, 0, 0], flow: 4, spin: 0, time: 0, vFlow: 0.3, vSpin: 0.1,
    level: 0, bands: [0, 0, 0], heard: new Float32Array(HEARD), now: 0, part: 0, pushed: null, pulse: 0, cols: null, scale: 1,
  };
  let cast = readForm(opt.form);
  const actors = Object.fromEntries(MIXABLE.map(n => [n, { in: 0, out: 0 }]));
  const stats = { fps: 0, gpuMs: null, level: 0, pixels: 0, scale: 1 };
  let programs = {}, raf = 0, last = 0, settled = 0, visible = true, dead = false, lost = false, held = false;
  let slow = 0, fine = 0, timer = null, query = null, light = null;

  function compile(name) {
    if (programs[name]) return programs[name];
    const { vs, fs } = name === 'glow' ? { vs: QUAD, fs: GLOW } : FORMS[name], p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(p, sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(`orb ${name}: ${gl.getShaderInfoLog(sh)}`);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`orb ${name}: ${gl.getProgramInfoLog(p)}`);
    const u = Object.fromEntries(UNIFORMS.map(n => [n, gl.getUniformLocation(p, n)]));
    return (programs[name] = { p, u });
  }

  /** The palette for a state: one for all of them, or an object with one per state. */
  const paletteFor = state => {
    let p = opt.palette;
    if (p && typeof p === 'object' && !Array.isArray(p)) p = p[state] ?? p.idle;
    return Array.isArray(p) ? p : PALETTES[p] ?? PALETTES.tide;
  };
  const targetColors = () => paletteFor(s.state).flatMap(hex);

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, opt.maxPixelRatio) * s.scale;
    const w = Math.max(1, Math.round(container.clientWidth * dpr));
    const h = Math.max(1, Math.round(container.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    stats.pixels = w * h; stats.scale = s.scale;
  }

  function step(dt) {
    const target = MOTION[s.state], k = opt.speed * (calm.matches ? 0.25 : 1);
    const own = FORMS[cast ? cast[s.state] : opt.form];
    s.vFlow = ease(s.vFlow, (own.flow?.[s.state] ?? target.flow) * k, 2.5, dt);
    s.vSpin = ease(s.vSpin, (own.spin?.[s.state] ?? target.spin) * k, 2, dt);
    // Speeds are added up over time. Multiplying the clock by a speed would jump on every state change.
    s.flow = (s.flow + s.vFlow * dt) % WRAP; s.spin = (s.spin + s.vSpin * dt) % WRAP; s.time = (s.time + dt) % WRAP;
    ['listening', 'thinking', 'speaking', 'muted'].forEach((n, i) => {
      s.w[i] = ease(s.w[i], s.state === n ? 1 : 0, 4.2, dt);
    });

    const to = targetColors(), tint = cols => cols.map((c, i) => ease(c, to[i], 5, dt));
    s.cols = s.cols ? tint(s.cols) : to;
    if (cast) for (const [n, a] of Object.entries(actors)) {
      // Both values only ever ease, so changing state halfway through a handover never jumps.
      if (n === cast[s.state]) {
        a.cols = a.in ? tint(a.cols) : to; // a form that is leaving keeps the colors it had
        a.in = a.in > 0.998 ? 1 : ease(a.in, 1, 3.6, dt); a.out = a.out < 0.002 ? 0 : ease(a.out, 0, 6, dt);
      } else if (a.in) {
        a.out = ease(a.out, 1, 3.8, dt);
        if (a.out > 0.975) a.in = a.out = 0;
      }
    }

    let level = 0, bands = [0, 0, 0];
    const ear = s.state === 'listening' ? ears.mic : s.state === 'speaking' ? ears.voice : null;
    if (s.state === 'listening' || s.state === 'speaking') {
      if (s.pushed && performance.now() - s.pushed.at < 400) ({ level, bands } = s.pushed);
      else if (ear) ({ level, bands } = ear.read(dt));
    }
    const e = opt.energy * (calm.matches ? 0.35 : 1);
    const follow = (now, to) => ease(now, to, to > now ? 22 : 6, dt); // quick to rise, slow to fall
    s.level = follow(s.level, clamp(level * e, 0, 1.2));
    // The last second of sound, newest first. It falls faster than the level, so syllables stay apart.
    const to01 = clamp(level * e);
    s.now = ease(s.now, to01, to01 > s.now ? 34 : 16, dt);
    for (s.part += dt / HEARD_STEP; s.part >= 1; s.part--) { s.heard.copyWithin(1, 0); s.heard[0] = s.now; }
    stats.level = s.level;
    s.bands = s.bands.map((b, i) => follow(b, clamp(bands[i] * e, 0, 1.2)));
    if (s.pulse) { s.pulse += dt * 1.15; if (s.pulse >= 1) s.pulse = 0; }
  }

  function program(name, cols = s.cols) {
    const { p, u } = compile(name);
    gl.useProgram(p);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uTime, calm.matches ? 0 : s.time);
    gl.uniform1f(u.uFlow, s.flow); gl.uniform1f(u.uSpin, s.spin);
    gl.uniform1f(u.uLevel, s.level); gl.uniform1f(u.uPulse, s.pulse);
    gl.uniform1f(u.uPaper, opt.onLight ? 1 : 0); gl.uniform1f(u.uCount, DUST_COUNT);
    gl.uniform3fv(u.uBands, s.bands); gl.uniform4fv(u.uW, s.w); gl.uniform3fv(u.uC, cols);
    if (u.uHeard) { gl.uniform1fv(u.uHeard, s.heard); gl.uniform1f(u.uPart, s.part); gl.uniform1f(u.uDot, opt.dotSize); }
    return u;
  }

  /** The buffer that the 3D forms draw their light into, with smaller copies for the glow. */
  function buffer() {
    const w = canvas.width, h = canvas.height;
    if (light && light.w === w && light.h === h) return light;
    if (light) { gl.deleteTexture(light.tex); gl.deleteRenderbuffer(light.rb); } else light = { fb: gl.createFramebuffer(), msFb: gl.createFramebuffer(), hdr: !!gl.getExtension('EXT_color_buffer_float') };
    light.tex = gl.createTexture(); light.w = w; light.h = h;
    gl.bindTexture(gl.TEXTURE_2D, light.tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, light.hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, light.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, light.tex, 0);
    // Folded cloth has slivers thinner than a pixel, which sparkle unless they are multisampled.
    const kind = light.hdr ? gl.RGBA16F : gl.RGBA8;
    const most = gl.getInternalformatParameter(gl.RENDERBUFFER, kind, gl.SAMPLES)?.[0] ?? 0;
    light.rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, light.rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, most), kind, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, light.msFb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, light.rb);
    return light;
  }

  function light3d(name, arrive, leave, cols) {
    const u = program(name, cols);
    gl.uniform1f(u.uIn, arrive); gl.uniform1f(u.uOut, leave); gl.uniform1f(u.uCast, cast ? 1 : 0);
  }

  /** Resolves the light buffer, then puts it on screen with its glow. */
  function finish(multisampled, glow, ring = true) {
    const { fb, msFb, tex, w, h } = light;
    if (multisampled) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D);
    const u = program('glow');
    gl.uniform1i(u.uTex, 0); gl.uniform1f(u.uGlow, glow * (1 - 0.7 * s.w[3]));
    if (!ring) gl.uniform1f(u.uPulse, 0); // flocks answer the wake word by turning, not with a ring
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Mixed forms: whatever is arriving or leaving pours its light into the same buffer. */
  function drawCast() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer().msFb); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    let glow = 0, sum = 0;
    for (const [n, a] of Object.entries(actors)) {
      if (!a.in) continue;
      const part = a.in * (1 - a.out);
      glow += FORMS[n].glow * part; sum += part;
      light3d(n, a.in, a.out, a.cols); FORMS[n].draw(gl);
    }
    finish(true, sum ? glow / sum : 0.5, !FORMS[cast[s.state]].dots);
  }

  function draw() {
    const form = cast ? null : FORMS[opt.form];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    if (cast) return drawCast();
    if (form.glow) {
      const { fb, msFb } = buffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, form.cloth ? msFb : fb); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      light3d(opt.form, 1, 0); form.draw(gl);
      finish(form.cloth, form.glow, !form.dots);
      return;
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (form.blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
    program(opt.form); form.draw(gl);
  }

  /** Reads the GPU time of an earlier frame, then times this one. */
  function timed(fn) {
    if (!timer) return fn();
    if (query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        stats.gpuMs = stats.gpuMs == null ? ms : stats.gpuMs * 0.9 + ms * 0.1;
      }
      gl.deleteQuery(query); query = null;
    }
    if (query) return fn();
    query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query); fn(); gl.endQuery(timer.TIME_ELAPSED_EXT);
  }

  /** If the GPU is busy (a local model is generating, say), draw fewer pixels rather than fight for it. */
  function govern(gap, wanted, dt) {
    if (gap > wanted * 1.6) { slow += dt; fine = 0; } else { fine += dt; slow = Math.max(0, slow - dt); }
    if (slow > 0.8 && s.scale > 0.5) { s.scale = Math.max(0.5, s.scale * 0.8); slow = 0; resize(); }
    if (fine > 8 && s.scale < 1) { s.scale = Math.min(1, s.scale / 0.8); fine = 0; resize(); }
  }

  function frame(now) {
    raf = 0;
    if (dead || lost || held || !visible) return;
    const wanted = 1000 / Math.min(MOTION[s.state].fps, opt.maxFps), gap = last ? now - last : wanted;
    if (last && gap < wanted - 4) return schedule();
    last = now;
    const dt = Math.min(gap, 50) / 1000; // after a stall, carry on from here instead of jumping ahead
    if (gap < 1000) { govern(gap, wanted, gap / 1000); stats.fps = stats.fps * 0.9 + 100 / gap; }
    step(dt);
    timed(draw);
    settled = s.state === 'muted' && !s.pulse ? settled + dt : 0;
    if (settled < 2.5) schedule(); else stats.fps = 0;
  }
  const schedule = () => { if (!raf && !dead && !lost && !held && visible) raf = requestAnimationFrame(frame); };
  const wake = () => { settled = 0; if (!raf) last = 0; schedule(); };

  /** Compile everything that will be needed up front, so the first handover doesn't stutter. */
  const warm = () => (cast ? new Set([...Object.values(cast), 'glow']) : [opt.form]).forEach(compile);

  function setup() {
    programs = {}; query = null; light = null;
    timer = opt.stats ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    gl.bindVertexArray(gl.createVertexArray());
    warm(); resize(); wake();
  }

  const label = () => canvas.setAttribute('aria-label', LABELS[s.state]);
  const ro = new ResizeObserver(() => { if (gl) { resize(); wake(); } });
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); });
  // Macs drop the GL context after sleep now and then, which matters for a page that is always open.
  const onLost = e => { e.preventDefault(); lost = true; };
  const onBack = () => { lost = false; setup(); };
  label();
  if (gl) {
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onBack);
    setup(); ro.observe(container); io.observe(container);
  } else {
    const [a, b, c] = paletteFor(s.state);
    canvas.style.background = `radial-gradient(circle, ${c}, ${b} 25%, ${a} 58%, transparent 60%)`;
  }

  const orb = {
    canvas, stats,
    get state() { return s.state; },
    setState(name) {
      if (!STATES.includes(name)) throw new Error(`Unknown orb state "${name}". Use ${STATES.join(', ')}.`);
      if (name === s.state) return orb;
      s.state = name; s.pushed = null; held = false; label();
      if (name === 'listening') orb.pulse();
      wake();
      return orb;
    },
    /** kind: 'mic' (heard while listening) or 'voice' (heard while speaking). Pass null to detach. */
    attach(kind, source) {
      ears[kind]?.close(); delete ears[kind];
      if (source) ears[kind] = new Ear(source);
      return orb;
    },
    /** Push a 0..1 level, about 20 or more times a second. Wins over attached audio while it keeps coming. */
    setLevel(level, bands) {
      s.pushed = { level, bands: bands ?? [level, level * 0.8, level * 0.6], at: performance.now() };
      return orb;
    },
    pulse() { if (!calm.matches) s.pulse = 0.002; wake(); return orb; },
    set(next) {
      if (next.form) {
        const was = cast;
        cast = readForm(next.form);
        if (cast && !was) for (const a of Object.values(actors)) a.in = a.out = 0;
      }
      Object.assign(opt, next); held = false;
      if (gl && next.form && !lost) warm();
      if (gl) { resize(); wake(); }
      return orb;
    },
    /** Draw one exact frame and hold it until the next setState or set, for tests and stills. */
    still(seconds = 3, level = 0) {
      cancelAnimationFrame(raf); raf = 0; held = true;
      for (let t = 0; t < seconds; t += 1 / 60) {
        const l = typeof level === 'function' ? level(t) : level;
        s.pushed = { level: l, bands: [l, l * 0.8, l * 0.6], at: performance.now() }; step(1 / 60);
      }
      resize(); draw();
      return orb;
    },
    destroy() {
      dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      Object.keys(ears).forEach(k => orb.attach(k, null));
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onBack);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
  return orb;
}
