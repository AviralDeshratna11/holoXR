// Canyon trail: three stone lanes over a deep gorge, coming towards you. Step to another lane to pass
// the rocks and gather crystals: side-stepping and weight shift. Lanes are as wide as the patient
// can comfortably step; speed follows the level; hurdles to jump only if the therapist allows it.
// Runs are timed sets with a rest between, and a knock only slows the trail down.
import * as THREE from 'three';
import { baked, FloorText, Sparks, glowTexture } from '../assets.js';
import { sound } from '../sound.js';
import { Rehab } from '../rehab/session.js';
import { paceScale } from '../rehab/profile.js';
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
    this.name = 'Canyon trail'; this.frag = frag; this.clear = 0x04090c; this.rnd = random; const s = (this.scene = new THREE.Scene()), P = a.parts; this.P = P; this.tile = a.info.tile; this.tiles = [0, 1, 2, 3].map(() => { const g = new THREE.Group(); g.add(new THREE.Mesh(P.gorge.geometry, (this.mg ||= baked(P.gorge, { side: THREE.DoubleSide }))), new THREE.Mesh(P.path.geometry, (this.mp ||= baked(P.path)))); s.add(g); return g; });
    this.mats = { hurdle: baked(P.hurdle), boulder: baked(P.boulder), crystal: baked(P.crystal) }; this.mats.crystal.color.setRGB(1.5, 1.5, 1.5); this.things = []; this.pool = { hurdle: [], boulder: [], crystal: [] };
    this.shade = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }); this.halo = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x39d8ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    this.uniforms = { run: { value: 0 }, hurt: { value: 0 } }; this.sparks = new Sparks(); s.add(this.sparks);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.185, 64, 1), new THREE.MeshBasicMaterial({ color: 0xfff1d0, transparent: true, depthTest: false })); ring.renderOrder = 49; this.ring = ring; this.fill = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.2, 64, 1, 0, 0.001), new THREE.MeshBasicMaterial({ color: 0x54e0ff, transparent: true, depthTest: false, side: THREE.DoubleSide })); this.fill.renderOrder = 50; s.add(ring, this.fill);
    this.big = new FloorText(0.115, '#fff6e2'); this.big.position.set(0, 0.28, 0.02); this.score = new FloorText(0.085, '#fff6e2'); this.score.position.set(0, -0.86, 0.02); s.add(this.big, this.score); this.dist = 0; this.scroll = 0; this.rows = 0;
    this.rehab = new Rehab(); this.reset();
  }
  // Lane spacing follows the patient: a side step no longer than their comfortable reach.
  get lane() { return Math.min(LANE, Math.max(0.32, this.rehab.profile.reach * 0.9)); }
  get runLength() { return 75; } // seconds in one set, then a short rest
  reset() { for (const o of this.things) this.stow(o); this.things = []; this.phase = 'ready'; this.hold = 0; this.gems = 0; this.dodged = 0; this.knocks = 0; this.dist = 0; this.speed = 0.35; this.next = 2; this.t = 0; this.clock = 0; this.home = [0, -0.45]; }
  stow(o) { o.m.visible = false; this.pool[o.type].push(o.m); }
  put(type, lane, y, row) {
    let m = this.pool[type].pop(); if (!m) { m = new THREE.Group(); const b = new THREE.Mesh(this.P[type].geometry, this.mats[type]); m.add(b); m.b = b; if (type !== 'hurdle') { const g = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), type === 'crystal' ? this.halo : this.shade); g.scale.setScalar(type === 'crystal' ? 0.5 : 0.62); g.position.z = 0.006; m.add(g); } else { const g = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.34), this.shade); g.position.z = 0.006; m.add(g); } this.scene.add(m); }
    const k = this.lane / LANE; m.visible = true; m.scale.setScalar(type === 'boulder' ? Math.max(0.7, k) : 1); if (type === 'hurdle') m.scale.x = k; if (type === 'crystal') m.b.scale.setScalar(0.72); m.position.set(type === 'hurdle' ? 0 : lane * this.lane, y, 0); this.things.push({ type, lane, m, y, done: false, spin: this.rnd() * 6, row });
  }
  // The next piece of course. There is always a clean way through, and the weaker side gets it more often.
  course(p) {
    const P = this.rehab.profile, t = this.rehab.level.t, r = this.rnd(), L = [-1, 0, 1], y = START, at = p ? Math.max(-1, Math.min(1, Math.round(p.pos.x / this.lane))) : 0;
    const w = (l) => (P.side === 'left' && l < at) || (P.side === 'right' && l > at) ? 2.2 : 1, pickFree = () => { const s = L.map((l) => ({ l, k: this.rnd() ** (1 / w(l)) })).sort((a, b) => b.k - a.k); return s[0].l; };
    if (P.jumps && r < 0.22) this.put('hurdle', 0, y, { kind: 'jump', side: 'centre' });
    else if (r < 0.78) { const free = pickFree(), row = { kind: 'dodge', side: free < at ? 'left' : free > at ? 'right' : 'centre', free }; for (const l of L) if (l !== free && (l === at || this.rnd() < 0.35 + 0.6 * t)) this.put('boulder', l, y, row); this.put('crystal', free, y + 0.1); }
    else { const l = pickFree(); for (let i = 0; i < 3; i++) this.put('crystal', l, y + i * 0.42); this.next += 0.7; }
    this.next += (2.6 - 1.1 * t) / paceScale(P) + this.rnd() * 0.5;
  }
  update(dt, players, events) {
    this.clock += dt; const t = this.clock, p = players[0], paused = this.rehab.paused, P = this.rehab.profile, lv = this.rehab.level.t;
    for (const e of events) { if (e.type === 'jump') { sound.whoosh(); } if (e.type === 'step' || e.type === 'land') this.sparks.burst([e.x, e.y, 0.01], '#d8b98a', e.type === 'land' ? 14 : 3, 0.25, 0.2, -0.6); }
    const k = this.lane / LANE; for (const g of this.tiles) g.scale.x = k;
    let want = 0; if (this.phase === 'ready') { want = 0.25; const on = !paused && p && p.state === 'stand' && Math.hypot(p.pos.x - this.home[0], p.pos.y + 0.1 - this.home[1]) < 0.32; this.hold = Math.max(0, this.hold + (on ? dt / 1.4 : -dt * 2)); if (this.hold >= 1) { this.phase = 'run'; this.t = 0; this.next = 1.2; this.gems = this.dodged = this.knocks = 0; this.dist = 0; sound.bell(5); } }
    else if (this.phase === 'run') {
      if (paused) want = 0; else { this.t += dt; want = (0.45 + 0.75 * lv) * paceScale(P) * (this.slow > t ? 0.45 : 1); this.dist += this.speed * dt; this.next -= dt * (this.speed / 0.95); if (this.next <= 0 && this.t < this.runLength - 3) this.course(p); }
      if (!p) { this.away = (this.away || 0) + dt; if (this.away > 6) this.reset(); } else this.away = 0;
      if (this.t >= this.runLength && !this.things.some((o) => !o.done && o.type !== 'crystal')) { this.phase = 'over'; this.until = t + 6; sound.bell(4); sound.bell(7); }
    }
    else { want = 0; if (t > this.until) { const { dist, gems, dodged, knocks } = this; this.reset(); this.last = { dist, gems, dodged, knocks }; } }
    this.speed += (want - this.speed) * (1 - Math.exp(-dt * 2.5)); const v = this.speed * dt; this.scroll = (this.scroll + v) % (this.tile * 1000); this.uniforms.run.value = this.scroll; const off = this.scroll % this.tile; this.tiles.forEach((g, i) => (g.position.y = (i - 1) * this.tile - off));
    const seen = new Set();
    for (const o of this.things) {
      o.y -= v; o.m.position.y = o.y; if (o.type === 'crystal') { o.m.b.rotation.z = o.spin + t * 1.4; o.m.b.position.z = 0.03 + 0.02 * Math.sin(t * 3 + o.spin); }
      if (this.phase !== 'run' || !p || o.done) continue; const line = p.pos.y + 0.06, gap = o.y - line, side = Math.abs(p.pos.x - o.lane * this.lane);
      if (o.type === 'crystal') { if (Math.abs(gap) < 0.2 && side < 0.32 * Math.max(0.7, k)) { o.done = true; this.gems++; sound.crystal(this.gems); this.sparks.burst([o.m.position.x, o.y, 0.12], '#6fe6ff', 26, 0.55, 0.7); o.m.visible = false; } }
      else if (gap < 0.04 && gap > -0.2) {
        const hit = o.type === 'hurdle' ? p.state !== 'jump' && !(p.airAt && t - p.airAt < 0.12) : side < 0.27 * Math.max(0.7, k); o.done = true;
        if (hit) { o.row.hit = true; this.uniforms.hurt.value = 0.6; this.slow = t + 1.2; sound.thud(); this.sparks.burst([p.pos.x, o.y, 0.05], '#ffb070', 20, 0.6, 0.5); } else if (o.type === 'hurdle') sound.bell(6);
        seen.add(o.row);
      }
    }
    // One repetition per row of rocks or hurdle, once every piece of it has passed the player.
    for (const row of seen) if (!row.counted && !this.things.some((o) => o.row === row && !o.done)) { row.counted = true; if (row.hit) this.knocks++; else this.dodged++; this.rehab.trial({ task: row.kind, ok: !row.hit, side: row.side, rt: null, dist: row.side === 'centre' ? 0 : this.lane, speed: +this.speed.toFixed(2) }); }
    this.things = this.things.filter((o) => { if (o.y > -1.9) return true; this.stow(o); return false; }); this.uniforms.hurt.value *= Math.exp(-dt * 3.2);
    const rdy = this.phase === 'ready'; this.ring.visible = this.fill.visible = rdy && !paused; if (rdy) { this.ring.position.set(...this.home, 0.012); this.fill.position.set(...this.home, 0.013); const s = 1 + 0.05 * Math.sin(t * 3); this.ring.scale.setScalar(s); this.fill.scale.setScalar(s); const n = Math.round(this.hold * 64); if (n !== this.n) { this.n = n; this.fill.geometry.dispose(); this.fill.geometry = new THREE.RingGeometry(0.17, 0.2, 64, 1, Math.PI / 2, -this.hold * 6.2832 - 0.001); } }
    const left = Math.max(0, Math.ceil(this.runLength - this.t)), L = this.last;
    this.big.set(paused ? '' : rdy ? (L ? `${L.dodged} passed, ${L.gems} crystals` : 'Stand in the ring') : this.phase === 'over' ? 'Well done! Rest a moment' : this.t < 1.4 ? 'Step side to side' : this.slow > t ? 'Easy does it' : '');
    this.big.fade(!paused && (rdy || this.phase === 'over' || this.t < 1.2 || this.slow > t), dt);
    this.score.set(rdy ? 'Stand in the ring to start' : `${left} s    ${this.dodged} passed    ${this.gems} crystals`); this.score.fade(!paused && (this.phase !== 'ready' || !!L), dt); this.sparks.update(dt);
  }
  demo(q) {
    const ln = this.lane;
    if (this.phase !== 'run') { q.goal = [0, -0.52]; return; } const line = q.pos[1], v = Math.max(0.3, this.speed), soon = this.things.filter((o) => !o.done && o.y > line - 0.05 && (o.y - line) / v < 1.5), lane = Math.round(q.pos[0] / ln), rocks = soon.filter((o) => o.type === 'boulder').map((o) => o.lane), gem = soon.filter((o) => o.type === 'crystal').sort((a, b) => a.y - b.y)[0], ok = [-1, 0, 1].filter((l) => !rocks.includes(l)); const to = rocks.includes(lane) || (gem && ok.includes(gem.lane)) ? (gem && ok.includes(gem.lane) ? gem.lane : ok.sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane))[0]) : Math.round((q.goal[0] || 0) / ln); q.goal = [to * ln, -0.52];
    const bar = soon.find((o) => o.type === 'hurdle'); if (bar && (bar.y - line - 0.04) / v < 0.42 && q.jumpT < 0) q.jump();
  }
}
