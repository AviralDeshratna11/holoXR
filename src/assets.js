// Loads the Blender-built worlds: compact JSON meshes plus textures with the light baked in.
import * as THREE from 'three';
const here = (p) => new URL(`../${p}`, import.meta.url).href;
const tl = new THREE.TextureLoader();

export function texture(path, srgb = true) {
  return new Promise((ok, no) => tl.load(here(path), (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; ok(t); }, undefined, () => no(new Error(`Could not load ${path}`))));
}
export function geometry(m) {
  const g = new THREE.BufferGeometry(), n = m.p.length / 3, P = new Float32Array(n * 3), N = new Int8Array(n * 3), U = new Float32Array(n * 2);
  for (let i = 0; i < n * 3; i++) { P[i] = m.min[i % 3] + (m.p[i] / m.q) * m.size[i % 3]; N[i] = Math.max(-127, Math.min(127, m.n[i])); }
  for (let i = 0; i < n * 2; i++) U[i] = m.uv[i] / m.q;
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(m.i) : new Uint16Array(m.i), 1)); return g;
}
function packedGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setIndex(new THREE.BufferAttribute(m.index, 1)); return g;
}
// The meshoptimizer-packed model (tools/pack.mjs), about a sixth of the JSON's size; the JSON if it is missing.
async function readModel(name) {
  const bin = await fetch(here(`assets/${name}/model.bin`)).catch(() => null);
  if (bin?.ok) { const { unpack } = await import('./meshpack.js'); const j = await unpack(await bin.arrayBuffer()); return { info: j.info, meshes: j.meshes.map((m) => ({ ...m, geometry: packedGeometry(m) })) }; }
  const res = await fetch(here(`assets/${name}/model.json`)); if (!res.ok) throw new Error(`Could not load the ${name} model (${res.status})`);
  const j = await res.json(); return { info: j.info, meshes: j.meshes.map((m) => ({ name: m.name, tex: m.tex, at: m.at, geometry: geometry(m) })) };
}
// Returns { info, parts: { name: { geometry, map, at } } }.
export async function loadWorld(name, say = () => {}) {
  const j = await readModel(name), parts = {}; let n = 0;
  await Promise.all(j.meshes.map(async (m) => { const map = m.tex ? await texture(`assets/${name}/${m.tex}`) : null; parts[m.name] = { geometry: m.geometry, map, at: m.at || [0, 0, 0] }; say(++n / j.meshes.length); }));
  return { info: j.info, parts };
}
export const baked = (part, o = {}) => new THREE.MeshBasicMaterial({ map: part.map, ...o });

// A soft round glow, made once.
let dot; export function glowTexture() { if (dot) return dot; const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(0.6, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return (dot = new THREE.CanvasTexture(c)); }

// Words that lie on the floor, readable by the player.
export class FloorText extends THREE.Mesh {
  constructor(size = 0.12, color = '#fff') { const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; super(new THREE.PlaneGeometry(1, 0.25), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false })); this.c = c; this.color = color; this.size = size; this.renderOrder = 50; this.scale.setScalar((size * 256) / 130 / 0.25 ); this.want = 1; this.material.opacity = 0; }
  set(text, big = '') { const k = text + '|' + big; if (k === this.key) return this; this.key = k; const x = this.c.getContext('2d'); x.clearRect(0, 0, 1024, 256); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = this.color; x.shadowColor = 'rgba(0,0,0,.75)'; x.shadowBlur = 14; x.font = '600 104px "Avenir Next","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif'; const w = x.measureText(text).width; if (w > 980) x.font = `600 ${Math.floor((104 * 980) / w)}px "Avenir Next","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif`; x.fillText(text, 512, 132); this.material.map.needsUpdate = true; return this; }
  fade(on, dt) { this.material.opacity += ((on ? 1 : 0) - this.material.opacity) * (1 - Math.exp(-dt * 6)); this.visible = this.material.opacity > 0.01; }
}
// Little lights that fly up and fade.
export class Sparks extends THREE.Points {
  constructor(n = 260) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-99), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); super(g, new THREE.PointsMaterial({ size: 0.035, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.frustumCulled = false; this.v = Array.from({ length: n }, () => ({ life: 0, v: [0, 0, 0], c: [1, 1, 1], g: 0 })); this.k = 0; }
  burst(p, color, n = 24, speed = 0.7, up = 0.8, g = -0.9) { const c = new THREE.Color(color), P = this.geometry.attributes.position; for (let i = 0; i < n; i++) { const k = this.k = (this.k + 1) % this.v.length, a = Math.random() * 6.283, r = speed * Math.sqrt(Math.random()); Object.assign(this.v[k], { life: 1, rate: 0.7 + Math.random() * 0.9, v: [Math.cos(a) * r, Math.sin(a) * r, up * (0.4 + Math.random())], c: [c.r, c.g, c.b], g }); P.setXYZ(k, p[0], p[1], p[2] || 0.02); } }
  update(dt) { const P = this.geometry.attributes.position, C = this.geometry.attributes.color; this.v.forEach((s, i) => { if (s.life <= 0) { C.setXYZ(i, 0, 0, 0); return; } s.life -= dt * s.rate; s.v[2] += s.g * dt; P.setXYZ(i, P.getX(i) + s.v[0] * dt, P.getY(i) + s.v[1] * dt, P.getZ(i) + s.v[2] * dt); const k = Math.max(0, s.life) ** 1.4 * 1.6; C.setXYZ(i, s.c[0] * k, s.c[1] * k, s.c[2] * k); }); P.needsUpdate = C.needsUpdate = true; }
}
