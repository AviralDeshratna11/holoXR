// Camera and floor geometry. No browser APIs here, so tests can run it in Node.
//
// World frame (three.js convention, metres): the camera sits at (0, height, 0)
// and looks along -Z, tilted down by `tilt` radians. The floor is y = 0.
// Image points are normalised: xn, yn in [-1, 1], +x right, +y up.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class FloorCamera {
  constructor({ aspect = 16 / 9, lens = 66, tilt = 10, height = 1 } = {}) {
    Object.assign(this, { aspect, lens, tilt, height });
    this.update();
  }
  // lens = field of view in degrees along the longer side of the picture.
  update() {
    const long = Math.tan((this.lens * Math.PI) / 360);
    this.tu = this.aspect >= 1 ? long : long * this.aspect;
    this.tv = this.tu / this.aspect;
    const t = (this.tilt * Math.PI) / 180;
    this.cos = Math.cos(t);
    this.sin = Math.sin(t);
    return this;
  }
  get vfov() { return (Math.atan(this.tv) * 360) / Math.PI; }
  ray(xn, yn) {
    const y = yn * this.tv;
    return { x: xn * this.tu, y: y * this.cos - this.sin, z: -y * this.sin - this.cos };
  }
  // Where the line of sight through an image point meets the floor.
  floorHit(xn, yn) {
    const d = this.ray(xn, yn);
    if (d.y > -0.02) return null; // at or above the horizon
    const t = this.height / -d.y;
    return { x: d.x * t, z: d.z * t };
  }
  // Height above the floor of an image point known to be at world depth z.
  heightAt(xn, yn, z) {
    const d = this.ray(xn, yn);
    return this.height + (z / d.z) * d.y;
  }
  project(x, y, z) {
    const dy = y - this.height;
    const depth = -(z * this.cos) - dy * this.sin; // distance along the view axis
    const up = dy * this.cos - z * this.sin;
    return { xn: x / (depth * this.tu), yn: up / (depth * this.tv), depth };
  }
  viewDepth(z, y = 0) { return -(z * this.cos) - (y - this.height) * this.sin; }
}

// The nose is about 12 cm below the top of the head.
export const NOSE_DROP = 0.12;

// Finds camera tilt and height from people standing on the floor.
// samples: [{fx, fy, nx, ny}] = feet midpoint and nose, normalised image points.
// One position is not enough on its own, so a mild prior on where people put
// their devices fills the gap; walking nearer and farther overrides the prior.
export function solveFloor(samples, { aspect, lens, personHeight = 1.7 }) {
  const cam = new FloorCamera({ aspect, lens });
  const target = personHeight - NOSE_DROP;
  const step = Math.max(1, Math.ceil(samples.length / 60));
  const use = samples.filter((_, i) => i % step === 0);
  const cost = (tilt, height) => {
    cam.tilt = tilt; cam.height = height; cam.update();
    let sum = 0;
    for (const s of use) {
      const hit = cam.floorHit(s.fx, s.fy);
      const e = hit && hit.z > -9 ? (cam.heightAt(s.nx, s.ny, hit.z) - target) / 0.05 : 40;
      sum += Math.min(e * e, 1600);
    }
    return sum + ((height - 1) / 0.35) ** 2 + ((tilt - 8) / 14) ** 2;
  };
  let best = { c: Infinity, tilt: 10, height: 1 };
  let rt = [-20, 60, 2], rh = [0.15, 2.6, 0.1];
  for (let pass = 0; pass < 4; pass++) {
    for (let t = rt[0]; t <= rt[1]; t += rt[2]) {
      for (let h = rh[0]; h <= rh[1]; h += rh[2]) {
        const c = cost(t, h);
        if (c < best.c) best = { c, tilt: t, height: h };
      }
    }
    const dt = rt[2] / 4, dh = rh[2] / 4;
    rt = [best.tilt - dt * 5, best.tilt + dt * 5, dt];
    rh = [Math.max(0.1, best.height - dh * 5), best.height + dh * 5, dh];
  }
  cam.tilt = best.tilt; cam.height = best.height; cam.update();
  const depths = use.map((s) => cam.floorHit(s.fx, s.fy)).filter(Boolean).map((p) => -p.z);
  const spread = depths.length ? Math.max(...depths) - Math.min(...depths) : 0;
  return { tilt: best.tilt, height: best.height, spread };
}

// The largest comfortable play area that is visible in the picture.
export function autoArea(cam) {
  const hit = cam.floorHit(0, -0.93);
  const near = hit ? clamp(-hit.z, 0.7, 4.5) : 3.2;
  const zv = cam.viewDepth(-near);
  const w = clamp(2 * 0.9 * cam.tu * zv, 1.3, 3.2);
  return { w, h: clamp(w * 0.72, 1.2, 2.1), near, visible: !!hit && -hit.z < 4.5 };
}

// Play-area frame: x right, y away from the camera, origin at the centre.
export const worldToArea = (p, a) => ({ x: p.x, y: -p.z - (a.near + a.h / 2) });
export const areaToWorld = (p, a) => ({ x: p.x, z: -(p.y + a.near + a.h / 2) });

// One Euro filter: steady when still, quick when moving.
export class OneEuro {
  constructor(minCutoff = 1.6, beta = 1.2, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0, t: 0 });
  }
  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  next(x, tMs) {
    if (this.x === null) { this.x = x; this.t = tMs; return x; }
    const dt = clamp((tMs - this.t) / 1000, 1e-3, 0.25);
    this.t = tMs;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * ((x - this.x) / dt - this.dx);
    this.x += OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
  reset(x = null) { this.x = x; this.dx = 0; }
}

// Least-squares slope of the last `span` ms of a signal, in units per second.
export class Slope {
  constructor(span = 130) { this.span = span; this.q = []; }
  push(v, t) {
    this.q.push([t, v]);
    while (this.q.length > 2 && t - this.q[0][0] > this.span) this.q.shift();
    const n = this.q.length;
    if (n < 2) return 0;
    let mt = 0, mv = 0;
    for (const [a, b] of this.q) { mt += a / n; mv += b / n; }
    let num = 0, den = 0;
    for (const [a, b] of this.q) { num += (a - mt) * (b - mv); den += (a - mt) ** 2; }
    return den ? (num / den) * 1000 : 0;
  }
  get first() { return this.q.length ? this.q[0][1] : 0; }
}
