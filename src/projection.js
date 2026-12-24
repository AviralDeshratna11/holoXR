// The maths that turns a 3D world into a picture for a projector. No browser APIs, so Node can test it.
//
// Floor frame, metres: origin at the centre of the play area, x right, y away from the player
// (towards the projector unit), z up. Matrices are column-major arrays, as WebGL wants them.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Projection and view for an eye looking at the floor rectangle [-w/2..w/2] x [-h/2..h/2].
// Drawn this way and laid on the floor, the world has true depth when seen from that eye:
// things below the floor look sunken and things above it appear to stand up.
export function eyeMatrices(eye, w, h, near = 0.05, far = 12) {
  const d = Math.max(0.2, eye[2]), k = near / d;
  const l = (-w / 2 - eye[0]) * k, r = (w / 2 - eye[0]) * k, b = (-h / 2 - eye[1]) * k, t = (h / 2 - eye[1]) * k;
  const P = [(2 * near) / (r - l), 0, 0, 0, 0, (2 * near) / (t - b), 0, 0, (r + l) / (r - l), (t + b) / (t - b), -(far + near) / (far - near), -1, 0, 0, (-2 * far * near) / (far - near), 0];
  const V = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -eye[0], -eye[1], -eye[2], 1]; // camera axes already match the floor's
  return { P, V };
}
export const mul4 = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
export const apply4 = (M, p) => { const v = [p[0], p[1], p[2], 1], o = [0, 1, 2, 3].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]); return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };

// ---- Homographies: the 3 x 3 map between two views of one flat surface (row-major).
export function solveLinear(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
export function homography(from, to) {
  // Centre and scale both sides first, so the answer stays accurate.
  const norm = (P) => { const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length, s = P.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / P.length / Math.SQRT2 || 1; return { cx, cy, s, P: P.map((p) => [(p[0] - cx) / s, (p[1] - cy) / s]) }; };
  const a = norm(from), b = norm(to), N = Array.from({ length: 8 }, () => new Array(8).fill(0)), v = new Array(8).fill(0);
  const push = (row, y) => { for (let i = 0; i < 8; i++) { v[i] += row[i] * y; for (let j = 0; j < 8; j++) N[i][j] += row[i] * row[j]; } };
  a.P.forEach(([x, y], i) => { const [u, w] = b.P[i]; push([x, y, 1, 0, 0, 0, -u * x, -u * y], u); push([0, 0, 0, x, y, 1, -w * x, -w * y], w); });
  const h = solveLinear(N, v); if (!h) return null;
  const H = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1], Ta = [1 / a.s, 0, -a.cx / a.s, 0, 1 / a.s, -a.cy / a.s, 0, 0, 1], Tb = [b.s, 0, b.cx, 0, b.s, b.cy, 0, 0, 1];
  const o = mul3(Tb, mul3(H, Ta)); return o.map((q) => q / o[8]);
}
export const mul3 = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]); return o; };
export const inv3 = (m) => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((q) => q / D); };
export const map3 = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };

// Fits a homography while ignoring bad points, such as a reflection mistaken for a marker.
export function robustHomography(from, to, tol) {
  let best = null, keep = [];
  const n = from.length; if (n < 4) return null;
  const tryFit = (idx) => { const H = homography(idx.map((i) => from[i]), idx.map((i) => to[i])); if (!H) return; const ok = from.map((p, i) => { const q = map3(H, ...p); return Math.hypot(q[0] - to[i][0], q[1] - to[i][1]) < tol ? i : -1; }).filter((i) => i >= 0); if (ok.length > keep.length) { keep = ok; best = H; } };
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  tryFit(from.map((_, i) => i)); for (let k = 0; k < 200 && keep.length < n; k++) { const c = new Set(); while (c.size < 4) c.add(Math.floor(rnd() * n)); tryFit([...c]); }
  if (keep.length < 4) return null; best = homography(keep.map((i) => from[i]), keep.map((i) => to[i]));
  const e = keep.map((i) => { const q = map3(best, ...from[i]); return Math.hypot(q[0] - to[i][0], q[1] - to[i][1]); });
  return { H: best, used: keep.length, error: Math.sqrt(e.reduce((a, x) => a + x * x, 0) / e.length) };
}

// ---- Finding calibration dots: the brightest change between a dark and a lit camera picture.
export function findDot(dark, lit, w, h) {
  let hi = 0; const n = w * h, D = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = i * 4, d = lit[k] + lit[k + 1] + lit[k + 2] - dark[k] - dark[k + 1] - dark[k + 2]; D[i] = d; }
  const B = new Float32Array(n); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; B[i] = (D[i - w - 1] + D[i - w] + D[i - w + 1] + D[i - 1] + D[i] + D[i + 1] + D[i + w - 1] + D[i + w] + D[i + w + 1]) / 9; }
  let at = -1; for (let i = 0; i < n; i++) if (B[i] > hi) { hi = B[i]; at = i; }
  if (hi < 24) return null; // nothing clearly lit up
  // Grow the blob outwards from its brightest point.
  const seen = new Uint8Array(n), q = [at]; seen[at] = 1; let sx = 0, sy = 0, sw = 0, c = 0;
  while (q.length) { const i = q.pop(), x = i % w, y = (i / w) | 0, v = B[i] - hi * 0.4; sx += x * v; sy += y * v; sw += v; c++; for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < n && !seen[j] && B[j] > hi * 0.4) { seen[j] = 1; q.push(j); } }
  if (c > n * 0.12) return null; // the whole room changed, not one dot
  return { x: (sx / sw + 0.5) / w, y: (sy / sw + 0.5) / h, size: c, level: hi };
}
export const DOTS = (() => { const o = []; for (const v of [0.12, 0.5, 0.88]) for (const u of [0.1, 0.37, 0.63, 0.9]) o.push([u, v]); return o; })();
