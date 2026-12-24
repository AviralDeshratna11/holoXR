// Turns ZED depth into players: where each person stands, where their eyes are, and which
// feet (or hands) are really touching the floor. The same code reads the real camera, the
// simulated one in Isaac Sim and the one in the studio view. No browser APIs.
//
// A player, in floor metres (x right, y towards the projector unit, z up):
//   { id, pos:{x,y}, vel:{x,y}, eye:[x,y,z], state:'stand'|'jump'|'crouch', contacts:[{ key, x, y, active, fresh }] }
import { clamp } from './projection.js';

export const TOUCH = {
  cell: 0.02,        // m, height map cell
  low: 0.027,        // m, a cell averaging less than this is floor
  high: 0.24,        // m, more than this is leg, not foot
  cells: 9,          // smallest foot or hand, in cells
  lift: 0.03,        // m a foot may rise above its resting height and still count as down
  still: 1.0,        // m/s, faster than this is a swinging foot
  reach: 0.62,       // m, how far a foot or hand can be from the body
  body: 0.55,        // m, a person is something at least this tall
  jump: 0.08,        // m the head must rise
  crouch: 0.8, rise: 0.87, // share of standing head height
};

// Finds the floor in a depth picture. Returns the camera pose as rows: floor = R * camera + t.
// The camera frame is x right in the picture, y down, z forwards. Origin is under the camera.
export function fitFloor(img, { minHeight = 0.5, maxHeight = 3.5, tol = 0.03 } = {}) {
  const pts = [], { w, h, f, cx, cy, depth } = img; for (let v = 4; v < h; v += 7) for (let u = 4; u < w; u += 7) { const d = depth[v * w + u] / 1000; if (d > 0.4 && d < 6) pts.push([((u + 0.5 - cx) * d) / f, ((v + 0.5 - cy) * d) / f, d]); }
  if (pts.length < 200) return null;
  let s = 11, best = null, top = 0; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), pick = () => pts[Math.floor(rnd() * pts.length)];
  const plane = (a, b, c) => { const u = b.map((q, i) => q - a[i]), v = c.map((q, i) => q - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (l < 0.02) return null; const k = n[1] > 0 ? -1 / l : 1 / l, m = n.map((q) => q * k); return { n: m, d: -(m[0] * a[0] + m[1] * a[1] + m[2] * a[2]) }; };
  for (let k = 0; k < 260; k++) { const p = plane(pick(), pick(), pick()); if (!p || p.d < minHeight || p.d > maxHeight || p.n[1] > -0.25) continue; let c = 0; for (const q of pts) if (Math.abs(p.n[0] * q[0] + p.n[1] * q[1] + p.n[2] * q[2] + p.d) < tol) c++; if (c > top) { top = c; best = p; } }
  if (!best || top < pts.length * 0.2) return null;
  for (let k = 0; k < 4; k++) { // least squares on the points that agree: depth as a function of x and y
    const S = [0, 0, 0, 0, 0, 0], b = [0, 0, 0]; let use = 0; for (const [x, y, z] of pts) { if (Math.abs(best.n[0] * x + best.n[1] * y + best.n[2] * z + best.d) > tol) continue; use++; const a = x / z, c = y / z, q = 1 / z; S[0] += a * a; S[1] += a * c; S[2] += a; S[3] += c * c; S[4] += c; S[5] += 1; b[0] += a * q; b[1] += c * q; b[2] += q; } // inverse depth is linear across the picture
    const M = [[S[0], S[1], S[2]], [S[1], S[3], S[4]], [S[2], S[4], S[5]]], D = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), det = D(M), c = [0, 1, 2].map((i) => D(M.map((r, j) => r.map((v, k2) => (k2 === i ? b[j] : v)))) / det), l = Math.hypot(...c); best = { n: c.map((v) => -v / l), d: 1 / l }; if (use < 100) return null;
  }
  // Floor axes: z along the normal, y back towards the camera, x to the picture's left (the player's right).
  const n = best.n, g = -n[2], y = [-g * 0 - n[0] * 0, 0, 0]; const zc = [0, 0, 1], k = zc[0] * n[0] + zc[1] * n[1] + zc[2] * n[2]; const fy = zc.map((v, i) => -(v - k * n[i])), l = Math.hypot(...fy); for (let i = 0; i < 3; i++) y[i] = fy[i] / l;
  const x = [y[1] * n[2] - y[2] * n[1], y[2] * n[0] - y[0] * n[2], y[0] * n[1] - y[1] * n[0]];
  return { R: [x, y, n], t: [0, 0, best.d], share: top / pts.length };
}
// Moves and turns the floor frame, once we know where the play area lies under the camera.
export const placeFloor = (p, x, y, turn = 0) => { const c = Math.cos(turn), s = Math.sin(turn), [a, b, n] = p.R; return { R: [a.map((v, i) => c * v - s * b[i]), a.map((v, i) => s * v + c * b[i]), n], t: [x, y, p.t[2]] }; };

const L3 = (r, p) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2];
class Smooth { // steady when still, quick when moving
  constructor(min = 1.5, beta = 2.5) { this.min = min; this.beta = beta; this.v = null; this.d = 0; }
  next(x, dt) { if (this.v === null) { this.v = x; return x; } const a = (c) => { const r = 6.2832 * c * dt; return r / (r + 1); }; this.d += a(1.5) * ((x - this.v) / dt - this.d); this.v += a(this.min + this.beta * Math.abs(this.d)) * (x - this.v); return this.v; }
}

export class TouchTracker {
  constructor(w = 3.2, h = 2, opt = {}) { this.o = { ...TOUCH, ...opt }; this.resize(w, h); this.people = []; this.feet = []; this.next = 1; this.fid = 1; }
  resize(w, h) { const pad = 0.3; this.w = w; this.h = h; this.x0 = -w / 2 - pad; this.y0 = -h / 2 - pad - 0.3; this.nx = Math.ceil((w + 2 * pad) / this.o.cell); this.ny = Math.ceil((h + 2 * pad + 0.3) / this.o.cell); const n = this.nx * this.ny; this.sum = new Float32Array(n); this.cnt = new Uint16Array(n); this.map = new Float32Array(n); this.tag = new Int32Array(n); this.bx = Math.ceil((w + 2 * pad) / 0.08); this.by = Math.ceil((h + 2 * pad + 0.3) / 0.08); this.bz = new Float32Array(this.bx * this.by); this.bn = new Uint16Array(this.bx * this.by); }
  // img: { w, h, f, cx, cy, depth: millimetres }, pose: from fitFloor/placeFloor, t in ms, bodies: optional ZED skeletons.
  update(img, pose, t, bodies = []) {
    const { o, nx, ny, sum, cnt, map, x0, y0, bx, by } = this, dt = clamp((t - (this.t ?? t - 33)) / 1000, 0.005, 0.2); this.t = t; this.band = []; const band = this.band; sum.fill(0); cnt.fill(0); this.bz.fill(0); this.bn.fill(0);
    const [X, Y, Z] = pose.R, T = pose.t, { w, h, f, cx, cy, depth } = img, tall = []; let seen = 0;
    for (let v = 0; v < h; v++) { const b = (v + 0.5 - cy) / f, xb = X[1] * b + X[2], yb = Y[1] * b + Y[2], zb = Z[1] * b + Z[2]; for (let u = 0; u < w; u++) {
      const d = depth[v * w + u] * 0.001; if (!d) continue; const a = (u + 0.5 - cx) / f, z = (Z[0] * a + zb) * d + T[2]; if (z > 2.4 || z < -0.2) continue; const x = (X[0] * a + xb) * d + T[0], y = (Y[0] * a + yb) * d + T[1]; seen++;
      if (z < o.high) { const i = ((x - x0) / o.cell) | 0, j = ((y - y0) / o.cell) | 0; if (x > x0 && y > y0 && i < nx && j < ny) { const k = j * nx + i; sum[k] += z; cnt[k]++; if (z > 0.018) band.push(x, y, z, k); } }
      else if (z > o.body * 0.8) { const i = ((x - x0) / 0.08) | 0, j = ((y - y0) / 0.08) | 0; if (x > x0 && y > y0 && i < bx && j < by) { const k = j * bx + i; this.bn[k]++; if (z > this.bz[k]) this.bz[k] = z; tall.push(x, y, z, k); } }
    } }
    // Height of each cell, averaged with its neighbours to calm the depth noise.
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { let s = 0, c = 0; const k = j * nx + i; if (cnt[k]) for (const q of [k - nx - 1, k - nx, k - nx + 1, k - 1, k, k + 1, k + nx - 1, k + nx, k + nx + 1]) { s += sum[q]; c += cnt[q]; } map[k] = c > 1 ? s / c : 0; }
    this.findPeople(tall, bodies, t, dt); return { players: this.people.filter((p) => t - p.born > 130), events: this.findFeet(t, dt), seen };
  }
  findPeople(tall, bodies, t, dt) {
    const { o, bx, by, bn } = this, tag = new Int32Array(bx * by), groups = []; for (let s = 0; s < tag.length; s++) { if (tag[s] || bn[s] < 6) continue; const id = groups.length + 1, q = [s], g = { n: 0, x: 0, y: 0, z: [] }; tag[s] = id; while (q.length) { const k = q.pop(), i = k % bx, j = (k / bx) | 0; g.n += bn[k]; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const p = i + a, r = j + b, m = r * bx + p; if (p >= 0 && r >= 0 && p < bx && r < by && !tag[m] && bn[m] >= 6) { tag[m] = id; q.push(m); } } } groups.push(g); }
    for (let i = 0; i < tall.length; i += 4) { const g = groups[tag[tall[i + 3]] - 1]; if (!g) continue; g.x += tall[i]; g.y += tall[i + 1]; g.z.push(i); }
    const found = groups.filter((g) => g.z.length > 60).map((g) => { const m = g.z.length; g.z.sort((a, b) => tall[b + 2] - tall[a + 2]); const top = tall[g.z[Math.min(m - 1, 14)] + 2]; let hx = 0, hy = 0, c = 0; for (const i of g.z) { if (tall[i + 2] < top - 0.2) break; hx += tall[i]; hy += tall[i + 1]; c++; } return { x: g.x / m, y: g.y / m - 0.08, top, eye: [hx / c, hy / c - 0.02, top - 0.115], n: m }; }).filter((g) => g.top > o.body).sort((a, b) => b.n - a.n).filter((g, i, all) => !all.slice(0, i).some((q) => Math.hypot(q.x - g.x, q.y - g.y) < 0.4 && g.n < q.n * 0.45)); // a stretched arm is not a person
    // Keep each person's number: closest first, looking ahead to where they were going.
    const pairs = []; for (const p of this.people) for (const g of found) { const d = Math.hypot(p.pos.x + p.vel.x * dt - g.x, p.pos.y + p.vel.y * dt - g.y); if (d < 0.6) pairs.push([d, p, g]); } pairs.sort((a, b) => a[0] - b[0]); const usedP = new Set(), usedG = new Set(); for (const [, p, g] of pairs) if (!usedP.has(p) && !usedG.has(g)) { usedP.add(p); usedG.add(g); p.g = g; }
    for (const g of found) if (!usedG.has(g)) { const p = { id: this.next++, g, pos: { x: g.x, y: g.y }, vel: { x: 0, y: 0 }, eye: g.eye, state: 'stand', stand: g.top, contacts: [], born: t, f: Array.from({ length: 5 }, () => new Smooth()) }; this.people.push(p); usedP.add(p); }
    for (const p of this.people) { if (!usedP.has(p)) { p.lost = (p.lost || 0) + dt; continue; } p.lost = 0; const g = p.g, S = p.f; let e = g.eye; const b = bodies.find((q) => Math.hypot(q.eye[0] - e[0], q.eye[1] - e[1]) < 0.35); if (b) e = b.eye; p.pos = { x: S[0].next(g.x, dt), y: S[1].next(g.y, dt) }; p.vel = { x: S[0].d, y: S[1].d }; p.eye = [S[2].next(e[0], dt), S[3].next(e[1], dt), S[4].next(e[2], dt)]; p.top = g.top; }
    this.people = this.people.filter((p) => !(p.lost > 0.6));
  }
  findFeet(t, dt) {
    const { o, nx, map, tag, people, band } = this, ev = [], blobs = [], live = people.filter((p) => !p.lost); tag.fill(0); let id = 0;
    for (let s = 0; s < map.length; s++) { if (tag[s] || !(map[s] > o.low)) continue; const q = [s]; let n = 0; tag[s] = ++id; while (q.length) { const k = q.pop(); n++; for (const m of [k - 1, k + 1, k - nx, k + nx]) if (m >= 0 && m < map.length && !tag[m] && map[m] > o.low) { tag[m] = id; q.push(m); } } blobs[id] = n >= o.cells ? [] : null; }
    for (let i = 0; i < band.length; i += 4) blobs[tag[band[i + 3]]]?.push([band[i], band[i + 1], band[i + 2]]);
    const marks = []; for (const b of blobs) if (b && b.length > 14) for (const m of this.split(b)) { const c = live.map((p) => [Math.hypot(p.pos.x - m.x, p.pos.y - m.y), p]).sort((a, c2) => a[0] - c2[0])[0]; if (c && c[0] < o.reach) { m.p = c[1]; marks.push(m); } }
    for (const p of live) {
      // Someone standing has two feet; crouching adds two hands. Find the pairing with the least movement.
      const mine = this.feet.filter((f) => f.p === p), cap = p.state === 'crouch' ? 4 : 2, all = marks.filter((m) => m.p === p).sort((a, b) => b.n - a.n), got = all.slice(0, cap);
      const cost = (f, m) => { const x = f.x + f.vx * dt * 0.6, y = f.y + f.vy * dt * 0.6; return Math.hypot(x - m.x, y - m.y) + (f.active ? 0.5 : 0.15) * Math.abs(m.z - f.z) + f.lost * 0.1; };
      let best = [], low = 1e9; const go = (i, sum, use, pairs) => { if (sum >= low) return; if (i === got.length) { low = sum; best = pairs; return; } mine.forEach((f, k) => { const c = cost(f, got[i]); if (!(use & (1 << k)) && c < 0.34) go(i + 1, sum + c, use | (1 << k), [...pairs, [f, got[i]]]); }); go(i + 1, sum + (mine.length < cap ? 0.3 : 0.5), use, pairs); }; go(0, 0, 0, []);
      const uf = new Set(), um = new Set(); for (const [f, m] of best) { f.b = m; uf.add(f); um.add(m); }
      for (const m of got) if (!um.has(m)) { if (mine.length >= cap) { const old = mine.filter((f) => !uf.has(f)).sort((a, b) => b.lost - a.lost)[0]; if (!old || old.lost < 0.12) continue; this.feet.splice(this.feet.indexOf(old), 1); mine.splice(mine.indexOf(old), 1); } const f = { key: `t${this.fid++}`, p, b: m, x: m.x, y: m.y, vx: 0, vy: 0, z: m.z, rest: 0.036, active: false, lost: 0, hold: 0 }; this.feet.push(f); mine.push(f); uf.add(f); }
      for (const f of mine) {
        f.fresh = false; if (!uf.has(f)) { f.lost += dt; f.vx *= 0.8; f.vy *= 0.8; if (f.lost > 0.12) f.active = false; continue; }
        const m = f.b, k = 1 - Math.exp(-dt / 0.045), kx = 1 - Math.exp(-dt / 0.03), x = f.x + (m.x - f.x) * kx, y = f.y + (m.y - f.y) * kx; f.vx += ((x - f.x) / dt - f.vx) * k; f.vy += ((y - f.y) / dt - f.vy) * k; f.x = x; f.y = y; f.z += (m.z - f.z) * (1 - Math.exp(-dt / 0.025)); f.lost = 0;
        f.rest = clamp(Math.min(f.rest + 0.004 * dt, f.z), 0.026, 0.045); const sp = Math.hypot(f.vx, f.vy), ok = f.z < f.rest + o.lift * (f.active ? 1.25 : 0.85) && sp < o.still * (f.active ? 1.6 : 1); f.hold = ok === f.active ? 0 : f.hold + 1; if (f.hold >= 2) { f.active = ok; f.hold = 0; if (!ok) f.off = t; else { f.fresh = !f.at || t - f.off > 200 || Math.hypot(f.at[0] - f.x, f.at[1] - f.y) > 0.08; if (f.fresh) f.at = [f.x, f.y]; } }
      }
    }
    this.feet = this.feet.filter((f) => f.lost < 0.5 && people.includes(f.p));
    for (const p of people) {
      const mine = this.feet.filter((f) => f.p === p && f.lost < 0.12); p.contacts = mine.map((f) => ({ key: f.key, x: f.x, y: f.y, active: f.active, fresh: f.fresh })); if (p.lost) continue; p.spots = (p.spots || []).filter((q) => t - q.t < 330);
      const up = p.top - p.stand, share = p.top / p.stand, off = mine.length > 0 && mine.every((f) => f.z > f.rest + 0.045), was = p.state; p.upFor = up > o.jump || (off && up > 0.03) ? (p.upFor || 0) + 1 : 0;
      if (was !== 'jump') {
        if (p.upFor >= 2 && t - p.born > 500) { p.state = 'jump'; p.air = t; ev.push({ type: 'jump', id: p.id, x: p.pos.x, y: p.pos.y }); }
        else if (share < o.crouch) { p.low = (p.low || 0) + dt; if (was !== 'crouch' && p.low > 0.1) { p.state = 'crouch'; ev.push({ type: 'crouch', id: p.id }); } } else { p.low = 0; if (was === 'crouch' && share > o.rise) { p.state = 'stand'; ev.push({ type: 'rise', id: p.id }); } }
        if (p.state === 'stand' && up < o.jump * 0.6) p.stand += clamp(up, -0.25, 0.1) * (1 - Math.exp(-dt / (t - p.born < 1500 ? 0.3 : up < -0.08 ? 40 : 5)));
      } else if ((up < 0.035 && !off && t - p.air > 150) || t - p.air > 1200) { p.state = 'stand'; if (t - p.air > 1200) p.stand = p.top; ev.push({ type: 'land', id: p.id, x: p.pos.x, y: p.pos.y }); }
      for (const c of p.contacts) if (p.state === 'jump') c.active = c.fresh = false; else if (c.active) {
        // A foot that vanished behind the other leg and came back has not taken a new step.
        const spot = p.spots.find((q) => Math.hypot(q.x - c.x, q.y - c.y) < 0.11); if (c.fresh && spot) c.fresh = false; if (spot) { spot.t = t; spot.x = c.x; spot.y = c.y; } else p.spots.push({ x: c.x, y: c.y, t }); if (c.fresh) ev.push({ type: 'step', id: p.id, x: c.x, y: c.y });
      }
    }
    return ev;
  }
  // One patch of raised points is one foot, or two feet standing together.
  split(P) {
    const pct = (a, q) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
    const sum = (Q) => { const z = pct(Q.map((q) => q[2]), 0.25), R = Q.filter((q) => q[2] < z + 0.06), n = R.length; return { x: R.reduce((a, q) => a + q[0], 0) / n, y: R.reduce((a, q) => a + q[1], 0) / n - 0.03, z, n: Q.length }; };
    const mx = P.reduce((a, q) => a + q[0], 0) / P.length, my = P.reduce((a, q) => a + q[1], 0) / P.length; let sxx = 0, syy = 0, sxy = 0; for (const q of P) { sxx += (q[0] - mx) ** 2; syy += (q[1] - my) ** 2; sxy += (q[0] - mx) * (q[1] - my); }
    const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), c = Math.cos(a), s = Math.sin(a), pr = P.map((q) => (q[0] - mx) * c + (q[1] - my) * s), lo = pct([...pr], 0.03), hi = pct([...pr], 0.97), long = 0.19 * c * c + 0.33 * s * s;
    if (hi - lo < long || P.length < 40) return [sum(P)];
    let A = lo + 0.04, B = hi - 0.04; for (let k = 0; k < 10; k++) { let a1 = 0, n1 = 0, b1 = 0, n2 = 0; for (const v of pr) if (Math.abs(v - A) < Math.abs(v - B)) { a1 += v; n1++; } else { b1 += v; n2++; } if (!n1 || !n2) return [sum(P)]; A = a1 / n1; B = b1 / n2; }
    const L = P.filter((_, i) => Math.abs(pr[i] - A) < Math.abs(pr[i] - B)), R = P.filter((_, i) => Math.abs(pr[i] - A) >= Math.abs(pr[i] - B)); return Math.min(L.length, R.length) < 14 ? [sum(P)] : [sum(L), sum(R)];
  }
}
