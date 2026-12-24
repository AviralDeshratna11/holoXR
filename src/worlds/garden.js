// Koi garden: a pond under the floor. Step on the water and it ripples, stand still and the fish
// come to you, touch a lotus to open it. Open all six and the garden celebrates.
import * as THREE from 'three';
import { baked, FloorText, Sparks } from '../assets.js';
import { sound } from '../sound.js';
const W = 3.2, H = 2, NX = 256, NY = 160, WATER = -0.03;
const LOTUS = [[-0.35, -0.52, 0], [0.45, -0.52, 2], [0.05, 0.53, 1], [-0.93, 0.46, 1], [-0.74, -0.4, 0], [0.68, 0.5, 2]];
const inPond = (x, y, k = 1) => (Math.abs(x) / (1.12 * k)) ** 2.7 + (Math.abs(y) / (0.62 * k)) ** 2.7 < 1;
const frag = `
uniform sampler2D tWave; uniform float glow; varying vec2 vUv;
vec2 slope(vec2 q){ return texture2D(tWave, q/vec2(${W.toFixed(1)},${H.toFixed(1)})+.5).rg; }
float caustic(vec2 p,float t){ vec2 q=p*7.5; float s=0.; for(int i=0;i<3;i++){ float k=float(i); q+=vec2(sin(q.y*.9+t*.7+k*1.7),cos(q.x*1.1-t*.6+k*2.3))*.62; s+=abs(sin(q.x+k)+cos(q.y*1.07-k)); } return pow(max(0.,1.-s*.27),2.6); }
void main(){
  vec4 c=texture2D(tCol,vUv); vec3 P=pointAt(vUv), F=vec3((vUv-.5)*area,0.); vec3 col=c.rgb;
  if(P.z<${WATER}){
    vec3 Q=eye+(F-eye)*((eye.z-(${WATER}))/eye.z); vec2 s=slope(Q.xy);
    vec2 m=vec2(vnoise(Q.xy*17.+time*.55)-vnoise(Q.xy*17.+vec2(.6,0.)+time*.55), vnoise(Q.yx*15.-time*.45)-vnoise(Q.yx*15.+vec2(.6,0.)-time*.45))*.055; vec2 g=s+m;
    float th=${WATER}-P.z; vec2 uv2=vUv+g*min(th,.25)*.3/area*1.6; vec3 P2=pointAt(uv2); if(P2.z>${WATER}){uv2=vUv;P2=P;} th=max(0.,${WATER}-P2.z); col=texture2D(tCol,uv2).rgb;
    float ca=caustic(P2.xy+g*.35,time)*smoothstep(0.,.12,th); col*=1.+1.35*ca+length(s)*1.4; col=min(col,vec3(.88,.86,.74)); 
    col=mix(col,vec3(.012,.085,.075)+col*vec3(.18,.42,.38),1.-exp(-th*3.1));
    vec3 n=normalize(vec3(-g*1.5,1.)), V=normalize(eye-Q); float f=.02+.98*pow(1.-max(0.,dot(n,V)),5.); vec3 R=reflect(-V,n);
    vec3 sky=mix(vec3(.62,.42,.28),vec3(.1,.2,.38),smoothstep(.05,.75,R.z)); sky*=.75+.5*fbm(R.xy/max(.2,R.z)*1.6+time*.02);
    col+=sky*f*.85; vec3 L=normalize(vec3(-.45,.5,.75)); col+=vec3(1.,.85,.62)*pow(max(0.,dot(R,L)),420.)*.9;
    float rim=smoothstep(.02,.0,th)*(.5+.5*vnoise(Q.xy*40.+time)); col=mix(col,vec3(.55,.66,.6),rim*.4);
  }
  gl_FragColor=vec4(col*(1.+glow*.25),1.);
}`;

export class Garden {
  constructor(a) {
    this.name = 'Koi garden'; this.frag = frag; this.clear = 0x020605; const s = (this.scene = new THREE.Scene()), P = a.parts; this.mesh = (n, o) => new THREE.Mesh(P[n].geometry, baked(P[n], o));
    s.add(this.mesh('garden'));
    this.steps = [0, 1, 2, 3, 4, 5].map((i) => { const m = this.mesh(`step_${i}`); m.position.set(...P[`step_${i}`].at); m.home = m.position.z; m.push = 0; m.lit = 0; s.add(m); return m; });
    // Lotus: a pad, two rings of petals that swing open, and the golden heart.
    this.lotus = LOTUS.map(([x, y, k], i) => {
      const g = new THREE.Group(), pad = this.mesh(`lily_${k}`, { side: THREE.DoubleSide }); g.position.set(x, y, WATER + 0.006); pad.rotation.z = i * 1.9; g.add(pad); const f = new THREE.Group(); f.position.set(-0.03, 0.02, 0.012); f.scale.setScalar(1.15); g.add(f);
      const petals = new THREE.InstancedMesh(P.petal.geometry, baked(P.petal, { side: THREE.DoubleSide }), 21); petals.frustumCulled = false; f.add(petals); f.add(this.mesh('heart')); const tint = new THREE.Color(); for (let q = 0; q < 21; q++) petals.setColorAt(q, tint.setHSL(0.94, 0.35, 0.78 + 0.16 * (q % 3) / 2)); s.add(g); return { g, f, petals, x, y, open: 0, want: 0, ph: i };
    });
    // Seven fish. The bend that swims them forward is done on the graphics card.
    this.fish = Array.from({ length: 7 }, (_, i) => {
      const p = P[`koi_${i % 3}`], bend = { value: new THREE.Vector3() }, mat = baked(p, { side: THREE.DoubleSide }); mat.onBeforeCompile = (sh) => { sh.uniforms.bend = bend; sh.vertexShader = 'uniform vec3 bend;\n' + sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed=position; float k=(.17-position.x)/.34; float w=sin(bend.x-k*3.4)*(.004+.034*k*k)+bend.y*k*k*.09; transformed.y+=w;`); }; mat.customProgramCacheKey = () => 'koi';
      const m = new THREE.Mesh(p.geometry, mat); m.scale.setScalar([0.95, 1.05, 0.9, 0.7, 0.82, 0.62, 0.75][i]); m.rotation.order = 'ZYX'; s.add(m); const an = i * 0.9; return { m, bend, x: 0.7 * Math.cos(an), y: 0.3 * Math.sin(an), z: -0.12 - 0.03 * (i % 4), a: an + 1.6, v: 0.12, ph: i, scare: 0, seed: i * 7.3, turn: 0 };
    });
    this.h0 = new Float32Array(NX * NY); this.h1 = new Float32Array(NX * NY); this.buf = new Uint16Array(NX * NY * 4); this.tex = new THREE.DataTexture(this.buf, NX, NY, THREE.RGBAFormat, THREE.HalfFloatType); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.uniforms = { tWave: { value: this.tex }, glow: { value: 0 } };
    this.text = new FloorText(0.085, '#f4efe2'); this.text.position.set(0, -0.86, 0.02); s.add(this.text); this.sparks = new Sparks(); s.add(this.sparks); this.reset();
  }
  reset() { this.opened = 0; this.party = 0; this.time = 0; this.acc = 0; for (const l of this.lotus) l.want = 0; }
  splash(x, y, power = 1, r = 0.07) { const cx = (x / W + 0.5) * NX, cy = (y / H + 0.5) * NY, R = (r / W) * NX * 2; for (let j = Math.max(1, Math.floor(cy - R)); j < Math.min(NY - 1, cy + R); j++) for (let i = Math.max(1, Math.floor(cx - R)); i < Math.min(NX - 1, cx + R); i++) { const d = Math.hypot(i - cx, j - cy) / R; if (d < 1) this.h1[j * NX + i] -= 0.011 * power * (Math.cos(d * Math.PI) + 0.35); } }
  waves(dt) {
    this.acc = Math.min(this.acc + dt, 0.05); while (this.acc > 0) { this.acc -= 1 / 90; const { h0, h1 } = this, c = 0.23; for (let j = 1; j < NY - 1; j++) for (let i = 1, k = j * NX + 1; i < NX - 1; i++, k++) h0[k] = (2 * h1[k] - h0[k] + c * (h1[k - 1] + h1[k + 1] + h1[k - NX] + h1[k + NX] - 4 * h1[k])) * 0.991; this.h0 = h1; this.h1 = h0; }
    const h = this.h1, b = this.buf, F = THREE.DataUtils.toHalfFloat, kx = NX / W / 2, ky = NY / H / 2; for (let j = 1; j < NY - 1; j++) for (let i = 1, k = j * NX + 1; i < NX - 1; i++, k++) { b[k * 4] = F((h[k + 1] - h[k - 1]) * kx); b[k * 4 + 1] = F((h[k + NX] - h[k - NX]) * ky); } this.tex.needsUpdate = true;
  }
  onStone(x, y) { return this.steps.findIndex((s) => Math.hypot(s.position.x - x, s.position.y - y) < 0.2); }
  update(dt, players, events) {
    this.time += dt; const t = this.time, feet = players.flatMap((p) => p.contacts.filter((c) => c.active));
    for (const e of events) {
      if (e.type === 'step' || e.type === 'land') {
        const big = e.type === 'land' ? 2.4 : 1, st = this.onStone(e.x, e.y); for (const f of this.fish) if (Math.hypot(f.x - e.x, f.y - e.y) < 0.45 * big) { f.scare = 1; f.from = [e.x, e.y]; }
        if (st >= 0 && e.type === 'step') { this.steps[st].push = 1; sound.bell(st); this.splash(this.steps[st].position.x, this.steps[st].position.y, 0.7, 0.2); } else if (inPond(e.x, e.y, 1.1)) { this.splash(e.x, e.y, 1.5 * big, 0.075 * Math.sqrt(big)); sound.drop(); }
        for (const [i, l] of this.lotus.entries()) if (!l.want && Math.hypot(l.x - e.x, l.y - e.y) < 0.2 * Math.sqrt(big)) { l.want = 1; this.opened++; sound.bell(2 + i); this.sparks.burst([l.x, l.y, 0.05], '#ffc2d0', 30, 0.35, 0.75, -0.5); if (this.opened === 6) { this.party = 9; } }
      }
    }
    for (const p of players) for (const c of p.contacts) if (!c.active && inPond(c.x, c.y) && Math.random() < 0.2) this.splash(c.x, c.y, 0.18, 0.05); // drips from a lifted foot
    if (Math.random() < dt * 0.5) this.splash((Math.random() - 0.5) * 2, (Math.random() - 0.5), 0.25, 0.03); this.waves(dt);
    if (this.party > 0) { this.party -= dt; if (Math.random() < dt * 7) { const l = this.lotus[Math.floor(Math.random() * 6)]; this.sparks.burst([l.x, l.y, 0.06], Math.random() < 0.5 ? '#ffd9a0' : '#ffb0c8', 9, 0.3, 0.9, -0.35); } if (this.party <= 0) this.reset(); }
    this.uniforms.glow.value += ((this.party > 0 ? 1 : 0) - this.uniforms.glow.value) * dt * 2;
    for (const s of this.steps) { const on = feet.some((f) => Math.hypot(s.position.x - f.x, s.position.y - f.y) < 0.19); s.push *= Math.exp(-dt * 5); s.lit += ((on ? 1 : 0) - s.lit) * (1 - Math.exp(-dt * 7)); s.position.z = s.home - 0.018 * Math.sin(Math.min(1, s.push) * Math.PI) - 0.006 * s.lit; s.material.color.setRGB(1 + 0.45 * s.lit, 1 + 0.4 * s.lit, 1 + 0.25 * s.lit); }
    const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'ZYX'), Qn = new THREE.Quaternion(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3();
    for (const l of this.lotus) { l.open += (l.want - l.open) * (1 - Math.exp(-dt * 1.7)); const o = l.open, br = 0.03 * Math.sin(t * 0.9 + l.ph); l.g.rotation.x = 0.02 * Math.sin(t * 0.8 + l.ph); l.g.rotation.y = 0.02 * Math.cos(t * 0.7 + l.ph * 2); for (let q = 0; q < 21; q++) { const ring = q < 9 ? 0 : q < 16 ? 1 : 2, n = [9, 7, 5][ring], a = (q / n) * 6.2832 + ring * 0.4, shut = 1.42 - ring * 0.02, wide = [0.28, 0.62, 0.95][ring], up = shut + (wide - shut) * o + br, sc = [1, 0.9, 0.72][ring]; Qn.setFromEuler(E.set(up, 0, a)); M.compose(V1.set(-Math.sin(a) * (0.006 + 0.008 * o), Math.cos(a) * (0.006 + 0.008 * o), 0.004 * ring), Qn, V2.setScalar(sc)); l.petals.setMatrixAt(q, M); } l.petals.instanceMatrix.needsUpdate = true; }
    // Fish: wander, follow anyone standing still, dart away from a splash.
    const calm = players.filter((p) => p.state !== 'jump' && Math.hypot(p.vel.x, p.vel.y) < 0.12).map((p) => ({ x: p.pos.x, y: p.pos.y + 0.12 }));
    for (const f of this.fish) {
      let tx = 0.75 * Math.sin(t * 0.11 + f.seed) + 0.3 * Math.sin(t * 0.27 + f.seed * 2), ty = 0.42 * Math.sin(t * 0.16 + f.seed * 1.7), sp = 0.1 + 0.05 * Math.sin(t * 0.5 + f.seed);
      if (this.party > 0) { const a = t * 0.5 + (f.ph * 6.283) / 7; tx = 0.72 * Math.cos(a); ty = 0.36 * Math.sin(a); sp = 0.3; } else if (calm.length) { const c = calm.reduce((a, b) => (Math.hypot(a.x - f.x, a.y - f.y) < Math.hypot(b.x - f.x, b.y - f.y) ? a : b)), a = t * 0.35 + f.ph * 0.9; tx = c.x + 0.24 * Math.cos(a); ty = c.y + 0.2 * Math.sin(a); if (Math.hypot(tx - f.x, ty - f.y) > 0.3) sp = 0.2; }
      if (f.scare > 0) { f.scare -= dt * 0.9; tx = f.x + (f.x - f.from[0]) * 3; ty = f.y + (f.y - f.from[1]) * 3; sp = 0.15 + 0.75 * f.scare; }
      for (const o of this.fish) if (o !== f) { const dx = f.x - o.x, dy = f.y - o.y, d = Math.hypot(dx, dy); if (d < 0.25 && d > 0) { tx += (dx / d) * 0.5; ty += (dy / d) * 0.5; } }
      for (const q of this.steps) { const dx = f.x - q.position.x, dy = f.y - q.position.y, d = Math.hypot(dx, dy); if (d < 0.27) { tx += (dx / d) * 0.6 * (1 - d / 0.4); ty += (dy / d) * 0.6 * (1 - d / 0.4); } }
      if (!inPond(f.x, f.y, 0.86)) { tx = f.x * 0.3; ty = f.y * 0.2; }
      const want = Math.atan2(ty - f.y, tx - f.x), da = Math.atan2(Math.sin(want - f.a), Math.cos(want - f.a)), rate = Math.max(-1, Math.min(1, da * 1.6)) * (1.1 + 3 * Math.max(0, f.scare)); f.turn += (rate - f.turn) * (1 - Math.exp(-dt * 5)); f.a += f.turn * dt; f.v += (sp - f.v) * (1 - Math.exp(-dt * 4)); f.x += Math.cos(f.a) * f.v * dt; f.y += Math.sin(f.a) * f.v * dt; f.ph2 = (f.ph2 || f.seed) + dt * (3.5 + f.v * 32); f.bend.value.set(f.ph2, -f.turn * 0.55, 0);
      f.m.position.set(f.x, f.y, f.z + 0.015 * Math.sin(t * 0.6 + f.seed) - 0.03 * Math.max(0, f.scare)); f.m.rotation.z = f.a + Math.sin(f.ph2) * 0.05; f.m.rotation.x = f.turn * 0.12;
    }
    this.sparks.update(dt); const msg = this.party > 0 ? 'The garden is in bloom' : this.opened ? `${this.opened} of 6 open` : players.length ? 'Touch each lotus to open it' : 'Step in'; this.text.set(msg); this.text.fade(this.party > 0 || this.opened > 0 || t < 14 || !players.length, dt);
  }
  // Where the demonstration person should go next.
  demo(q, t) { if (this.party > 0) { q.goal = [0, -0.35]; q.wantCrouch = false; return; } if (this.wait > t) return; const d = Math.hypot(q.goal[0] - q.pos[0], q.goal[1] - q.pos[1]); if (d < 0.05 || !this.leg) { if (this.leg === 'stone') { this.leg = 'lotus'; const l = this.lotus.filter((o) => !o.want).sort((a, b) => Math.hypot(a.x - q.pos[0], a.y - q.pos[1]) - Math.hypot(b.x - q.pos[0], b.y - q.pos[1]))[0]; if (l) q.goal = [l.x, l.y - 0.05]; this.wait = t + 0.3; } else { this.leg = 'stone'; const s = this.steps[Math.floor(Math.random() * 6)].position; q.goal = [s.x, s.y - 0.04]; this.wait = t + (Math.random() < 0.4 ? 3.2 : 0.4); } } }
}
