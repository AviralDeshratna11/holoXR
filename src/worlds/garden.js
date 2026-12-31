// Lotus reach: a koi pond under the floor for stepping practice. The patient stands on a stone, a
// flower rises at a reach the therapist set, they step onto it with one foot and come back. Every
// fifth reach is a balance hold: stand still and the fish gather. Reach grows with the level.
import * as THREE from 'three';
import { baked, FloorText, Sparks, glowTexture } from '../assets.js';
import { sound } from '../sound.js';
import { Rehab } from '../rehab/session.js';
import { paceScale } from '../rehab/profile.js';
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

// Directions on the floor, in degrees: 0 is to the patient's right, 90 straight ahead.
const AHEAD = [0, 45, 90, 135, 180], BEHIND = [225, 270, 315];
const HOME = [0, -0.45]; // the stone the patient returns to between reaches
const DECOR = [[-1.0, 0.18], [-0.62, 0.47], [0.62, 0.47], [1.0, 0.18], [0.0, 0.52]]; // the other stones, out of the way
const SHORE = [[-0.95, 0.36], [-0.5, 0.5], [0.5, 0.5], [0.95, 0.36], [-0.86, -0.3], [0.86, -0.3]]; // where opened lotus drift to
const sideOf = (dx) => (dx < -0.05 ? 'left' : dx > 0.05 ? 'right' : 'centre');

export class Garden {
  constructor(a) {
    this.name = 'Lotus reach'; this.frag = frag; this.clear = 0x020605; const s = (this.scene = new THREE.Scene()), P = a.parts; this.mesh = (n, o) => new THREE.Mesh(P[n].geometry, baked(P[n], o));
    s.add(this.mesh('garden'));
    // Stepping stones: one is home, the rest sit near the far rim where they do not block a reach.
    this.steps = [0, 1, 2, 3, 4, 5].map((i) => { const m = this.mesh(`step_${i}`), at = P[`step_${i}`].at, spot = i === 2 ? HOME : DECOR[i < 2 ? i : i - 1]; m.position.set(spot[0], spot[1], at[2]); m.home = m.position.z; m.push = 0; m.lit = 0; s.add(m); return m; });
    this.homeStone = this.steps[2];
    // Lotus: a pad, two rings of petals that swing open, and the golden heart.
    this.lotus = LOTUS.map(([x, y, k], i) => {
      const g = new THREE.Group(), pad = this.mesh(`lily_${k}`, { side: THREE.DoubleSide }); g.position.set(x, y, WATER + 0.006); pad.rotation.z = i * 1.9; g.add(pad); const f = new THREE.Group(); f.position.set(-0.03, 0.02, 0.012); f.scale.setScalar(1.15); g.add(f);
      const petals = new THREE.InstancedMesh(P.petal.geometry, baked(P.petal, { side: THREE.DoubleSide }), 21); petals.frustumCulled = false; f.add(petals); f.add(this.mesh('heart')); const tint = new THREE.Color(); for (let q = 0; q < 21; q++) petals.setColorAt(q, tint.setHSL(0.94, 0.35, 0.78 + 0.16 * (q % 3) / 2)); s.add(g);
      return { g, f, petals, x, y, tx: x, ty: y, open: 0, want: 0, rise: 0, show: 0, ph: i, state: 'hidden' };
    });
    // A soft light under the flower to step on, so it stands out for tired or low-vision eyes.
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffd6a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); this.halo.renderOrder = 4; s.add(this.halo);
    this.homeRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.225, 64), new THREE.MeshBasicMaterial({ color: 0xfff1d0, transparent: true, opacity: 0, depthTest: false })); this.homeRing.position.set(...HOME, 0.012); this.homeRing.renderOrder = 49; s.add(this.homeRing);
    // Seven fish. The bend that swims them forward is done on the graphics card.
    this.fish = Array.from({ length: 7 }, (_, i) => {
      const p = P[`koi_${i % 3}`], bend = { value: new THREE.Vector3() }, mat = baked(p, { side: THREE.DoubleSide }); mat.onBeforeCompile = (sh) => { sh.uniforms.bend = bend; sh.vertexShader = 'uniform vec3 bend;\n' + sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed=position; float k=(.17-position.x)/.34; float w=sin(bend.x-k*3.4)*(.004+.034*k*k)+bend.y*k*k*.09; transformed.y+=w;`); }; mat.customProgramCacheKey = () => 'koi';
      const m = new THREE.Mesh(p.geometry, mat); m.scale.setScalar([0.95, 1.05, 0.9, 0.7, 0.82, 0.62, 0.75][i]); m.rotation.order = 'ZYX'; s.add(m); const an = i * 0.9; return { m, bend, x: 0.7 * Math.cos(an), y: 0.3 * Math.sin(an), z: -0.12 - 0.03 * (i % 4), a: an + 1.6, v: 0.12, ph: i, scare: 0, seed: i * 7.3, turn: 0 };
    });
    this.h0 = new Float32Array(NX * NY); this.h1 = new Float32Array(NX * NY); this.buf = new Uint16Array(NX * NY * 4); this.tex = new THREE.DataTexture(this.buf, NX, NY, THREE.RGBAFormat, THREE.HalfFloatType); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.uniforms = { tWave: { value: this.tex }, glow: { value: 0 } };
    this.text = new FloorText(0.085, '#f4efe2'); this.text.position.set(0, -0.86, 0.02); s.add(this.text); this.sparks = new Sparks(); s.add(this.sparks);
    this.rehab = new Rehab(); this.reset();
  }
  reset() {
    this.opened = 0; this.party = 0; this.time = 0; this.acc = 0; this.phase = 'wait'; this.hold = 0; this.reaches = 0; this.target = null; this.lastDir = null; this.sway = null; this.note = ''; this.noteT = 0;
    for (const l of this.lotus) Object.assign(l, { want: 0, open: 0, rise: 0, state: 'hidden' });
  }
  splash(x, y, power = 1, r = 0.07) { const cx = (x / W + 0.5) * NX, cy = (y / H + 0.5) * NY, R = (r / W) * NX * 2; for (let j = Math.max(1, Math.floor(cy - R)); j < Math.min(NY - 1, cy + R); j++) for (let i = Math.max(1, Math.floor(cx - R)); i < Math.min(NX - 1, cx + R); i++) { const d = Math.hypot(i - cx, j - cy) / R; if (d < 1) this.h1[j * NX + i] -= 0.011 * power * (Math.cos(d * Math.PI) + 0.35); } }
  waves(dt) {
    this.acc = Math.min(this.acc + dt, 0.05); while (this.acc > 0) { this.acc -= 1 / 90; const { h0, h1 } = this, c = 0.23; for (let j = 1; j < NY - 1; j++) for (let i = 1, k = j * NX + 1; i < NX - 1; i++, k++) h0[k] = (2 * h1[k] - h0[k] + c * (h1[k - 1] + h1[k + 1] + h1[k - NX] + h1[k + NX] - 4 * h1[k])) * 0.991; this.h0 = h1; this.h1 = h0; }
    const h = this.h1, b = this.buf, F = THREE.DataUtils.toHalfFloat, kx = NX / W / 2, ky = NY / H / 2; for (let j = 1; j < NY - 1; j++) for (let i = 1, k = j * NX + 1; i < NX - 1; i++, k++) { b[k * 4] = F((h[k + 1] - h[k - 1]) * kx); b[k * 4 + 1] = F((h[k + NX] - h[k - NX]) * ky); } this.tex.needsUpdate = true;
  }
  onStone(x, y) { return this.steps.findIndex((s) => Math.hypot(s.position.x - x, s.position.y - y) < 0.2); }
  atHome(p) { return p && p.state !== 'jump' && Math.hypot(p.pos.x - HOME[0], p.pos.y - HOME[1]) < 0.26; }
  // Exercise settings from the profile and the current level (0..1).
  get rules() { const P = this.rehab.profile, t = this.rehab.level.t, k = paceScale(P); return { dist: P.reach * (0.5 + 0.55 * t), tol: 0.2 - 0.08 * t, limit: (7.5 - 3.5 * t) / k, hold: P.hold + 2 * t, steady: 0.03 - 0.014 * t }; }
  // The next flower: a direction the profile allows, favouring the weaker side, inside the pond.
  pickTarget() {
    const P = this.rehab.profile, R = this.rules, dirs = P.backward ? [...AHEAD, ...BEHIND] : AHEAD, lot = this.lotus.find((l) => l.state === 'hidden'); if (!lot) return null;
    const weight = (a) => { const s = sideOf(Math.cos((a * Math.PI) / 180)); return (a === this.lastDir ? 0.2 : 1) * (P.side !== 'none' && s === P.side ? 2.2 : 1); };
    const order = dirs.map((a) => ({ a, k: Math.random() ** (1 / weight(a)) })).sort((x, y) => y.k - x.k);
    for (const { a } of order) for (const shrink of [1, 0.85, 0.7]) {
      const r = R.dist * shrink, x = HOME[0] + r * Math.cos((a * Math.PI) / 180), y = HOME[1] + r * Math.sin((a * Math.PI) / 180);
      const clear = inPond(x, y, 0.9) && Math.abs(x) < 1.45 && y > -0.92 && y < 0.9 && DECOR.every(([u, v]) => Math.hypot(u - x, v - y) > 0.25) && this.lotus.every((l) => l.state !== 'open' || Math.hypot(l.x - x, l.y - y) > 0.22);
      if (clear) { this.lastDir = a; Object.assign(lot, { x, y, tx: x, ty: y, want: 0, open: 0, rise: 0, state: 'target' }); return { lot, x, y, a, r, shown: this.time, side: sideOf(x - HOME[0]) }; }
    }
    return null;
  }
  say(text, secs = 1.6) { this.note = text; this.noteT = secs; }
  update(dt, players, events) {
    this.time += dt; const t = this.time, feet = players.flatMap((p) => p.contacts.filter((c) => c.active)), p = players[0], paused = this.rehab.paused;
    for (const e of events) {
      if (e.type === 'step' || e.type === 'land') {
        const big = e.type === 'land' ? 2.4 : 1, st = this.onStone(e.x, e.y); for (const f of this.fish) if (Math.hypot(f.x - e.x, f.y - e.y) < 0.45 * big) { f.scare = 1; f.from = [e.x, e.y]; }
        if (st >= 0 && e.type === 'step') { this.steps[st].push = 1; this.splash(this.steps[st].position.x, this.steps[st].position.y, 0.7, 0.2); } else if (inPond(e.x, e.y, 1.1)) { this.splash(e.x, e.y, 1.5 * big, 0.075 * Math.sqrt(big)); sound.drop(); }
      }
    }
    this.exercise(dt, p, events, feet, paused);
    for (const q of players) for (const c of q.contacts) if (!c.active && inPond(c.x, c.y) && Math.random() < 0.2) this.splash(c.x, c.y, 0.18, 0.05); // drips from a lifted foot
    if (Math.random() < dt * 0.5) this.splash((Math.random() - 0.5) * 2, (Math.random() - 0.5), 0.25, 0.03); this.waves(dt);
    if (this.party > 0) { this.party -= dt; if (Math.random() < dt * 7) { const l = this.lotus[Math.floor(Math.random() * 6)]; this.sparks.burst([l.x, l.y, 0.06], Math.random() < 0.5 ? '#ffd9a0' : '#ffb0c8', 9, 0.3, 0.9, -0.35); } if (this.party <= 0) { this.opened = 0; for (const l of this.lotus) if (l.state === 'open') l.state = 'sink'; } }
    this.uniforms.glow.value += ((this.party > 0 ? 1 : 0) - this.uniforms.glow.value) * dt * 2;
    for (const s of this.steps) { const on = feet.some((f) => Math.hypot(s.position.x - f.x, s.position.y - f.y) < 0.19); s.push *= Math.exp(-dt * 5); s.lit += ((on ? 1 : 0) - s.lit) * (1 - Math.exp(-dt * 7)); s.position.z = s.home - 0.018 * Math.sin(Math.min(1, s.push) * Math.PI) - 0.006 * s.lit; s.material.color.setRGB(1 + 0.45 * s.lit, 1 + 0.4 * s.lit, 1 + 0.25 * s.lit); }
    this.animateLotus(dt, t); this.swim(dt, t, players); this.sparks.update(dt);
    const want = this.phase === 'wait' || this.phase === 'back' || this.phase === 'balance'; this.homeRing.material.opacity += ((want ? 0.55 + 0.3 * Math.sin(t * 3) : 0) - this.homeRing.material.opacity) * (1 - Math.exp(-dt * 6));
    this.noteT -= dt; const msg = paused ? '' : this.party > 0 ? 'The garden is in bloom' : this.noteT > 0 ? this.note : !players.length ? 'Step onto the stone' : this.phase === 'reach' ? 'Step on the flower' : this.phase === 'balance' ? `Stand still  ${Math.max(1, Math.ceil(this.rules.hold - this.hold))}` : this.phase === 'back' ? 'Back to the stone' : 'Stand on the glowing stone';
    this.text.set(msg); this.text.fade(!!msg, dt);
  }
  // The exercise: stand on the stone, reach to a flower with one foot, come back. Every fifth time, stand still.
  exercise(dt, p, events, feet, paused) {
    if (paused || this.party > 0) return; const R = this.rules, home = this.atHome(p);
    if (this.phase === 'wait') { this.hold = home ? this.hold + dt : 0; if (this.hold > 0.8) { this.hold = 0; if (this.reaches && this.reaches % 5 === 0 && !this.balanced) { this.phase = 'balance'; this.sway = []; this.balanced = true; } else { this.target = this.pickTarget(); this.phase = this.target ? 'reach' : 'wait'; if (this.target) { sound.tone(520, 0.25, 'sine', 0.12, 700); this.balanced = false; } } } return; }
    if (this.phase === 'back') { if (home) { this.phase = 'wait'; this.hold = 0.3; } return; }
    if (this.phase === 'balance') {
      if (!home) { this.rehab.trial({ task: 'balance', ok: false, side: 'centre', sway: null, rt: null }); this.say('Try again soon'); this.phase = 'back'; return; }
      this.hold += dt; this.sway.push([p.pos.x, p.pos.y]);
      if (this.hold >= R.hold) { const n = this.sway.length, mx = this.sway.reduce((s, q) => s + q[0], 0) / n, my = this.sway.reduce((s, q) => s + q[1], 0) / n, rms = Math.sqrt(this.sway.reduce((s, q) => s + (q[0] - mx) ** 2 + (q[1] - my) ** 2, 0) / n), ok = rms < R.steady;
        this.rehab.trial({ task: 'balance', ok, side: 'centre', sway: rms, rt: null, dist: 0 }); this.say(ok ? 'Beautifully still' : 'Well done'); sound.bell(ok ? 4 : 1); this.hold = 0; this.phase = 'wait'; }
      return;
    }
    if (this.phase === 'reach') {
      const g = this.target, hit = events.find((e) => (e.type === 'step' || e.type === 'land') && Math.hypot(e.x - g.x, e.y - g.y) < R.tol) || feet.find((f) => Math.hypot(f.x - g.x, f.y - g.y) < R.tol * 0.8), age = this.time - g.shown;
      if (hit) {
        const l = g.lot, err = Math.hypot(hit.x - g.x, hit.y - g.y); l.want = 1; l.state = 'open'; const spot = SHORE[this.opened % SHORE.length]; l.tx = spot[0]; l.ty = spot[1]; this.opened++; this.reaches++;
        this.rehab.trial({ task: 'reach', ok: true, rt: age, error: err, dir: g.a, dist: g.r, side: g.side }); sound.bell(2 + (this.opened % 6)); this.sparks.burst([g.x, g.y, 0.05], '#ffc2d0', 30, 0.35, 0.75, -0.5);
        if (this.opened === 6) this.party = 7; else this.say(this.opened > 1 ? `${this.opened} of 6 open` : 'Lovely');
        this.phase = 'back'; this.target = null;
      } else if (age > R.limit) {
        g.lot.state = 'sink'; this.reaches++; this.rehab.trial({ task: 'reach', ok: false, rt: null, error: null, dir: g.a, dist: g.r, side: g.side }); sound.tone(300, 0.4, 'sine', 0.08, 240); this.say("That one's gone. Next time"); this.phase = 'back'; this.target = null;
      }
    }
  }
  animateLotus(dt, t) {
    const M = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'ZYX'), Qn = new THREE.Quaternion(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), k = 1 - Math.exp(-dt * 2.2);
    let lit = null;
    for (const l of this.lotus) {
      const up = l.state === 'target' || l.state === 'open'; l.rise += ((up ? 1 : 0) - l.rise) * (1 - Math.exp(-dt * (up ? 3 : 1.6))); if (l.state === 'sink' && l.rise < 0.02) { l.state = 'hidden'; l.want = 0; l.open = 0; }
      if (l.state === 'open') { l.x += (l.tx - l.x) * k * 0.5; l.y += (l.ty - l.y) * k * 0.5; } if (l.state === 'target') lit = l;
      l.g.visible = l.rise > 0.01; l.g.position.set(l.x, l.y, WATER + 0.006 - 0.09 * (1 - l.rise)); l.g.scale.setScalar(0.4 + 0.6 * l.rise);
      l.open += (l.want - l.open) * (1 - Math.exp(-dt * 1.7)); const o = l.open, br = 0.03 * Math.sin(t * 0.9 + l.ph); l.g.rotation.x = 0.02 * Math.sin(t * 0.8 + l.ph); l.g.rotation.y = 0.02 * Math.cos(t * 0.7 + l.ph * 2);
      for (let q = 0; q < 21; q++) { const ring = q < 9 ? 0 : q < 16 ? 1 : 2, n = [9, 7, 5][ring], a = (q / n) * 6.2832 + ring * 0.4, shut = 1.42 - ring * 0.02, wide = [0.28, 0.62, 0.95][ring], u = shut + (wide - shut) * o + br, sc = [1, 0.9, 0.72][ring]; Qn.setFromEuler(E.set(u, 0, a)); M.compose(V1.set(-Math.sin(a) * (0.006 + 0.008 * o), Math.cos(a) * (0.006 + 0.008 * o), 0.004 * ring), Qn, V2.setScalar(sc)); l.petals.setMatrixAt(q, M); } l.petals.instanceMatrix.needsUpdate = true;
    }
    const h = this.halo; h.material.opacity += ((lit ? 0.5 + 0.25 * Math.sin(t * 4) : 0) - h.material.opacity) * (1 - Math.exp(-dt * 8)); if (lit) { h.position.set(lit.x, lit.y, WATER + 0.004); h.scale.setScalar(this.rules.tol * 3.2); }
  }
  // Fish: wander, follow anyone standing still, dart away from a splash, circle in celebration.
  swim(dt, t, players) {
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
  }
  // Where the demonstration patient goes next: they play the exercise, a little slowly.
  demo(q, t) {
    if (this.party > 0 || this.phase !== 'reach') { q.goal = [HOME[0], HOME[1]]; q.wantCrouch = false; return; }
    if (this.time - this.target.shown > 0.7) q.goal = [this.target.x, this.target.y - 0.03];
  }
}
