// A walking person on a treadmill, with exact ground truth.
//
// Lab frame, metres: x = patient's left, y = up, z = the way the patient faces.
// The front camera is at +z looking back at the patient. The belt moves towards -z.
// Feet follow the belt while loaded, the pelvis height comes from the loaded leg, and
// the remaining joints are solved from that, so contact and angles always agree.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const S = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rad = Math.PI / 180, mod1 = (x) => ((x % 1) + 1) % 1;
export const SIDES = ['L', 'R'];

export const NORMAL = { speed: 1.2, height: 1.72, mass: 70, girth: 1, stiffKnee: 0, stepShift: 0, stanceShift: 0, width: 0.1, hipDrop: 4, lean: 0, painLoad: 0 };
export const PRESETS = {
  normal: { name: 'Typical walking', set: {} },
  stiff: { name: 'Stiff right knee', set: { speed: 0.8, stiffKnee: 0.75, stanceShift: 0.02 } },
  pain: { name: 'Painful right leg', set: { speed: 0.7, stepShift: -0.07, stanceShift: 0.055, painLoad: 0.12, lean: 3 } },
  drop: { name: 'Hip drop', set: { speed: 0.9, hipDrop: 10, lean: 5 } },
  wide: { name: 'Cautious, wide base', set: { speed: 0.5, width: 0.22, hipDrop: 2 } },
};

// Smooth curve through keys [[u, value], ...].
export function spline(K, u) {
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
  const [u0, a] = K[i], [u1, b] = K[i + 1], h = u1 - u0, t = clamp((u - u0) / h, 0, 1);
  const slope = (j) => { const p = K[Math.max(0, j - 1)], q = K[Math.min(K.length - 1, j + 1)]; return (q[1] - p[1]) / (q[0] - p[0]); };
  const m0 = (K[i][2] ?? slope(i)) * h, m1 = (K[i + 1][2] ?? slope(i + 1)) * h, a2 = t * t, a3 = a2 * t;
  return (2 * a3 - 3 * a2 + 1) * a + (a3 - 2 * a2 + t) * m0 + (3 * a2 - 2 * a3) * b + (a3 - a2) * m1;
}

// Foot-path shape, fitted by tools/fit_gait.mjs to typical adult joint curves.
export const SHAPE = {"mid":-0.1054,"up":21.2217,"off":-80.4249,"rise":0.6398,"pk":[0.9251,0.4177,0.0014],"y":[0.0748,-0.3061,0.028,-0.4425],"z":[0.2451,0.6574,1.081],"knee":[-13.5947,20.3844,-2.0556,-32.3722]};

export class Gait {
  constructor(p = {}) { this.set(p); this.phase = 0; }
  set(p) {
    const q = this.p = { ...NORMAL, ...this.p, ...p }, H = q.height;
    this.strideLen = 0.73 * H * Math.max(0.15, q.speed) ** 0.45 * (1 - 0.1 * q.stiffKnee - 1.2 * q.painLoad);
    this.T = this.strideLen / Math.max(0.15, q.speed);
    const duty = clamp(0.665 - 0.035 * q.speed, 0.58, 0.7);
    this.duty = { L: duty + q.stanceShift, R: duty - q.stanceShift };
    this.b = { thigh: 0.245 * H, shank: 0.246 * H, ankle: 0.039 * H, heel: 0.03 * H, ball: 0.075 * H, toe: 0.115 * H, hipW: 0.052 * H,
      trunk: 0.288 * H, shW: 0.112 * H, neck: 0.052 * H, head: 0.13 * H, upArm: 0.172 * H, foreArm: 0.157 * H };
    this.loadScale = 1; this.loadScale = 1 / this.meanLoad();
  }
  // Foot pitch in radians over the cycle: + is toes up. Stance is scaled to its duty.
  pitch(side, ph) {
    const { p } = this, d = this.duty[side], v = p.speed / 1.2, up = SHAPE.up * rad * clamp(v, 0.4, 1.15), k = side === 'R' ? p.stiffKnee : 0, off = SHAPE.off * rad * clamp(0.55 + 0.45 * v, 0.5, 1.08) * (1 - 0.45 * k), q = 1 - 0.6 * k;
    const st = (u) => up * (1 - S(0, 0.16, u)) + (off * S(SHAPE.rise, 1.06, u)) / S(SHAPE.rise, 1.06, 1);
    if (ph <= d) return st(ph / d);
    const w = 1 - d, m = (st(1) - st(0.99)) / 0.01 / d * w;
    return spline([[0, off, m], [0.14, off * SHAPE.pk[0]], [0.36, off * SHAPE.pk[1] * q], [0.58, off * SHAPE.pk[2] * q], [0.84, up * 0.95], [1, up, 0]], (ph - d) / w);
  }
  midOf(side) { return SHAPE.mid * clamp(this.p.speed / 1.2, 0.3, 1.2) + ((side === 'L' ? 1 : -1) * this.p.stepShift) / 2; }
  // Ankle and foot in the lab while the foot is on the belt.
  stanceFoot(side, ph) {
    const { b } = this, th = this.pitch(side, ph), c = Math.cos(th), s = Math.sin(th), flat = this.stanceFlat(side, ph);
    if (th >= 0) return { z: flat - b.heel + (c * b.heel - s * b.ankle), y: c * b.ankle + s * b.heel, th };
    return { z: flat + b.ball - (c * b.ball + s * b.ankle), y: c * b.ankle - s * b.ball, th, bend: 0 }; // rolls over the ball
  }
  foot(side, ph) {
    const d = this.duty[side], k1 = side === 'L' ? 1 : -1, x0 = (k1 * this.p.width) / 2;
    if (ph <= d) return { ...this.stanceFoot(side, ph), x: x0, down: true };
    const e = 1e-3, a = this.stanceFoot(side, d), a0 = this.stanceFoot(side, d - e), z = this.stanceFoot(side, 0), z1 = this.stanceFoot(side, e), w = 1 - d, u = (ph - d) / w;
    const k = side === 'R' ? this.p.stiffKnee : 0, v = clamp(this.p.speed / 1.2, 0.35, 1.2), H = this.p.height, m = (f1, f0) => ((f1 - f0) / e) * w;
    const Y = SHAPE.y.map((q, i) => (this.b.ankle + (q * H - this.b.ankle) * (0.62 + 0.38 * v) * (1 - (i < 2 ? 0.45 : 0.1) * k))), Z = SHAPE.z.map((q) => a.z + (z.z - a.z) * q), th = this.pitch(side, ph);
    let y = spline([[0, a.y, m(a.y, a0.y)], [0.15, Y[0]], [0.35, Y[1]], [0.58, Y[2]], [0.82, Y[3]], [1, z.y, m(z1.y, z.y)]], u);
    const pz = spline([[0, a.z, m(a.z, a0.z)], [0.25, Z[0]], [0.5, Z[1]], [0.75, Z[2]], [1, z.z, m(z1.z, z.z)]], u);
    // Keep the lowest part of the foot clear of the belt.
    const c = Math.cos(th), s = Math.sin(th), { b } = this, bend = S(0.02, 0.4, u), tt = th < 0 ? th * bend : th;
    const ball = c * b.ankle - s * b.ball, low = Math.max(ball, ball - Math.sin(tt) * (b.toe - b.ball), c * b.ankle + s * b.heel) + 0.016 * Math.min(1, 5 * u, 6 * (1 - u)), over = y - low;
    y = low + 0.5 * (over + Math.sqrt(over * over + (0.03 * Math.min(1, 5 * u, 6 * (1 - u))) ** 2)); // smooth maximum
    return { z: pz, y, th, bend, x: x0 + k1 * 0.07 * k * Math.sin(Math.PI * u), down: false };
  }
  // Vertical load on one foot as a share of body weight.
  load(side, ph) {
    const d = this.duty[side]; if (ph >= d) return 0;
    const u = ph / d, h = 0.2 * clamp(this.p.speed / 1.2, 0.15, 1.5), g = (c, w) => Math.exp(-(((u - c) / w) ** 2));
    const pain = side === 'R' ? 1 - this.p.painLoad : 1;
    return this.loadScale * pain * S(0, 0.19, u) * (1 - S(0.81, 1, u)) * (1 - h * g(0.5, 0.17) + h * 0.8 * (g(0.25, 0.09) + g(0.76, 0.09)));
  }
  meanLoad() { let s = 0; for (let i = 0; i < 200; i++) s += this.load('L', i / 200) + this.load('R', i / 200); return s / 200; }
  kneeInStance(u) { const K = SHAPE.knee, v = clamp(this.p.speed / 1.2, 0.3, 1.2); return spline([[0, K[0], 40], [0.22, K[2] + (K[1] - K[2]) * v, 0], [0.62, K[2], 0], [1, K[3], 30]], u) * rad; }

  step(dt) { this.phase = mod1(this.phase + dt / this.T); return this.pose(this.phase); }

  pose(phase) {
    const { p, b } = this, ph = { L: mod1(phase), R: mod1(phase + 0.5) }, F = { L: this.foot('L', ph.L), R: this.foot('R', ph.R) };
    const load = { L: this.load('L', ph.L), R: this.load('R', ph.R) }, tot = load.L + load.R;
    const share = tot > 1e-6 ? load.L / tot : 0.5; // 1 = all weight on the left
    const sway = (S(0, 1, share) * 2 - 1);
    const px = sway * (0.012 + p.width * 0.13), pz = 0.004 * Math.cos(4 * Math.PI * ph.L);
    // The unloaded side of the pelvis drops. + = left side lower. A weak right hip lets the left side drop further.
    const hike = p.stiffKnee * 7 * Math.sin(Math.PI * clamp((ph.R - this.duty.R) / (1 - this.duty.R), 0, 1)) * (ph.R > this.duty.R ? 1 : 0);
    const list = (sway < 0 ? -sway * p.hipDrop : -sway * Math.min(4, p.hipDrop) + hike) * rad;
    const yaw = 4 * rad * clamp(p.speed / 1.2, 0.3, 1.3) * Math.cos(2 * Math.PI * (ph.L - 0.02));
    const hipOff = (s) => { const k = s === 'L' ? 1 : -1; return { x: px + k * b.hipW * Math.cos(yaw), y: -k * b.hipW * Math.sin(list), z: pz + -k * b.hipW * Math.sin(-yaw) }; };
    const H = { L: hipOff('L'), R: hipOff('R') };
    // Pelvis height that gives each loaded leg its usual knee bend, blended by load.
    const need = (s) => { const d = this.duty[s], u = clamp(ph[s] / d, 0, 1), k = this.kneeInStance(u), r2 = b.thigh ** 2 + b.shank ** 2 + 2 * b.thigh * b.shank * Math.cos(k), dx = F[s].x - H[s].x, dz = F[s].z - H[s].z; return F[s].y + Math.sqrt(Math.max(0.01, r2 - dx * dx - dz * dz)) - H[s].y; };
    const w = S(0, 1, share); let py = w > 0.999 ? need('L') : w < 0.001 ? need('R') : w * need('L') + (1 - w) * need('R');
    const reach = (b.thigh + b.shank) * 0.9985;
    for (const s of SIDES) { const dx = F[s].x - H[s].x, dz = F[s].z - H[s].z; py = Math.min(py, F[s].y + Math.sqrt(Math.max(0.01, reach * reach - dx * dx - dz * dz)) - H[s].y); }
    const J = { pelvis: [px, py, pz] }, A = {};
    for (const s of SIDES) {
      const k = s === 'L' ? 1 : -1, hip = [H[s].x, H[s].y + py, H[s].z], an = [F[s].x, F[s].y, F[s].z];
      const v = an.map((q, i) => q - hip[i]), D = Math.hypot(...v), e = v.map((q) => q / D);
      const ca = clamp((b.thigh ** 2 + D * D - b.shank ** 2) / (2 * b.thigh * D), -1, 1), along = b.thigh * ca, out = b.thigh * Math.sqrt(1 - ca * ca);
      let f = [0.06 * k, 0, 1]; const dot = f[0] * e[0] + f[2] * e[2]; f = f.map((q, i) => q - dot * e[i]); const fl = Math.hypot(...f);
      const knee = hip.map((q, i) => q + e[i] * along + (f[i] / fl) * out);
      const c = Math.cos(F[s].th), n = Math.sin(F[s].th), at = (dz, dy) => [an[0] + 0.1 * k * dz, an[1] + dy * c + dz * n, an[2] + dz * c - dy * n];
      J['hip' + s] = hip; J['knee' + s] = knee; J['ankle' + s] = an; J['heel' + s] = at(-b.heel, -b.ankle); const bl = J['ball' + s] = at(b.ball, -b.ankle), tt = F[s].th < 0 ? F[s].th * (F[s].bend ?? 0) : F[s].th; // toes stay flat until the foot lifts
      J['toe' + s] = [bl[0] + 0.1 * k * (b.toe - b.ball), bl[1] + Math.sin(tt) * (b.toe - b.ball), bl[2] + Math.cos(tt) * (b.toe - b.ball)];
    }
    const lean = (p.lean * rad) * (p.lean ? Math.max(0, -sway) : 0), ty = -yaw * 0.9, up = [-Math.sin(lean) * 1, Math.cos(lean) * Math.cos(0.05), Math.sin(0.05)];
    const sc = J.pelvis.map((q, i) => q + up[i] * b.trunk); J.chest = sc;
    J.neck = sc.map((q, i) => q + up[i] * b.neck); J.head = [J.neck[0] - 0.3 * Math.sin(lean) * b.head, J.neck[1] + b.head, J.neck[2] + 0.02]; J.nose = [J.head[0], J.neck[1] + b.head * 0.55, J.head[2] + 0.075 * p.height * 0.75];
    for (const s of SIDES) {
      const k = s === 'L' ? 1 : -1, sh = [sc[0] + k * b.shW * Math.cos(ty), sc[1] - 0.012 - k * b.shW * Math.sin(lean) * 0.6 * -1, sc[2] - k * b.shW * Math.sin(-ty) * 1];
      const sw = (2 + 20 * clamp(p.speed / 1.2, 0.2, 1.4)) * rad * -Math.cos(2 * Math.PI * (ph[s] - 0.02)) - 0.04, el = sw + (16 + 14 * S(-0.3, 0.4, sw)) * rad;
      const E_ = [sh[0] + k * 0.055 * p.height * 0.8, sh[1] - b.upArm * Math.cos(sw), sh[2] + b.upArm * Math.sin(sw)];
      J['shoulder' + s] = sh; J['elbow' + s] = E_; J['wrist' + s] = [E_[0] + k * 0.01, E_[1] - b.foreArm * Math.cos(el), E_[2] + b.foreArm * Math.sin(el)];
    }
    return { phase, ph, J, load, force: { L: load.L * p.mass * 9.81, R: load.R * p.mass * 9.81 }, cop: { L: this.copOf('L', ph.L), R: this.copOf('R', ph.R) }, down: { L: F.L.down, R: F.R.down } };
  }
  // Centre of pressure of one foot: heel to big toe during stance.
  copOf(side, ph) {
    const d = this.duty[side]; if (ph >= d) return null;
    const u = ph / d, { b } = this, flat = this.stanceFlat(side, ph);
    return [(side === 'L' ? 1 : -1) * (this.p.width / 2 + 0.006), 0, flat - b.heel * 0.8 + (b.heel * 0.8 + b.ball * 1.15) * (0.55 * S(0, 0.35, u) + 0.45 * S(0.45, 0.95, u))];
  }
  stanceFlat(side, ph) { return this.midOf(side) + this.p.speed * this.T * (this.duty[side] / 2 - ph); }
  // Exact answers, for checking what the sensors report.
  truth() {
    const { p, T } = this, at = (s) => (s === 'L' ? this.pose(0) : this.pose(0.5)), stepOf = (s) => { const J = at(s).J, o = s === 'L' ? 'R' : 'L'; return J['heel' + s][2] - J['heel' + o][2]; };
    // During contact the other heel may be raised, so compare where the feet stand on the belt.
    const foot = (s) => this.strideLen / 2 + (s === 'L' ? 1 : -1) * (p.stepShift);
    const out = { speed: p.speed, strideTime: T, strideLen: p.speed * T, cadence: 120 / T, width: p.width, stanceL: this.duty.L * 100, stanceR: this.duty.R * 100, stepL: foot('L'), stepR: foot('R'), double: (this.duty.L + this.duty.R - 1) * 100 };
    void stepOf; const peak = (s) => { let m = 0; for (let i = 0; i < 200; i++) m = Math.max(m, this.load(s, i / 200)); return m * 100; };
    out.peakL = peak('L'); out.peakR = peak('R');
    const A = []; for (let i = 0; i < 100; i++) A.push(angles(this.pose(i / 100).J));
    for (const s of SIDES) for (const j of ['hip', 'knee', 'ankle']) { const v = A.map((a) => a[j + s]); out[`${j}Max${s}`] = Math.max(...v); out[`${j}Min${s}`] = Math.min(...v); out[`${j}Rom${s}`] = Math.max(...v) - Math.min(...v); }
    out.dropL = Math.max(...A.map((a) => a.list)); out.dropR = Math.max(...A.map((a) => -a.list)); out.leanL = Math.max(...A.map((a) => a.lean)); out.leanR = Math.max(...A.map((a) => -a.lean));
    return out;
  }
}

// Joint angles in degrees from joint positions. The same code runs on truth and on
// camera keypoints, so the two can be compared fairly.
// hip: + flexion; knee: + flexion; ankle: + dorsiflexion (0 = foot square to shin);
// list: + left side of the pelvis is lower; lean: + trunk leans to the patient's left.
export function angles(J) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], out = {};
  for (const s of SIDES) {
    const th = sub(J['knee' + s], J['hip' + s]), sh = sub(J['ankle' + s], J['knee' + s]), ft = sub(J['toe' + s], J['heel' + s]);
    const aT = Math.atan2(th[2], -th[1]), aS = Math.atan2(sh[2], -sh[1]), aF = Math.atan2(ft[1], ft[2]);
    out['hip' + s] = aT / rad; out['knee' + s] = (aT - aS) / rad; out['ankle' + s] = (aF - aS) / rad;
  }
  const h = sub(J.hipL, J.hipR); out.list = -Math.atan2(h[1], Math.hypot(h[0], h[2])) / rad;
  const mh = J.hipL.map((q, i) => (q + J.hipR[i]) / 2), ms = J.shoulderL.map((q, i) => (q + J.shoulderR[i]) / 2), t = sub(ms, mh);
  out.lean = Math.atan2(t[0], t[1]) / rad;
  return out;
}
