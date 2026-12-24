// Canyon run: three stone lanes over a deep gorge, coming towards you. Step to another lane to
// pass a boulder, jump the log, gather crystals. Three knocks end the run.
import * as THREE from 'three';
import { baked, FloorText, Sparks, glowTexture } from '../assets.js';
import { sound } from '../sound.js';
const LANE = 0.62, START = 1.75;
const frag = `
uniform float run, hurt; varying vec2 vUv;
void main(){
  vec3 P=pointAt(vUv), col=texture2D(tCol,vUv).rgb; float d=clamp(-P.z/2.6,0.,1.); vec2 q=vec2(P.x,P.y+run);
  col*=mix(1.12,.62,d); // the gorge falls into shade
  float river=smoothstep(-2.44,-2.52,P.z); if(river>0.){ float f=fbm(q*vec2(5.,1.6)+vec2(0.,time*.9)); vec3 w=mix(vec3(.01,.17,.2),vec3(.5,.82,.8),smoothstep(.46,.74,f)); col=mix(col,w,river*.92); }
  float m=smoothstep(.45,1.,d)*(.35+.75*fbm(q*1.7+vec2(time*.05,time*.03))); col=mix(col,vec3(.42,.62,.7)*.6,clamp(m,0.,.38));
  float e=max(abs(vUv.x-.5),abs(vUv.y-.5))*2.; col=mix(col,vec3(.9,.13,.05),hurt*smoothstep(.55,1.,e)*.8);
  gl_FragColor=vec4(col,1.);
}`;
export class Canyon {
  constructor(a, random = Math.random) {
    this.name = 'Canyon run'; this.frag = frag; this.clear = 0x04090c; this.rnd = random; const s = (this.scene = new THREE.Scene()), P = a.parts; this.P = P; this.tile = a.info.tile; this.tiles = [0, 1, 2, 3].map(() => { const g = new THREE.Group(); g.add(new THREE.Mesh(P.gorge.geometry, (this.mg ||= baked(P.gorge, { side: THREE.DoubleSide }))), new THREE.Mesh(P.path.geometry, (this.mp ||= baked(P.path)))); s.add(g); return g; });
    this.mats = { hurdle: baked(P.hurdle), boulder: baked(P.boulder), crystal: baked(P.crystal) }; this.mats.crystal.color.setRGB(1.5, 1.5, 1.5); this.things = []; this.pool = { hurdle: [], boulder: [], crystal: [] };
    this.shade = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }); this.halo = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x39d8ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    this.uniforms = { run: { value: 0 }, hurt: { value: 0 } }; this.sparks = new Sparks(); s.add(this.sparks);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.185, 64, 1), new THREE.MeshBasicMaterial({ color: 0xfff1d0, transparent: true, depthTest: false })); ring.renderOrder = 49; this.ring = ring; this.fill = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.2, 64, 1, 0, 0.001), new THREE.MeshBasicMaterial({ color: 0x54e0ff, transparent: true, depthTest: false })); this.fill.renderOrder = 50; s.add(ring, this.fill);
    this.big = new FloorText(0.115, '#fff6e2'); this.big.position.set(0, 0.28, 0.02); this.score = new FloorText(0.085, '#fff6e2'); this.score.position.set(0, -0.86, 0.02); s.add(this.big, this.score); this.dist = 0; this.scroll = 0; this.reset();
  }
  reset() { for (const o of this.things) this.stow(o); this.things = []; this.phase = 'ready'; this.hold = 0; this.lives = 3; this.gems = 0; this.dist = 0; this.speed = 0.35; this.next = 2; this.t = 0; this.clock = 0; this.home = [0, -0.45]; }
  stow(o) { o.m.visible = false; this.pool[o.type].push(o.m); }
  put(type, lane, y) {
    let m = this.pool[type].pop(); if (!m) { m = new THREE.Group(); const b = new THREE.Mesh(this.P[type].geometry, this.mats[type]); m.add(b); m.b = b; if (type !== 'hurdle') { const g = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), type === 'crystal' ? this.halo : this.shade); g.scale.setScalar(type === 'crystal' ? 0.5 : 0.62); g.position.z = 0.006; m.add(g); } else { const g = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.34), this.shade); g.position.z = 0.006; m.add(g); } this.scene.add(m); }
    m.visible = true; m.scale.setScalar(1); if (type === 'crystal') m.b.scale.setScalar(0.72); m.position.set(type === 'hurdle' ? 0 : lane * LANE, y, 0); this.things.push({ type, lane, m, y, done: false, spin: this.rnd() * 6 });
  }
  // The next piece of course. There is always at least one clean way through.
  course() { const r = this.rnd(), hard = Math.min(1, this.dist / 60), L = [-1, 0, 1], pick = () => L[Math.floor(this.rnd() * 3)], y = START; if (r < 0.32) this.put('hurdle', 0, y); else if (r < 0.75) { const free = pick(); for (const l of L) if (l !== free && (this.rnd() < 0.55 + 0.45 * hard || l === (free + 2) % 3 - 1)) this.put('boulder', l, y); this.put('crystal', free, y + 0.1); } else { const l = pick(); for (let i = 0; i < 3; i++) this.put('crystal', l, y + i * 0.42); this.next += 0.7; } this.next += 1.9 - 0.45 * hard + this.rnd() * 0.5; }
  update(dt, players, events) {
    this.clock += dt; const t = this.clock, p = players[0]; for (const e of events) { if (e.type === 'jump') { sound.whoosh(); } if (e.type === 'step' || e.type === 'land') this.sparks.burst([e.x, e.y, 0.01], '#d8b98a', e.type === 'land' ? 14 : 3, 0.25, 0.2, -0.6); }
    let want = 0; if (this.phase === 'ready') { want = 0.25; const on = p && p.state === 'stand' && Math.hypot(p.pos.x - this.home[0], p.pos.y + 0.1 - this.home[1]) < 0.32; this.hold = Math.max(0, this.hold + (on ? dt / 1.4 : -dt * 2)); if (this.hold >= 1) { this.phase = 'run'; this.t = 0; this.next = 1.2; sound.bell(5); } }
    else if (this.phase === 'run') { this.t += dt; want = Math.min(1.75, 0.95 + this.t * 0.013) * (this.slow > t ? 0.45 : 1); this.dist += this.speed * dt; this.next -= dt * (this.speed / 0.95); if (this.next <= 0) this.course(); if (!p) { this.away = (this.away || 0) + dt; if (this.away > 4) this.reset(); } else this.away = 0; }
    else { want = 0; if (t > this.until) { const { dist, gems } = this; this.reset(); this.last = { dist, gems }; } }
    this.speed += (want - this.speed) * (1 - Math.exp(-dt * 2.5)); const v = this.speed * dt; this.scroll = (this.scroll + v) % (this.tile * 1000); this.uniforms.run.value = this.scroll; const off = this.scroll % this.tile; this.tiles.forEach((g, i) => (g.position.y = (i - 1) * this.tile - off));
    for (const o of this.things) {
      o.y -= v; o.m.position.y = o.y; if (o.type === 'crystal') { o.m.b.rotation.z = o.spin + t * 1.4; o.m.b.position.z = 0.03 + 0.02 * Math.sin(t * 3 + o.spin); } if (o.type === 'boulder') o.m.b.rotation.x = 0;
      if (this.phase !== 'run' || !p || o.done) continue; const line = p.pos.y + 0.06, gap = o.y - line, side = Math.abs(p.pos.x - o.lane * LANE);
      if (o.type === 'crystal') { if (Math.abs(gap) < 0.2 && side < 0.32) { o.done = true; this.gems++; sound.crystal(this.gems); this.sparks.burst([o.m.position.x, o.y, 0.12], '#6fe6ff', 26, 0.55, 0.7); o.m.visible = false; } }
      else if (gap < 0.04 && gap > -0.2) { const hit = o.type === 'hurdle' ? p.state !== 'jump' && !(p.airAt && t - p.airAt < 0.12) : side < 0.27; o.done = true; if (hit) { this.lives--; this.uniforms.hurt.value = 1; this.slow = t + 0.9; sound.thud(); this.sparks.burst([p.pos.x, o.y, 0.05], '#ffb070', 34, 0.8, 0.6); if (this.lives <= 0) { this.phase = 'over'; this.until = t + 5; sound.tone(330, 0.9, 'triangle', 0.2, 110); } } else if (o.type === 'hurdle') sound.bell(6); }
    }
    this.things = this.things.filter((o) => { if (o.y > -1.9) return true; this.stow(o); return false; }); this.uniforms.hurt.value *= Math.exp(-dt * 3.2);
    const rdy = this.phase === 'ready'; this.ring.visible = this.fill.visible = rdy; if (rdy) { this.ring.position.set(...this.home, 0.012); this.fill.position.set(...this.home, 0.013); const k = 1 + 0.05 * Math.sin(t * 3); this.ring.scale.setScalar(k); this.fill.scale.setScalar(k); const n = Math.round(this.hold * 64); if (n !== this.n) { this.n = n; this.fill.geometry.dispose(); this.fill.geometry = new THREE.RingGeometry(0.17, 0.2, 64, 1, Math.PI / 2, -this.hold * 6.2832 - 0.001); this.fill.material.side = THREE.DoubleSide; } }
    this.big.set(rdy ? (this.last ? `${Math.round(this.last.dist)} m, ${this.last.gems} crystals` : 'Stand in the ring') : this.phase === 'over' ? `${Math.round(this.dist)} metres` : this.t < 1.4 ? 'Run!' : ''); this.big.fade(rdy || this.phase === 'over' || this.t < 1.2, dt); this.score.set(rdy ? 'Stand in the ring to start' : `${Math.round(this.dist)} m    ${'●'.repeat(Math.max(0, this.lives))}${'○'.repeat(3 - Math.max(0, this.lives))}    ${this.gems}`); this.score.fade(this.phase !== 'ready' || !!this.last, dt); this.sparks.update(dt);
  }
  demo(q) {
    if (this.phase !== 'run') { q.goal = [0, -0.52]; return; } const line = q.pos[1], v = Math.max(0.3, this.speed), soon = this.things.filter((o) => !o.done && o.y > line - 0.05 && (o.y - line) / v < 1.5), lane = Math.round(q.pos[0] / LANE), rocks = soon.filter((o) => o.type === 'boulder').map((o) => o.lane), gem = soon.filter((o) => o.type === 'crystal').sort((a, b) => a.y - b.y)[0], ok = [-1, 0, 1].filter((l) => !rocks.includes(l)); let to = rocks.includes(lane) || (gem && ok.includes(gem.lane)) ? (gem && ok.includes(gem.lane) ? gem.lane : ok.sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane))[0]) : Math.round((q.goal[0] || 0) / LANE); q.goal = [to * LANE, -0.52];
    const bar = soon.find((o) => o.type === 'hurdle'); if (bar && (bar.y - line - 0.04) / v < 0.42 && q.jumpT < 0) q.jump();
  }
}
