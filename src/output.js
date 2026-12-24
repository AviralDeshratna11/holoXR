// The picture that goes to the projector: the play area, bent to fit the real floor.
import * as THREE from 'three';
import { Pass } from './play.js';
import { inv3 } from './projection.js';
const frag = `uniform sampler2D play; uniform mat3 back; uniform vec2 area; uniform float light, grid; uniform vec3 dot0; uniform float mode, asp; varying vec2 vUv;
void main(){ vec2 p=vec2(vUv.x,1.-vUv.y); vec3 c=vec3(0.);
  if(mode>1.5){ vec2 d=(p-dot0.xy)*vec2(asp,1.); c=vec3(dot0.z*(1.-smoothstep(.028,.031,length(d)))); }
  else { vec3 q=back*vec3(p,1.); vec2 f=q.xy/q.z, uv=f/area+.5; vec2 e=min(uv,1.-uv)*area; float k=q.z>0.?smoothstep(0.,.03,min(e.x,e.y)):0.; c=texture2D(play,uv).rgb*light*k;
    if(grid>.5&&min(e.x,e.y)>0.){ vec2 g=abs(fract(f/.2+.5)-.5)/fwidth(f/.2); float l=1.-min(min(g.x,g.y),1.); vec2 r=e/fwidth(f); c=mix(c*.25,vec3(1.,.55,.2),max(l*.7,1.-min(min(r.x,r.y)/3.,1.))); vec2 a=abs(f); if(max(a.x,a.y)<.05) c=vec3(1.); } }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
export class Output {
  constructor(play) { this.u = { play: { value: play.texture }, back: { value: new THREE.Matrix3() }, area: { value: new THREE.Vector2(play.w, play.h) }, light: { value: 1.15 }, grid: { value: 0 }, dot0: { value: new THREE.Vector3() }, mode: { value: 0 }, asp: { value: 1.6 } }; this.pass = new Pass(frag, this.u); }
  set(H) { const m = inv3(H), c = m[8] + 0.5 * (m[6] + m[7]) < 0 ? -1 : 1; this.u.back.value.set(...m.map((v) => v * c)); }
  dot(uv, on) { this.u.mode.value = 2; this.u.dot0.value.set(...uv, on ? 1 : 0); }
  picture() { this.u.mode.value = 0; }
  draw(r, w, h) { this.u.asp.value = w / h; this.pass.draw(r, null); }
}
