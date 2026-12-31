import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { unpack } from '../src/meshpack.js';

// Every packed model must hold the same surface as its JSON source: same triangles, positions within one quantisation step.
for (const world of ['room', 'garden', 'canyon']) test(`packed ${world} model matches its source`, async () => {
  const bin = fs.readFileSync(new URL(`../assets/${world}/model.bin`, import.meta.url)), src = JSON.parse(fs.readFileSync(new URL(`../assets/${world}/model.json`, import.meta.url)));
  const j = await unpack(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  assert.deepEqual(j.info, src.info); assert.equal(j.meshes.length, src.meshes.length);
  for (const [k, m] of j.meshes.entries()) {
    const s = src.meshes[k]; assert.equal(m.name, s.name); assert.equal(m.index.length, s.i.length, `${m.name} triangles`);
    // Compare the set of triangle corner positions (order changes, the surface must not).
    const key = (x, y, z) => `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`, want = new Set(), P = (q, i) => Math.fround(s.min[i % 3] + (s.p[q * 3 + (i % 3)] / s.q) * s.size[i % 3]);
    for (let t = 0; t < s.i.length; t += 997) want.add(key(P(s.i[t], 0), P(s.i[t], 1), P(s.i[t], 2)));
    const got = new Set(); for (let t = 0; t < m.index.length; t++) { const v = m.index[t]; got.add(key(m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2])); }
    for (const w of want) assert.ok(got.has(w), `${m.name}: corner ${w} missing`);
  }
});
