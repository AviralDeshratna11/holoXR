// Thins out the baked meshes for laptops, keeping their outlines and texture seams.
// node tools/simplify.mjs            after `npm install`; then `npm run pack` to rebuild model.bin
import fs from 'fs'; import { MeshoptSimplifier as S } from 'meshoptimizer'; await S.ready;
const plan = { garden: { garden: [0.5, 0.0012] }, canyon: { gorge: [0.4, 0.004], path: [0.35, 0.0015] }, room: { room: [0.6, 0.001], unit: [0.7, 0.0004] } };
for (const [world, parts] of Object.entries(plan)) {
  const file = new URL(`../assets/${world}/model.json`, import.meta.url); if (!fs.existsSync(file)) continue; const j = JSON.parse(fs.readFileSync(file)); if (j.thin) { console.log(world, 'is already thin'); continue; }
  for (const m of j.meshes) {
    const p = parts[m.name]; if (!p) continue; const n = m.p.length / 3, P = new Float32Array(m.p.map((v, i) => m.min[i % 3] + (v / m.q) * m.size[i % 3])), A = new Float32Array(n * 5); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) A[i * 5 + k] = m.n[i * 3 + k] / 127; A[i * 5 + 3] = m.uv[i * 2] / m.q; A[i * 5 + 4] = m.uv[i * 2 + 1] / m.q; }
    const before = m.i.length / 3, scale = S.getScale(P, 3), [out, err] = S.simplifyWithAttributes(new Uint32Array(m.i), P, 3, A, 5, [0.05, 0.05, 0.05, 4, 4], null, Math.floor((m.i.length * p[0]) / 3) * 3, p[1] / scale, []);
    const map = new Map(), np = [], nn = [], nu = []; m.i = Array.from(out, (v) => { let q = map.get(v); if (q === undefined) { q = map.size; map.set(v, q); np.push(m.p[v * 3], m.p[v * 3 + 1], m.p[v * 3 + 2]); nn.push(m.n[v * 3], m.n[v * 3 + 1], m.n[v * 3 + 2]); nu.push(m.uv[v * 2], m.uv[v * 2 + 1]); } return q; }); m.p = np; m.n = nn; m.uv = nu; console.log(world, m.name, before, '->', out.length / 3, 'triangles, error', (err * scale * 1000).toFixed(1), 'mm');
  }
  j.thin = true; fs.writeFileSync(file, JSON.stringify(j)); console.log(world, (fs.statSync(file).size / 1e6).toFixed(1), 'MB');
}
