// River crossing: gait practice. A river runs under the floor between two grassy banks, and a line
// of stepping stones crosses it, one stone per footfall, spaced at the step length and width the
// patient is working on. Walk across, turn on the far bank, and a new path rises for the way back.
// Higher levels bring longer and narrower steps, a curving path and uneven spacing.
// The banks, the riverbed and every stone are shaped with FastNoiseLite, so no two crossings match.
import * as THREE from 'three';
import FastNoiseLite from '../../vendor/FastNoiseLite.js';
import { FloorText, Sparks, glowTexture } from '../assets.js';
import { sound } from '../sound.js';
import { Rehab } from '../rehab/session.js';
import { paceScale } from '../rehab/profile.js';

const WATER = -0.3, EDGE = 1.12, PAD = 1.36, DEEP = 0.58;
// Fine surface detail drawn on the graphics card, finer than any mesh: grass, pebbles, lichen.
const GLSL_NOISE = `varying vec3 vW;
float h1(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.07+3.1; a*=.5; } return s; }
vec2 cells(vec2 p){ vec2 i=floor(p),f=fract(p); float d=9.,id=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y), r=o+vec2(h1(i+o),h1(i+o+17.))-f; float q=dot(r,r); if(q<d){ d=q; id=h1(i+o+5.); } } return vec2(sqrt(d),id); }
`;
const DETAIL = {
  ground: `float z=vW.z, g=fb(vW.xy*35.);
    if(z>-0.03){ float b=vn(vec2(vW.x*240.,vW.y*70.))*vn(vec2(vW.x*70.,vW.y*240.)); diffuseColor.rgb*=.68+.5*g+.45*b; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.85,.35)*diffuseColor.rgb*1.6,smoothstep(.78,.86,fb(vW.xy*9.))*.35); }
    else { vec2 c=cells(vW.xy*26.+g); float peb=smoothstep(.45,.32,c.x); diffuseColor.rgb*=.72+.4*g; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*(.7+.7*c.y),peb); diffuseColor.rgb*=.8+.3*smoothstep(.0,.35,c.x); }`,
  stone: `float sp=vn(vW.xy*320.+vW.z*290.), li=smoothstep(.56,.72,fb(vW.xy*16.+vW.z*8.)), cr=smoothstep(.04,.0,abs(fb(vW.xy*22.+vW.z*30.)-.5));
    diffuseColor.rgb*=.78+.38*sp; diffuseColor.rgb*=1.-.35*cr; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.58,.26),li*.55*step(-.02,vW.z));`,
};
function detailed(mat, kind) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = GLSL_NOISE + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + DETAIL[kind]);
  };
  mat.customProgramCacheKey = () => 'river-' + kind; return mat;
}
const frag = `
uniform float glow; varying vec2 vUv;
void main(){
  vec3 P=pointAt(vUv), F=vec3((vUv-.5)*area,0.); vec3 col=texture2D(tCol,vUv).rgb;
  if(P.z<${WATER.toFixed(2)}){
    vec3 Q=eye+(F-eye)*((eye.z-(${WATER.toFixed(2)}))/eye.z);
    vec2 fl=Q.xy*vec2(3.,1.2)+vec2(0.,-time*.35);
    vec2 g=vec2(fbm(fl+vec2(.07,0.))-fbm(fl-vec2(.07,0.)), fbm(fl+vec2(0.,.07))-fbm(fl-vec2(0.,.07)))*.9;
    float th=${WATER.toFixed(2)}-P.z; vec2 uv2=vUv+g*min(th,.3)*.18/area; vec3 P2=pointAt(uv2); if(P2.z>${WATER.toFixed(2)}){uv2=vUv;P2=P;} th=max(0.,${WATER.toFixed(2)}-P2.z);
    col=texture2D(tCol,uv2).rgb;
    col=mix(col,vec3(.015,.1,.11)+col*vec3(.25,.45,.42),1.-exp(-th*4.));
    vec3 n=normalize(vec3(-g*1.2,1.)), V=normalize(eye-Q); float f=.02+.98*pow(1.-max(0.,dot(n,V)),5.); vec3 R=reflect(-V,n);
    vec3 sky=mix(vec3(.65,.55,.42),vec3(.25,.42,.6),smoothstep(.05,.8,R.z)); col+=sky*f*.7;
    col+=vec3(.8,.9,.9)*smoothstep(.62,.8,fbm(fl*2.3+g*3.))*.12;
    float foam=smoothstep(.05,0.,th)*(.5+.5*vnoise(Q.xy*30.+time*2.)); col=mix(col,vec3(.85,.9,.88),foam*.55);
  }
  gl_FragColor=vec4(col*(1.+glow*.2),1.);
}`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class River {
  constructor(_assets, random = Math.random) {
    this.name = 'River crossing'; this.frag = frag; this.clear = 0x0a0d08; this.rnd = random; this.walkSpeed = 0.55;
    const s = (this.scene = new THREE.Scene());
    s.add(new THREE.HemisphereLight(0xdfeaff, 0x3a3020, 1.3)); const sun = new THREE.DirectionalLight(0xfff0d8, 1.6); sun.position.set(-0.6, 0.7, 1); s.add(sun);
    this.noise = new FastNoiseLite(1234); this.noise.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2); this.noise.SetFractalType(FastNoiseLite.FractalType.FBm); this.noise.SetFractalOctaves(4);
    this.cell = new FastNoiseLite(77); this.cell.SetNoiseType(FastNoiseLite.NoiseType.Cellular); this.cell.SetFrequency(9);
    s.add(this.terrain());
    this.kinds = Array.from({ length: 6 }, (_, i) => this.rock(i));
    this.stones = []; this.pool = [];
    const ring = (r, c) => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.025, 64), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthTest: false })); m.renderOrder = 49; s.add(m); return m; };
    this.padRing = ring(0.2, 0xfff1d0); this.goalRing = ring(0.2, 0x9be8ff);
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffe2a8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); this.halo.renderOrder = 4; s.add(this.halo);
    this.rings = Array.from({ length: 6 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.065, 40), new THREE.MeshBasicMaterial({ color: 0xdff4f0, transparent: true, opacity: 0, depthWrite: false })); m.position.z = WATER + 0.003; m.life = 0; s.add(m); return m; });
    this.uniforms = { glow: { value: 0 } }; this.sparks = new Sparks(); s.add(this.sparks);
    this.text = new FloorText(0.085, '#f6f1e4'); this.text.position.set(0, -0.86, 0.02); s.add(this.text);
    this.rehab = new Rehab(); this.reset();
  }
  // Height of the ground at (x, y): flat banks at floor level, a channel with a noisy riverbed.
  height(x, y) {
    const n = this.noise, edge = EDGE + 0.07 * n.GetNoise(y * 40, 3.1), into = smooth(edge + 0.12, edge - 0.18, Math.abs(x));
    const bed = -DEEP + 0.07 * n.GetNoise(x * 90, y * 90) + 0.03 * (1 - this.cell.GetNoise(x, y));
    const bank = 0.004 * n.GetNoise(x * 300, y * 300) * smooth(edge, edge + 0.3, Math.abs(x)); // nearly flat: feet stand here
    return bank * (1 - into) + bed * into;
  }
  terrain() {
    const W = 4.4, H = 3.4, nx = 220, ny = 170, g = new THREE.PlaneGeometry(W, H, nx, ny), P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color();
    const grass = new THREE.Color('#669438'), moss = new THREE.Color('#47712c'), soil = new THREE.Color('#6b5640'), rock = new THREE.Color('#77705f'), sand = new THREE.Color('#8f8366'), bed = new THREE.Color('#5d5a4a');
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = this.height(x, y); P.setZ(i, z);
      const slope = Math.hypot(this.height(x + 0.02, y) - z, this.height(x, y + 0.02) - z) / 0.02, v = 0.5 + 0.5 * this.noise.GetNoise(x * 160, y * 160);
      if (z > -0.03) c.copy(grass).lerp(moss, v * 0.8); else if (slope > 0.9) c.copy(soil).lerp(rock, v); else if (z > WATER) c.copy(sand).lerp(soil, v * 0.6); else c.copy(bed).lerp(sand, v * 0.5);
      if (z > -0.03 && slope < 0.3) c.multiplyScalar(0.9 + 0.25 * (0.5 + 0.5 * this.cell.GetNoise(x * 3, y * 3))); // clover patches
      C.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals();
    return new THREE.Mesh(g, detailed(new THREE.MeshLambertMaterial({ vertexColors: true }), 'ground'));
  }
  // A stepping stone: a rough pillar from the riverbed with a flat top exactly at floor level.
  rock(seed) {
    const g = new THREE.CylinderGeometry(0.105, 0.15, 0.62, 30, 10, false); g.rotateX(Math.PI / 2); g.translate(0, 0, -0.31);
    const P = g.attributes.position, C = new Float32Array(P.count * 3), n = new FastNoiseLite(seed * 31 + 5), c = new THREE.Color(); n.SetFrequency(9); n.SetFractalType(FastNoiseLite.FractalType.FBm); n.SetFractalOctaves(3);
    const top = new THREE.Color('#a8a08c'), side = new THREE.Color('#6b6458'), wet = new THREE.Color('#34342e');
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i); const r = Math.hypot(x, y), k = 1 + 0.2 * n.GetNoise(x, y, z * 0.6) + 0.06 * n.GetNoise(x * 4, y * 4, z * 3);
      if (r > 1e-4) { x *= k; y *= k; } if (z > -0.005) z = 0.002 * n.GetNoise(x * 4, y * 4); else z += 0.02 * n.GetNoise(x * 2, y * 2, 7);
      P.setXYZ(i, x, y, z); c.copy(z > -0.004 ? top : side).lerp(wet, smooth(WATER + 0.06, WATER - 0.05, z)); c.multiplyScalar(0.85 + 0.3 * (0.5 + 0.5 * n.GetNoise(x * 3, y * 3, z * 3))); C.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
  }
  reset() { for (const st of this.stones) this.stow(st); this.stones = []; this.dir = 1; this.phase = 'start'; this.hold = 0; this.passes = 0; this.party = 0; this.note = ''; this.noteT = 0; this.time = 0; this.plan(); }
  stow(st) { st.m.visible = false; this.pool.push(st.m); }
  // Step length, width, curve and unevenness for the current level.
  get rules() { const P = this.rehab.profile, t = this.rehab.level.t; return { len: Math.min(0.75, Math.max(0.22, P.reach * (0.62 + 0.45 * t))), width: 0.22 - 0.08 * t, curve: 0.28 * Math.max(0, t - 0.25), uneven: 0.25 * Math.max(0, t - 0.4), tol: 0.16 - 0.06 * t, limit: (40 - 10 * t) / paceScale(P) }; }
  get start() { return [-PAD * this.dir, this.lineY(-PAD * this.dir)]; }
  get end() { return [PAD * this.dir, this.lineY(PAD * this.dir)]; }
  lineY(x) { return this.y0 + this.curve * this.noise.GetNoise(x * 25, this.seed); }
  // Lay out the next crossing from the current bank to the other.
  plan() {
    const R = this.rules; this.seed = this.rnd() * 1000; this.curve = R.curve; this.y0 = -0.15 + 0.1 * (this.rnd() - 0.5);
    for (const st of this.stones) st.sink = true;
    const out = [], x0 = -PAD * this.dir, x1 = PAD * this.dir; let x = x0, k = this.rnd() < 0.5 ? 1 : -1, i = 0;
    while (true) {
      const len = R.len * (1 + R.uneven * this.noise.GetNoise(i * 70, this.seed)); x += len * this.dir; if ((x1 - x) * this.dir < R.len * 0.55) break;
      const yc = this.lineY(x), dy = this.curve * (this.noise.GetNoise((x + 0.01) * 25, this.seed) - this.noise.GetNoise((x - 0.01) * 25, this.seed)) / 0.02, nlen = Math.hypot(1, dy);
      const off = (k * R.width) / 2, sx = x - (dy / nlen) * off * this.dir, sy = yc + (1 / nlen) * off * this.dir; // left foot is to the left of the walking direction
      let m = this.pool.pop(); if (!m) { m = new THREE.Mesh(this.kinds[0], detailed(new THREE.MeshLambertMaterial({ vertexColors: true }), 'stone')); this.scene.add(m); }
      m.geometry = this.kinds[Math.floor(this.rnd() * this.kinds.length)]; m.rotation.z = this.rnd() * 6.3; m.position.set(sx, sy, -0.7); m.visible = true; m.material.emissive.setRGB(0, 0, 0);
      out.push({ m, x: sx, y: sy, foot: k > 0 ? 'left' : 'right', rise: 0, delay: 0.25 + i * 0.12, hit: false, flash: 0, sink: false }); k = -k; i++;
    }
    this.stones = [...this.stones.filter((s) => s.sink), ...out]; this.path = out; this.hits = 0; this.wet = 0; this.errs = []; this.planned = this.time;
  }
  splash(x, y) { const r = this.rings.find((q) => q.life <= 0) || this.rings[0]; r.position.x = x; r.position.y = y; r.life = 1; }
  say(text, secs = 1.8) { this.note = text; this.noteT = secs; }
  near(p, at, r = 0.28) { return p && Math.hypot(p.pos.x - at[0], p.pos.y - at[1]) < r; }
  update(dt, players, events) {
    this.time += dt; const p = players[0], R = this.rules, paused = this.rehab.paused, t = this.time;
    if (!paused && this.party <= 0) this.play(dt, p, events, R); if (this.party > 0) this.party -= dt;
    for (const e of events) if ((e.type === 'step' || e.type === 'land') && Math.abs(e.x) < EDGE - 0.05 && !this.stones.some((s) => !s.sink && Math.hypot(s.x - e.x, s.y - e.y) < 0.15)) { this.splash(e.x, e.y); if (this.phase === 'cross') { this.wet++; sound.drop(); } }
    // Stones rise one after another, and old ones sink.
    for (const st of this.stones) { const up = !st.sink && t - this.planned > st.delay; st.rise += ((up ? 1 : 0) - st.rise) * (1 - Math.exp(-dt * (up ? 5 : 2.5))); st.m.position.z = -0.7 * (1 - st.rise) + 0.0 * st.rise; st.flash *= Math.exp(-dt * 3); const glow = st.flash * 0.6 + (st.hit ? 0.06 : 0); st.m.material.emissive.setRGB(glow, glow * 0.85, glow * 0.5); }
    const gone = this.stones.filter((s) => s.sink && s.rise < 0.02); for (const s of gone) this.stow(s); if (gone.length) this.stones = this.stones.filter((s) => !gone.includes(s));
    for (const r of this.rings) { if (r.life <= 0) { r.material.opacity = 0; continue; } r.life -= dt * 1.1; r.scale.setScalar(1 + (1 - r.life) * 3.5); r.material.opacity = 0.7 * r.life; }
    const next = this.phase === 'cross' && this.path.find((s) => !s.hit), h = this.halo; h.material.opacity += ((next ? 0.45 : 0) - h.material.opacity) * (1 - Math.exp(-dt * 8)); if (next) { h.position.set(next.x, next.y, 0.004); h.scale.setScalar(0.42); }
    const pulse = 0.55 + 0.3 * Math.sin(t * 3), showPad = this.phase === 'start' || this.phase === 'ready', showGoal = this.phase === 'cross';
    this.padRing.position.set(...this.start, 0.012); this.goalRing.position.set(...this.end, 0.012); this.padRing.material.opacity += ((showPad && !paused ? pulse : 0) - this.padRing.material.opacity) * 0.15; this.goalRing.material.opacity += ((showGoal && !paused ? pulse * 0.8 : 0) - this.goalRing.material.opacity) * 0.15;
    this.uniforms.glow.value += ((this.party > 0 ? 1 : 0) - this.uniforms.glow.value) * dt * 2; this.sparks.update(dt);
    this.noteT -= dt; const msg = paused ? '' : this.noteT > 0 ? this.note : !players.length ? 'Step onto the glowing bank' : this.phase === 'cross' ? 'Step stone to stone' : this.phase === 'ready' ? 'Turn around and get ready' : 'Stand on the glowing bank'; this.text.set(msg); this.text.fade(!!msg, dt);
  }
  play(dt, p, events, R) {
    if (this.phase === 'start' || this.phase === 'ready') { this.hold = this.near(p, this.start) && p.state === 'stand' ? this.hold + dt : 0; if (this.hold > 1 && this.time - this.planned > 1) { this.phase = 'cross'; this.began = this.time; this.hold = 0; sound.tone(520, 0.25, 'sine', 0.12, 700); } return; }
    if (this.phase !== 'cross') return;
    for (const e of events) {
      if (e.type !== 'step' && e.type !== 'land') continue;
      // The nearest stone not yet stepped on, among the next few, within reach of the foot.
      const ahead = this.path.filter((s) => !s.hit).slice(0, 3); let best = null, bd = R.tol;
      for (const s of ahead) { const d = Math.hypot(s.x - e.x, s.y - e.y); if (d < bd) { bd = d; best = s; } }
      if (best) { best.hit = true; best.flash = 1; this.hits++; this.errs.push(bd); sound.bell(Math.min(7, this.path.indexOf(best))); }
    }
    const age = this.time - this.began;
    if (this.near(p, this.end, 0.3) || age > R.limit) {
      const n = this.path.length, acc = n ? this.hits / n : 0, len = Math.hypot(this.end[0] - this.start[0], this.end[1] - this.start[1]), done = age <= R.limit, ok = done && acc >= 0.7;
      this.rehab.trial({ task: 'crossing', ok, rt: age, error: this.errs.length ? this.errs.reduce((a, b) => a + b, 0) / this.errs.length : null, dist: len, speed: done ? +(len / age).toFixed(2) : null, side: 'centre', hits: this.hits, stones: n, wet: this.wet });
      this.passes++; if (done) { this.say(acc >= 0.9 ? 'Perfect crossing!' : acc >= 0.7 ? `${this.hits} of ${n} stones` : 'Made it across'); sound.bell(4); sound.bell(7); this.sparks.burst([...this.end, 0.05], '#ffe3a0', 36, 0.4, 0.8, -0.5); if (acc >= 0.9) this.party = 2.5; }
      else this.say('Take your time. Back to a bank');
      if (done) this.dir = -this.dir; else if (p && Math.abs(p.pos.x) > 0.2) this.dir = p.pos.x < 0 ? 1 : -1;
      this.phase = 'ready'; this.plan();
    }
  }
  // The demonstration patient walks the stones.
  demo(q) {
    if (this.phase !== 'cross') { q.goal = [...this.start]; return; }
    // The next stone ahead of where they are, not the next one credited: a missed detection must not stall them.
    const next = this.path.find((s) => (s.x - q.pos[0]) * this.dir > 0.05); q.goal = next ? [next.x, this.lineY(next.x)] : [...this.end];
  }
}
