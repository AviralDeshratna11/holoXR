// Lines the projector, the camera and the floor up with each other. No browser APIs.
// "uv" is a place in the projector's picture: 0..1 from its top-left corner.
import { homography, robustHomography, map3, inv3, mul3 } from './projection.js';
export const PLAY = { w: 3.2, h: 2 };
export const corners = (w = PLAY.w, h = PLAY.h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
export const UPRIGHT = [[0, 1], [1, 1], [1, 0], [0, 0]], TURNED = [[1, 0], [0, 0], [0, 1], [1, 1]];
export const fromCorners = (uv) => homography(corners(), uv); // play area -> projector picture

const inside = (q, x, y) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (Math.abs(c) < 1e-9) continue; if (s && Math.sign(c) !== s) return false; s = Math.sign(c); } return true; };
// The biggest play area, up to its full size, that the projector's light can cover.
export function largestArea(quad, max = PLAY.w, ratio = PLAY.h / PLAY.w) {
  const xs = quad.map((q) => q[0]), ys = quad.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mx = xs.reduce((a, b) => a + b) / 4, my = ys.reduce((a, b) => a + b) / 4; let best = null;
  const fits = (cx, cy, w) => corners(w, w * ratio).every(([a, b]) => inside(quad, cx + a, cy + b));
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const cx = x0 + ((x1 - x0) * i) / 40, cy = y0 + ((y1 - y0) * j) / 40; let lo = best ? best.w - 0.02 : 0.3, hi = max; if (!fits(cx, cy, lo)) continue; if (fits(cx, cy, hi)) lo = hi; else for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (fits(cx, cy, m)) lo = m; else hi = m; } const off = Math.hypot(cx - mx, cy - my), score = lo - off * 0.05; if (!best || score > best.score) best = { x: cx, y: cy, w: lo, score }; }
  return best && { x: best.x, y: best.y, w: best.w, h: best.w * ratio };
}
// Depth camera: dots seen in its picture, plus the floor it measured, give real metres directly.
// seen: [{ uv, x, y }] with x, y as 0..1 of the camera picture. pose: from fitFloor.
export function calibrateDepth(seen, img, pose) {
  const floor = seen.map(({ x, y }) => { const r = [(x * img.w - img.cx) / img.f, (y * img.h - img.cy) / img.f, 1], d = pose.R.map((q) => q[0] * r[0] + q[1] * r[1] + q[2] * r[2]), k = -pose.t[2] / d[2]; return [d[0] * k, d[1] * k]; });
  const fit = robustHomography(seen.map((s) => s.uv), floor, 0.03); if (!fit || fit.used < 6) return null;
  const area = largestArea([[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => map3(fit.H, ...p))); if (!area || area.w < 0.6) return null; const k = area.w / PLAY.w;
  return { out: mul3(inv3(fit.H), [k, 0, area.x, 0, k, area.y, 0, 0, 1]), area, scale: k, error: fit.error, used: fit.used, place: { x: -area.x, y: -area.y } };
}
// Ordinary camera: the corners were matched by hand, so the dots carry that over to the camera.
export function calibratePicture(seen, out) { const fit = robustHomography(seen.map((s) => [s.x, s.y]), seen.map((s) => map3(inv3(out), ...s.uv)), 0.05); return fit && fit.used >= 6 ? { toFloor: fit.H, error: fit.error, used: fit.used } : null; }
