// The studio view: the room, the projector unit and a person, lit by the projector's own picture.
// The light on the floor and on the person, and the shadow behind them, follow the real geometry.
import * as THREE from 'three';
import { baked } from './assets.js';
const LIGHT = `uniform sampler2D play, shade; uniform vec2 area; uniform vec3 lens; uniform float gain, room;
vec3 thrown(vec2 f){ vec2 e=area*.5-abs(f); float k=smoothstep(0.,.025,min(e.x,e.y)); vec2 uv=f/area+.5; return texture2D(play,uv).rgb*k + k*.004; }
float blocked(vec2 f){ vec2 uv=f/(area*1.5)+.5; float s=0.; for(int i=0;i<5;i++){ vec2 o=vec2(float(i==1)-float(i==2),float(i==3)-float(i==4))*.0035; s+=texture2D(shade,uv+o).r; } return s/5.; }
`;
export class Studio {
  constructor(renderer, a, play) {
    this.r = renderer; const s = (this.scene = new THREE.Scene()), P = a.parts; this.lens = new THREE.Vector3(...a.info.lens); this.shadow = new THREE.WebGLRenderTarget(1024, 640, { depthBuffer: false });
    this.u = { play: { value: play.texture }, shade: { value: this.shadow.texture }, area: { value: new THREE.Vector2(play.w, play.h) }, lens: { value: this.lens }, gain: { value: 1.5 }, room: { value: 0.45 }, ghost: { value: 0 } };
    this.room = new THREE.Mesh(P.room.geometry, baked(P.room, { side: THREE.DoubleSide })); this.unit = new THREE.Mesh(P.unit.geometry, baked(P.unit, { side: THREE.DoubleSide })); s.add(this.room, this.unit);
    const wood = (geo, map) => new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...this.u, map: { value: map } }, vertexShader: 'varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; w=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }', fragmentShader: `${LIGHT} uniform sampler2D map; varying vec2 vUv; varying vec3 w;
      void main(){ vec3 t=texture2D(map,vUv).rgb; vec3 c=t*room; vec3 wood=clamp(t/.13,.35,1.5); c+=thrown(w.xy)*(1.-blocked(w.xy))*gain*mix(vec3(1.),wood,.22); gl_FragColor=vec4(c,1.); #include <colorspace_fragment>
      }`.replace('#include', '\n#include') })); s.add(wood(P.floor.geometry, P.floor.map));
    const dust = new THREE.DataTexture(new Uint8Array([58, 38, 24, 255]), 1, 1); dust.colorSpace = THREE.SRGBColorSpace; dust.needsUpdate = true; const under = wood(new THREE.PlaneGeometry(5.9, 5.9), dust); under.position.z = -0.004; s.add(under); // seen in the gaps between boards
    // Beam: barely visible edges of the light.
    const L = this.lens, c = [[-1.6, -1], [1.6, -1], [1.6, 1], [-1.6, 1]], b = []; c.forEach((p, i) => { const q = c[(i + 1) % 4]; b.push(L.x, L.y, L.z, p[0], p[1], 0, q[0], q[1], 0); }); const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b), 3)); this.beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying vec3 w; void main(){ w=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 lens; varying vec3 w; void main(){ float d=distance(w,lens); gl_FragColor=vec4(vec3(.62,.78,1.)*.028*exp(-d*1.1),1.); }' })); s.add(this.beam);
    this.shadowScene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(50, 1, 0.12, 30); this.cam.up.set(0, 0, 1); this.orbit = { az: -0.62, el: 0.42, d: 3.5, at: [0, 0.35, 0.45] }; this.look = new THREE.Vector3(0, 0.3, 0); this.ray = new THREE.Raycaster();
  }
  setFigure(fig) {
    const g = new THREE.BufferGeometry(); this.pos = new THREE.BufferAttribute(fig.P, 3); this.pos.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.pos); g.setIndex(new THREE.BufferAttribute(fig.T, 1)); const B = fig.body, n = fig.P.length / 3, C = new Float32Array(n * 3), H = fig.person.H;
    // Clothes: shoes, dark trousers, a knitted top, bare forearms and head.
    const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, shoe = lin('#d9d6cf'), jean = lin('#27303f'), top = lin('#a65a3a'), skin = lin('#b98765'), hair = lin('#2a1d16');
    for (let i = 0; i < n; i++) { const p = B.rest[i], k = B.wi[i * 3], bone = k, y = p[1] / H; let c; const nm = this.names?.[bone]; if (/^(foot|toes)/.test(nm) || y < 0.052) c = shoe; else if (/^(thigh|shank)/.test(nm) || (nm === 'pelvisB' && y < 0.565) || (nm === 'torso' && y < 0.555)) c = jean; else if (/^foreArm/.test(nm)) c = y < 0.585 ? skin : top; else if (nm === 'head') c = y > 0.945 || (p[2] < -0.012 && y > 0.875) ? hair : y > 0.835 ? skin : top; else c = top; C.set(c, i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals(); this.geo = g;
    this.body = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexColors: true, transparent: true, vertexShader: 'varying vec3 w,n,c; void main(){ w=position; n=normal; c=color; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: `${LIGHT} uniform float ghost; varying vec3 w,n,c;
      void main(){ float show=1.-ghost*smoothstep(.12,.62,w.z); if(show<.02) discard; vec3 N=normalize(n); vec3 amb=mix(vec3(.17,.15,.13),vec3(.42,.42,.45),.5+.5*N.z); amb+=vec3(.5,.66,1.)*.42*max(0.,dot(N,normalize(vec3(-1.,.1,.5)))); amb+=vec3(1.,.6,.32)*.2*max(0.,dot(N,normalize(vec3(.8,.75,.1)))); vec3 o=c*amb*room*1.9; vec3 T=lens-w;
      vec2 below=clamp(w.xy,-area*.5+.03,area*.5-.03); o+=c*textureLod(play,below/area+.5,6.).rgb*gain*.3*max(0.,.35-.65*N.z)*exp(-w.z*1.7);
      if(w.z<lens.z-.03){ vec2 f=lens.xy+(w.xy-lens.xy)*lens.z/(lens.z-w.z); vec2 d=area*.5-abs(f); if(min(d.x,d.y)>0.){ float fall=min(3.,pow(distance(vec3(f,0.),lens)/length(T),2.)); o+=c*thrown(f)*gain*max(0.,dot(N,normalize(T)))*fall; } }
      gl_FragColor=vec4(o,show);
      #include <colorspace_fragment>
      }` })); this.body.frustumCulled = false; this.scene.add(this.body);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.DoubleSide, depthTest: false, vertexShader: 'uniform vec3 lens; uniform vec2 area; void main(){ float z=min(position.z,lens.z-.06); vec2 f=lens.xy+(position.xy-lens.xy)*lens.z/(lens.z-z); gl_Position=vec4(f/(area*.75),0.,1.); }', fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }' })); m.frustumCulled = false; this.shadowScene.add(m); this.blank = new THREE.Camera();
  }
  moved() { this.pos.needsUpdate = true; this.geo.computeVertexNormals(); }
  view(kind, w, h, player, dt) {
    const c = this.cam, asp = w / h; let fov = 46; this.beam.visible = kind === 'room'; this.u.ghost.value = kind === 'eyes' ? 1 : 0; c.near = 0.12;
    if (kind === 'eyes') { const e = player?.eye || [0, -0.7, 1.6], k = 1 - Math.exp(-dt * 9); c.position.set(...e); this.look.lerp(new THREE.Vector3(e[0] * 0.5, Math.max(-0.15, Math.min(0.4, e[1] + 0.8)), 0), k); c.lookAt(this.look); fov = asp > 1 ? 66 : 84; c.near = 0.2; }
    else if (kind === 'play') { const back = asp < 1 ? 1.5 : 1; c.position.set(0, -1.75 * back, 1.9 * back); c.lookAt(0, asp < 1 ? 0 : -0.08, 0); fov = asp < 1 ? 74 : 50; }
    else if (kind === 'top') { c.position.set(0, -0.02, 2.78); c.lookAt(0, 0.0, 0); fov = asp > 1.5 ? 48 : Math.min(98, (Math.atan(1.85 / asp / 2.78) * 360) / Math.PI); }
    else { const o = this.orbit, k = asp < 1 ? 1.55 : 1; c.position.set(o.at[0] + o.d * k * Math.sin(o.az) * Math.cos(o.el), o.at[1] - o.d * k * Math.cos(o.az) * Math.cos(o.el), Math.max(0.15, o.at[2] + o.d * k * Math.sin(o.el))); c.position.x = Math.max(-2.85, Math.min(2.9, c.position.x)); c.position.y = Math.max(-2.95, Math.min(2.6, c.position.y)); c.position.z = Math.min(2.75, c.position.z); c.lookAt(...o.at); }
    c.fov = Math.min(fov, 100); c.aspect = asp; c.updateProjectionMatrix(); return c;
  }
  // Rings under the feet of people seen by a camera. Filled while the foot is down.
  showFeet(players) {
    const feet = players.flatMap((p) => p.contacts); this.marks ||= Array.from({ length: 8 }, () => { const g = new THREE.Group(), mat = (o) => new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: o, depthTest: false }); g.add(new THREE.Mesh(new THREE.RingGeometry(0.066, 0.08, 40), mat(1)), new THREE.Mesh(new THREE.CircleGeometry(0.066, 40), mat(0.5))); g.position.z = 0.004; g.renderOrder = 5; this.scene.add(g); return g; });
    this.marks.forEach((g, i) => { const f = feet[i]; g.visible = !!f; if (f) { g.position.x = f.x; g.position.y = f.y; g.children[1].visible = f.active; } });
  }
  // Where on the floor the pointer is, or null.
  pick(x, y) { this.ray.setFromCamera({ x, y }, this.cam); const { origin: o, direction: d } = this.ray.ray; if (d.z > -0.02) return null; const k = -o.z / d.z; return [o.x + d.x * k, o.y + d.y * k]; }
  render() { const { r } = this, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0x000000, 1); r.setRenderTarget(this.shadow); r.clear(); if (this.body?.visible !== false) r.render(this.shadowScene, this.blank); r.setRenderTarget(null); r.setClearColor(0x4a5f86, 1); r.render(this.scene, this.cam); r.setClearColor(cc, ca); }
}
