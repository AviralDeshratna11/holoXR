// A person who walks, jumps and crouches with feet that really stay planted. Used to demonstrate
// and test the system before the projector arrives. Same joint names as the body model.
import { clamp } from './projection.js';
const S = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export class Person {
  constructor(height = 1.72) {
    const H = height; this.H = H; this.b = { thigh: 0.245 * H, shank: 0.246 * H, ankle: 0.039 * H, heel: 0.03 * H, ball: 0.075 * H, toe: 0.115 * H, hipW: 0.052 * H, trunk: 0.288 * H, shW: 0.112 * H, neck: 0.052 * H, head: 0.13 * H, upArm: 0.172 * H, foreArm: 0.157 * H };
    this.reset(0, -0.5);
  }
  reset(x, y) { this.pos = [x, y]; this.vel = [0, 0]; this.goal = [x, y]; this.face = Math.PI / 2; this.foot = { L: this.home('L', 0), R: this.home('R', 0) }; this.crouch = 0; this.wantCrouch = false; this.jumpT = -1; this.hop = 0; this.t = 0; this.last = 'R'; this.reach = null; }
  // Where a foot wants to be, a little ahead when moving. Left is to the person's own left.
  home(s, lead) { const k = s === 'L' ? 1 : -1, f = [Math.cos(this.face), Math.sin(this.face)], l = [-f[1], f[0]]; return { x: this.pos[0] + l[0] * k * 0.095 + this.vel[0] * lead, y: this.pos[1] + l[1] * k * 0.095 + this.vel[1] * lead, z: 0, a: this.face, p: 0, down: true, u: 1 }; }
  jump() { if (this.jumpT < 0) this.jumpT = 0; }
  // speed: metres a second. Returns events: step, jump, land.
  update(dt, speed = 1.3) {
    const ev = []; this.t += dt; const dx = this.goal[0] - this.pos[0], dy = this.goal[1] - this.pos[1], d = Math.hypot(dx, dy), v = Math.min(speed, d * 3.2), ax = d > 1e-4 ? (dx / d) * v : 0, ay = d > 1e-4 ? (dy / d) * v : 0, k = 1 - Math.exp(-dt * 7);
    this.vel[0] += (ax - this.vel[0]) * k; this.vel[1] += (ay - this.vel[1]) * k; this.pos[0] += this.vel[0] * dt; this.pos[1] += this.vel[1] * dt;
    // Turn part of the way towards the walking direction, but keep an eye on the projector side.
    const sp = Math.hypot(...this.vel), want = sp > 0.25 && this.vel[1] > -0.3 * sp ? Math.PI / 2 + clamp(Math.atan2(this.vel[1], this.vel[0]) - Math.PI / 2, -1.0, 1.0) : Math.PI / 2; this.face += Math.atan2(Math.sin(want - this.face), Math.cos(want - this.face)) * (1 - Math.exp(-dt * 5));
    this.crouch += ((this.wantCrouch ? 1 : 0) - this.crouch) * (1 - Math.exp(-dt * 11));
    if (this.jumpT >= 0) {
      const was = this.jumpT; this.jumpT += dt; const T0 = 0.2, T1 = 0.5; // dip, then flight
      if (was < T0 && this.jumpT >= T0) ev.push({ type: 'jump' });
      const u = (this.jumpT - T0) / T1; this.hop = u > 0 && u < 1 ? 0.3 * 4 * u * (1 - u) : 0;
      if (u >= 1) { this.jumpT = -1; this.hop = 0; ev.push({ type: 'land' }); for (const s of ['L', 'R']) { this.foot[s] = { ...this.home(s, 0.05) }; ev.push({ type: 'step', side: s, x: this.foot[s].x, y: this.foot[s].y }); } }
      else if (u > 0) for (const s of ['L', 'R']) { const h = this.home(s, 0); Object.assign(this.foot[s], { x: this.foot[s].x + (h.x - this.foot[s].x) * k * 2, y: this.foot[s].y + (h.y - this.foot[s].y) * k * 2, z: this.hop, p: -0.5 * Math.sin(Math.PI * u), down: false, u: 1 }); }
      else for (const s of ['L', 'R']) this.foot[s].down = true;
    }
    if (this.jumpT < 0) {
      const swing = ['L', 'R'].find((s) => this.foot[s].u < 1), dur = clamp(0.42 - 0.08 * sp, 0.24, 0.42);
      if (swing) { const f = this.foot[swing], h = this.home(swing, dur * 0.62); f.u = Math.min(1, f.u + dt / dur); const e = S(f.u); f.x = f.x0 + (h.x - f.x0) * e; f.y = f.y0 + (h.y - f.y0) * e; f.a = f.a0 + (h.a - f.a0) * e; f.z = 0.075 * Math.sin(Math.PI * f.u); f.p = f.u < 0.55 ? -0.65 * Math.sin((Math.PI * f.u) / 0.55) : 0.25 * Math.sin((Math.PI * (f.u - 0.55)) / 0.45); if (f.u >= 1) { f.z = 0; f.p = 0; f.down = true; ev.push({ type: 'step', side: swing, x: f.x, y: f.y }); } }
      else { const off = (s) => { const h = this.home(s, 0.12), f = this.foot[s]; return Math.hypot(h.x - f.x, h.y - f.y); }, first = this.last === 'L' ? 'R' : 'L', s = off(first) > 0.07 ? first : off(this.last) > 0.12 ? this.last : null; if (s) { const f = this.foot[s]; Object.assign(f, { u: 0, x0: f.x, y0: f.y, a0: f.a, down: false }); this.last = s; } }
    }
    return ev;
  }
  // Joint positions in the lab frame the body model uses: x = left of the room's view, y up, z forwards.
  joints() {
    const { b, foot } = this, J = {}, f = [Math.cos(this.face), Math.sin(this.face)], l = [-f[1], f[0]], sp = Math.hypot(...this.vel), dip = this.jumpT >= 0 && this.jumpT < 0.2 ? Math.sin((Math.PI * this.jumpT) / 0.2) * 0.12 : 0;
    const mid = [(foot.L.x + foot.R.x) / 2, (foot.L.y + foot.R.y) / 2], cx = this.pos[0] * 0.55 + mid[0] * 0.45, cy = this.pos[1] * 0.55 + mid[1] * 0.45, leg = b.thigh + b.shank, bend = this.crouch * 0.36 + dip; let hz = b.ankle + leg * 0.985 - bend + this.hop - 0.012 * Math.min(1, sp);
    const back = this.crouch * 0.12 + dip * 0.4, P = [cx - f[0] * back, cy - f[1] * back], ank = {};
    for (const s of ['L', 'R']) { const q = foot[s], c = [Math.cos(q.a), Math.sin(q.a)], up = q.p < 0 ? b.ball * Math.sin(-q.p) : b.heel * Math.sin(q.p); ank[s] = [q.x, q.y, q.z + b.ankle * Math.cos(q.p) + up]; q.c = c; const k = s === 'L' ? 1 : -1, hx = P[0] + l[0] * k * b.hipW, hy = P[1] + l[1] * k * b.hipW, r = Math.hypot(ank[s][0] - hx, ank[s][1] - hy); hz = Math.min(hz, ank[s][2] + Math.sqrt(Math.max(0.05, (leg * 0.998) ** 2 - r * r))); }
    const lean = 0.05 + this.crouch * 0.62 + dip * 1.6 + 0.05 * Math.min(1.5, sp), add = (p, a, u, z) => [p[0] + f[0] * a + l[0] * u, p[1] + f[1] * a + l[1] * u, p[2] + z];
    const pelvis = [P[0], P[1], hz], chest = add(pelvis, b.trunk * Math.sin(lean), 0, b.trunk * Math.cos(lean)), neck = add(chest, b.neck * Math.sin(lean * 0.6), 0, b.neck * Math.cos(lean * 0.6)), look = 0.12 + this.crouch * 0.1; J.pelvis = pelvis; J.chest = chest; J.neck = neck; J.head = add(neck, b.head * Math.sin(look), 0, b.head * Math.cos(look)); J.nose = add(neck, 0.1, 0, b.head * 0.5);
    for (const s of ['L', 'R']) {
      const k = s === 'L' ? 1 : -1, q = foot[s], hip = add(pelvis, 0, k * b.hipW, 0), A = ank[s], v = A.map((e, i) => e - hip[i]), D = Math.min(leg * 0.9999, Math.hypot(...v)), e = v.map((x) => x / Math.hypot(...v)), ca = clamp((b.thigh ** 2 + D * D - b.shank ** 2) / (2 * b.thigh * D), -1, 1), out = b.thigh * Math.sqrt(1 - ca * ca); let g = [q.c[0] + l[0] * k * 0.12, q.c[1] + l[1] * k * 0.12, 0.05]; const dt = g[0] * e[0] + g[1] * e[1] + g[2] * e[2]; g = g.map((x, i) => x - dt * e[i]); const gl = Math.hypot(...g);
      J['hip' + s] = hip; J['knee' + s] = hip.map((x, i) => x + e[i] * b.thigh * ca + (g[i] / gl) * out); J['ankle' + s] = A; const cp = Math.cos(q.p), spn = Math.sin(q.p), pt = (a, z) => [A[0] + q.c[0] * (a * cp - z * spn), A[1] + q.c[1] * (a * cp - z * spn), A[2] + a * spn + z * cp]; J['heel' + s] = pt(-b.heel, -b.ankle); J['ball' + s] = pt(b.ball, -b.ankle); const tz = q.p < 0 && q.z < 0.03 ? 0 : q.p; const bl = J['ball' + s]; J['toe' + s] = [bl[0] + q.c[0] * Math.cos(tz) * (b.toe - b.ball), bl[1] + q.c[1] * Math.cos(tz) * (b.toe - b.ball), bl[2] + Math.sin(tz) * (b.toe - b.ball)];
      const sh = J['shoulder' + s] = add(chest, 0, k * b.shW, -0.012), o = foot[s === 'L' ? 'R' : 'L'], sw = clamp(((o.x - q.x) * f[0] + (o.y - q.y) * f[1]) * 0.9, -0.55, 0.55) + this.crouch * 0.75 + this.hop * 2.2 + 0.05, spread = 0.13 + this.hop * 1.3, el = sw + 0.35 + this.crouch * 0.7 + 0.25 * Math.min(1, sp), E = add(sh, b.upArm * Math.sin(sw) * Math.cos(spread), k * b.upArm * Math.sin(spread), -b.upArm * Math.cos(sw) * Math.cos(spread)); J['elbow' + s] = E; J['wrist' + s] = add(E, b.foreArm * Math.sin(el), -k * 0.02, -b.foreArm * Math.cos(el));
    }
    return J;
  }
  get eye() { const J = this.joints(); return [J.head[0], J.head[1] + 0.06, J.neck[2] + 0.62 * this.b.head]; }
}
