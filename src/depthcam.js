// A simulated ZED 2i on the projector unit. It looks down at the play area and sees the floor
// and whoever stands on it, with the same optics and depth error as the real camera.
export const ZED = { f: 529.8, w: 1280, h: 720, baseline: 0.12 }; // 2.1 mm lens in HD720
export const MOUNT = { x: 0, y: 1.8, z: 1.7, tilt: (28 * Math.PI) / 180 };

let seed = 99; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.2831853 * rnd());

export class DepthCam {
  constructor(step = 2, mount = MOUNT) {
    this.f = ZED.f / step; this.w = Math.floor(ZED.w / step); this.h = Math.floor(ZED.h / step); this.cx = this.w / 2; this.cy = this.h / 2; this.mount = mount;
    this.depth = new Float32Array(this.w * this.h); this.out = new Uint16Array(this.w * this.h);
    const c = Math.cos(mount.tilt), s = Math.sin(mount.tilt); this.right = [-1, 0, 0]; this.down = [0, s, -c]; this.fwd = [0, -c, -s]; // image axes in the floor frame
    this.floor = new Float32Array(this.w * this.h); for (let v = 0; v < this.h; v++) for (let u = 0; u < this.w; u++) { const k = this.fwd[2] + ((v + 0.5 - this.cy) / this.f) * this.down[2]; const d = k < -1e-3 ? -mount.z / k : 0; this.floor[v * this.w + u] = d > 0 && d < 9 ? d : 0; }
    this.noise = new Float32Array(this.w * this.h);
  }
  // meshes: [{ P: floor-frame xyz, T: triangle indices }]. Fills `out` with depth in millimetres, 0 = nothing seen.
  see(meshes, noise = 1) {
    const { depth: Z, w, h, f, cx, cy, mount: m, down, fwd } = this; Z.set(this.floor);
    for (const { P, T } of meshes) {
      const n = P.length / 3; if (!this.X || this.X.length < n * 3) this.X = new Float32Array(n * 3); const X = this.X;
      for (let i = 0; i < n; i++) { const x = P[i * 3] - m.x, y = P[i * 3 + 1] - m.y, z = P[i * 3 + 2] - m.z, d = y * fwd[1] + z * fwd[2]; X[i * 3] = cx - (x * f) / d; X[i * 3 + 1] = cy + ((y * down[1] + z * down[2]) * f) / d; X[i * 3 + 2] = d > 0.2 ? 1 / d : -1; }
      for (let t = 0; t < T.length; t += 3) {
        const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; if (X[a + 2] < 0 || X[b + 2] < 0 || X[c + 2] < 0) continue;
        const ax = X[a], ay = X[a + 1], bx = X[b], by = X[b + 1], qx = X[c], qy = X[c + 1], A = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax); if (Math.abs(A) < 1e-9) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, qx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, qx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, qy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, qy) - 0.5));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, u = ((bx - px) * (qy - py) - (by - py) * (qx - px)) / A, v = ((qx - px) * (ay - py) - (qy - py) * (ax - px)) / A, s = 1 - u - v; if (u < 0 || v < 0 || s < 0) continue; const d = 1 / (u * X[a + 2] + v * X[b + 2] + s * X[c + 2]), i = y * w + x; if (!Z[i] || d < Z[i]) Z[i] = d; }
      }
    }
    // Stereo error: about a quarter of a pixel of disparity, partly shared by neighbouring pixels.
    const { out, noise: N } = this, fb = ZED.f * ZED.baseline, bw = Math.ceil(w / 4) + 1, bh = Math.ceil(h / 4) + 1, B = Array.from({ length: bw * bh }, gauss);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, d = Z[i]; if (!d) { out[i] = 0; continue; } const gx = x / 4, gy = y / 4, X0 = gx | 0, Y0 = gy | 0, tx = gx - X0, ty = gy - Y0, q = Y0 * bw + X0, soft = (B[q] * (1 - tx) + B[q + 1] * tx) * (1 - ty) + (B[q + bw] * (1 - tx) + B[q + bw + 1] * tx) * ty; if (noise && x && x < w - 1 && Math.abs(Z[i - 1] - Z[i + 1]) > 0.15 && rnd() < 0.4) { out[i] = 0; continue; } out[i] = Math.round((fb / (fb / d + noise * (0.2 * soft + 0.12 * gauss()))) * 1000); }
    return { w, h, f, cx, cy, depth: out };
  }
}
