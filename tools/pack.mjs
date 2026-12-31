// Packs each world's model.json into model.bin with meshoptimizer: triangles reordered for the
// graphics card's vertex cache, then every buffer compressed. The page loads model.bin when it is
// there and falls back to model.json. model.json stays the source the Isaac scene and tools read.
//
//   npm install            (meshoptimizer is a dev dependency)
//   node tools/pack.mjs    or: npm run pack
//
// model.bin layout: "FLM1", u32 header length, header JSON, padding to 4 bytes, then the buffers.
import fs from 'fs';
import { MeshoptEncoder as E } from 'meshoptimizer';
await E.ready;

const worlds = process.argv.slice(2).length ? process.argv.slice(2) : ['room', 'garden', 'canyon'];
const pad4 = (n) => (n + 3) & ~3;

for (const world of worlds) {
  const src = new URL(`../assets/${world}/model.json`, import.meta.url);
  if (!fs.existsSync(src)) { console.log(world, 'has no model.json, skipped'); continue; }
  const j = JSON.parse(fs.readFileSync(src)), blobs = [], meshes = [];
  let at = 0;
  const add = (bytes) => { const r = [at, bytes.length]; blobs.push(bytes); at += pad4(bytes.length); return r; };
  for (const m of j.meshes) {
    const n = m.p.length / 3, idx = new Uint32Array(m.i);
    for (const v of m.p) if (v < 0 || v > 65535 || !Number.isInteger(v)) throw new Error(`${world}/${m.name}: position ${v} does not fit 16 bits`);
    for (const v of m.uv) if (v < 0 || v > 65535 || !Number.isInteger(v)) throw new Error(`${world}/${m.name}: uv ${v} does not fit 16 bits`);
    // Vertex cache and fetch order: smaller buffers and faster drawing.
    const [remap, count] = E.reorderMesh(idx, true, true);
    const pos = new Uint16Array(count * 4), nrm = new Int8Array(count * 4), uv = new Uint16Array(count * 2);
    for (let v = 0; v < n; v++) {
      const k = remap[v]; if (k === 0xffffffff) continue; // a vertex no triangle uses
      pos.set([m.p[v * 3], m.p[v * 3 + 1], m.p[v * 3 + 2], 0], k * 4);
      nrm.set([Math.max(-127, Math.min(127, m.n[v * 3])), Math.max(-127, Math.min(127, m.n[v * 3 + 1])), Math.max(-127, Math.min(127, m.n[v * 3 + 2])), 0], k * 4);
      uv.set([m.uv[v * 2], m.uv[v * 2 + 1]], k * 2);
    }
    const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    meshes.push({
      name: m.name, tex: m.tex, at: m.at, min: m.min, size: m.size, q: m.q, count, tris: idx.length / 3,
      pos: add(E.encodeVertexBuffer(bytes(pos), count, 8)),
      nrm: add(E.encodeVertexBuffer(bytes(nrm), count, 4)),
      uv: add(E.encodeVertexBuffer(bytes(uv), count, 4)),
      idx: add(E.encodeIndexBuffer(bytes(idx), idx.length, 4)),
    });
  }
  const head = Buffer.from(JSON.stringify({ info: j.info, meshes }));
  const start = pad4(8 + head.length), out = Buffer.alloc(start + at);
  out.write('FLM1', 0, 'ascii'); out.writeUInt32LE(head.length, 4); head.copy(out, 8);
  let o = start; for (const b of blobs) { out.set(b, o); o += pad4(b.length); }
  const dst = new URL(`../assets/${world}/model.bin`, import.meta.url);
  fs.writeFileSync(dst, out);
  console.log(`${world}: ${(fs.statSync(src).size / 1e6).toFixed(1)} MB json -> ${(out.length / 1e6).toFixed(2)} MB bin`);
}
