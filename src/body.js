// A closed body surface that follows the walker's joints. It gives the simulated camera
// something to see, and gives an exact answer for the side the camera cannot see.
import { Gait, SIDES } from './gait.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// name: [from joint, to joint, forward hint]
export const BONES = {
  torso: ['pelvis', 'chest'], head: ['neck', 'head'],
  ...Object.fromEntries(SIDES.flatMap((s) => [['upArm' + s, ['shoulder' + s, 'elbow' + s]], ['foreArm' + s, ['elbow' + s, 'wrist' + s]], ['thigh' + s, ['hip' + s, 'knee' + s]], ['shank' + s, ['knee' + s, 'ankle' + s]], ['foot' + s, ['heel' + s, 'ball' + s]], ['toes' + s, ['ball' + s, 'toe' + s]]])),
};
export const BONE_NAMES = ['pelvisB', ...Object.keys(BONES)];

// Rotation (rows = bone axes) and origin for every bone.
export function frames(J) {
  const F = {}, make = (o, y, hint) => { const Y = unit(y), X = unit(cross(Y, hint)), Z = cross(X, Y); return { o, X, Y, Z }; };
  const across = sub(J.hipL, J.hipR), fwd = unit(cross(across, [0, 1, 0]));
  F.pelvisB = make(J.pelvis, cross(fwd, unit(across)), fwd); // upright, tipped with the hips
  const sh = unit(cross(sub(J.shoulderL, J.shoulderR), [0, 1, 0]));
  F.torso = make(J.pelvis, sub(J.chest, J.pelvis), sh); F.head = make(J.neck, sub(J.head, J.neck), [0, 0, 1]);
  for (const s of SIDES) {
    F['upArm' + s] = make(J['shoulder' + s], sub(J['elbow' + s], J['shoulder' + s]), [0, 0, 1]); F['foreArm' + s] = make(J['elbow' + s], sub(J['wrist' + s], J['elbow' + s]), [0, 0.3, 1]);
    F['thigh' + s] = make(J['hip' + s], sub(J['knee' + s], J['hip' + s]), [0, 0.2, 1]); F['shank' + s] = make(J['knee' + s], sub(J['ankle' + s], J['knee' + s]), [0, 0.4, 1]);
    F['foot' + s] = make(J['heel' + s], sub(J['ball' + s], J['heel' + s]), [0, 1, 0]); F['toes' + s] = make(J['ball' + s], sub(J['toe' + s], J['ball' + s]), [0, 1, 0]);
  }
  return F;
}
const toLocal = (f, p) => { const d = sub(p, f.o); return [dot(d, f.X), dot(d, f.Y), dot(d, f.Z)]; };
const toWorld = (f, q) => [f.o[0] + f.X[0] * q[0] + f.Y[0] * q[1] + f.Z[0] * q[2], f.o[1] + f.X[1] * q[0] + f.Y[1] * q[1] + f.Z[1] * q[2], f.o[2] + f.X[2] * q[0] + f.Y[2] * q[1] + f.Z[2] * q[2]];

// Rest pose: standing, arms and legs a little apart so nothing is fused.
export function restPose(gait) {
  const { b, p } = gait, J = {}, hipY = b.ankle + (b.thigh + b.shank) * 0.999, a = 0.32, l = 0.07;
  J.pelvis = [0, hipY, 0]; J.chest = [0, hipY + b.trunk, 0]; J.neck = [0, J.chest[1] + b.neck, 0]; J.head = [0, J.neck[1] + b.head, 0.02];
  for (const s of SIDES) {
    const k = s === 'L' ? 1 : -1, h = J['hip' + s] = [k * b.hipW, hipY, 0], kn = J['knee' + s] = add(h, [k * Math.sin(l), -Math.cos(l), 0.012], b.thigh), an = J['ankle' + s] = add(kn, [k * Math.sin(l), -Math.cos(l), -0.012], b.shank);
    J['heel' + s] = add(an, [0, -b.ankle, -b.heel]); J['ball' + s] = add(an, [0, -b.ankle, b.ball]); J['toe' + s] = add(an, [0, -b.ankle, b.toe]);
    const sh = J['shoulder' + s] = [k * b.shW, J.chest[1] - 0.012, 0], e = J['elbow' + s] = add(sh, [k * Math.sin(a), -Math.cos(a), 0], b.upArm); J['wrist' + s] = add(e, [k * Math.sin(a), -Math.cos(a), 0.05], b.foreArm);
  }
  void p; return J;
}

// Shape: rounded blobs in each bone's own frame, sizes for a 1.72 m adult.
// [bone, centre x,y,z, radius x,y,z] in metres; y runs along the bone.
function blobs(H, girth) {
  const k = H / 1.72, g = Math.sqrt(girth) * k, t = girth * k, E = [], e = (bone, x, y, z, rx, ry, rz, f = g) => E.push({ bone, c: [x * k, y * k, z * k], r: [rx * f, ry * k, rz * f] });
  e('pelvisB', 0, 0.03, -0.005, 0.16, 0.13, 0.105, t);
  for (const x of [-1, 1]) e('pelvisB', x * 0.072, -0.025, -0.062, 0.082, 0.095, 0.078); // buttocks
  e('torso', 0, 0.17, 0.004, 0.132, 0.16, 0.094, t); e('torso', 0, 0.36, 0.0, 0.158, 0.165, 0.108, g); e('torso', 0, 0.47, -0.02, 0.175, 0.06, 0.072); // waist, ribs, shoulders
  for (const x of [-1, 1]) { e('torso', x * 0.07, 0.385, 0.062, 0.082, 0.066, 0.046); e('torso', x * 0.078, 0.4, -0.058, 0.078, 0.11, 0.052); } // chest, shoulder blades
  e('torso', 0, 0.16, 0.05 * t / k - 0.012, 0.105, 0.12, 0.062, t); // belly
  e('head', 0, -0.03, -0.012, 0.055, 0.1, 0.057); e('head', 0, 0.12, 0.008, 0.074, 0.105, 0.092, k); e('head', 0, 0.075, 0.05, 0.05, 0.062, 0.05, k); e('head', 0, 0.09, 0.098, 0.013, 0.022, 0.016, k);
  for (const s of SIDES) {
    e('upArm' + s, 0, 0.015, 0, 0.056, 0.07, 0.056); e('upArm' + s, 0, 0.14, 0.004, 0.044, 0.16, 0.048); e('foreArm' + s, 0, 0.08, 0.004, 0.04, 0.12, 0.042); e('foreArm' + s, 0, 0.21, 0.002, 0.028, 0.1, 0.026); e('foreArm' + s, 0, 0.325, 0.008, 0.02, 0.085, 0.042, k);
    e('thigh' + s, 0, 0.1, 0.002, 0.083, 0.19, 0.086); e('thigh' + s, 0, 0.27, 0.008, 0.064, 0.17, 0.067); e('thigh' + s, 0, 0.41, 0.006, 0.052, 0.07, 0.056);
    e('shank' + s, 0, 0.13, -0.02, 0.054, 0.14, 0.055); e('shank' + s, 0, 0.27, -0.004, 0.04, 0.16, 0.041); e('shank' + s, 0, 0.4, -0.003, 0.034, 0.05, 0.038, k);
    // foot frame: y along the foot, z up
    e('foot' + s, 0, 0.018, 0.04, 0.034, 0.042, 0.042, k); e('foot' + s, 0, 0.1, 0.036, 0.04, 0.09, 0.034, k); e('foot' + s, 0, 0.175, 0.026, 0.046, 0.05, 0.026, k); e('toes' + s, 0, 0.03, 0.02, 0.044, 0.05, 0.02, k);
  }
  return E;
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export class Body {
  constructor(gait, cell = 0.0165) {
    this.gait = gait; const J = restPose(gait), F = frames(J), E = blobs(gait.p.height, gait.p.girth), idx = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
    const B = E.map((q) => ({ ...q, f: F[q.bone], i: idx[q.bone], w: toWorld(F[q.bone], q.c), R: Math.max(...q.r) }));
    const field = (b, p) => { const q = toLocal(b.f, p), x = (q[0] - b.c[0]) / b.r[0], y = (q[1] - b.c[1]) / b.r[1], z = (q[2] - b.c[2]) / b.r[2], k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / b.r[0], y / b.r[1], z / b.r[2]); return k1 < 1e-6 ? -Math.min(...b.r) : (k0 * (k0 - 1)) / k1; };
    this.build(B, field, cell); this.F0 = F; this.skin(B, field);
  }
  // Naive surface nets: one vertex per cell the surface crosses.
  build(B, field, h) {
    let lo = [9, 9, 9], hi = [-9, -9, -9]; for (const b of B) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.w[i] - b.R - 2 * h); hi[i] = Math.max(hi[i], b.w[i] + b.R + 2 * h); }
    const n = hi.map((v, i) => Math.ceil((v - lo[i]) / h) + 1), G = new Float32Array(n[0] * n[1] * n[2]).fill(0.06), at = (x, y, z) => x + n[0] * (y + n[1] * z);
    for (const b of B) {
      const a = b.w.map((v, i) => Math.max(0, Math.floor((v - b.R - 0.05 - lo[i]) / h))), c = b.w.map((v, i) => Math.min(n[i] - 1, Math.ceil((v + b.R + 0.05 - lo[i]) / h)));
      for (let z = a[2]; z <= c[2]; z++) for (let y = a[1]; y <= c[1]; y++) for (let x = a[0]; x <= c[0]; x++) { const i = at(x, y, z), d = field(b, [lo[0] + x * h, lo[1] + y * h, lo[2] + z * h]); if (d < 0.07) G[i] = smin(G[i], d, 0.032); }
    }
    const id = new Int32Array(G.length).fill(-1), V = [], T = [];
    for (let z = 0; z < n[2] - 1; z++) for (let y = 0; y < n[1] - 1; y++) for (let x = 0; x < n[0] - 1; x++) {
      const c = []; let m = 0; for (let k = 0; k < 8; k++) { c[k] = G[at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))]; if (c[k] < 0) m++; }
      if (!m || m === 8) continue; let s = [0, 0, 0], e = 0;
      for (let k = 0; k < 8; k++) for (let a = 0; a < 3; a++) { const j = k | (1 << a); if (j === k || (c[k] < 0) === (c[j] < 0)) continue; const t = c[k] / (c[k] - c[j]), q = [k & 1, (k >> 1) & 1, k >> 2]; q[a] += t; s = add(s, q); e++; }
      id[at(x, y, z)] = V.length; V.push([lo[0] + (x + s[0] / e) * h, lo[1] + (y + s[1] / e) * h, lo[2] + (z + s[2] / e) * h]);
    }
    for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) for (let a = 0; a < 3; a++) {
      const s0 = G[at(x, y, z)] < 0, s1 = G[at(x + (a === 0), y + (a === 1), z + (a === 2))] < 0; if (s0 === s1) continue;
      const u = a === 0 ? [0, 1, 0] : a === 1 ? [0, 0, 1] : [1, 0, 0], v = a === 0 ? [0, 0, 1] : a === 1 ? [1, 0, 0] : [0, 1, 0], I = (i, j) => id[at(x - u[0] * i - v[0] * j, y - u[1] * i - v[1] * j, z - u[2] * i - v[2] * j)];
      const q = [I(0, 0), I(1, 0), I(1, 1), I(0, 1)]; if (q.some((i) => i < 0)) continue; if (s0) T.push(q[0], q[1], q[2], q[0], q[2], q[3]); else T.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
    this.rest = V; this.tris = new Uint32Array(T); this.count = V.length; this.pos = new Float32Array(V.length * 3);
  }
  skin(B, field) {
    this.wi = new Uint8Array(this.count * 3); this.ww = new Float32Array(this.count * 3); this.lp = new Float32Array(this.count * 9);
    this.rest.forEach((p, i) => {
      const d = BONE_NAMES.map(() => 9); for (const b of B) { const q = field(b, p); if (q < d[b.i]) d[b.i] = q; }
      const m = Math.min(...d), side = p[0] > 0 ? 'L' : 'R', o = d.map((v, k) => [/(L|R)$/.test(BONE_NAMES[k]) && !BONE_NAMES[k].endsWith(side) && Math.abs(p[0]) > 0.004 ? 0 : Math.exp(-(((v - m) / 0.026) ** 2) * 1.6), k]).sort((a, b) => b[0] - a[0]).slice(0, 3), s = o[0][0] + o[1][0] + o[2][0];
      o.forEach(([w, k], j) => { this.wi[i * 3 + j] = k; this.ww[i * 3 + j] = w / s; const q = toLocal(this.F0[BONE_NAMES[k]], p); this.lp.set(q, i * 9 + j * 3); });
    });
  }
  // Moves the surface to a pose. Returns the shared vertex buffer.
  pose(J) {
    const F = frames(J), L = BONE_NAMES.map((n) => F[n]), P = this.pos;
    for (let i = 0; i < this.count; i++) {
      let x = 0, y = 0, z = 0;
      for (let j = 0; j < 3; j++) { const w = this.ww[i * 3 + j]; if (w < 0.004) continue; const f = L[this.wi[i * 3 + j]], a = i * 9 + j * 3, u = this.lp[a], v = this.lp[a + 1], q = this.lp[a + 2]; x += w * (f.o[0] + f.X[0] * u + f.Y[0] * v + f.Z[0] * q); y += w * (f.o[1] + f.X[1] * u + f.Y[1] * v + f.Z[1] * q); z += w * (f.o[2] + f.X[2] * u + f.Y[2] * v + f.Z[2] * q); }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    }
    return P;
  }
}
export { Gait };
