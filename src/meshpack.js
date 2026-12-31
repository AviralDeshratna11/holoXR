// Reads model.bin, written by tools/pack.mjs with meshoptimizer. No Three.js here, so tests can use it.
import { MeshoptDecoder as D } from '../vendor/meshopt_decoder.mjs';

// Returns { info, meshes: [{ name, tex, at, position: Float32Array, normal: Int8Array, uv: Float32Array, index }] }
export async function unpack(buffer) {
  await D.ready;
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'FLM1') throw new Error('Not a Floorlight model file');
  const len = view.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len))), base = (8 + len + 3) & ~3;
  const part = ([at, n]) => bytes.subarray(base + at, base + at + n);
  const meshes = head.meshes.map((m) => {
    const n = m.count, pos = new Uint16Array(n * 4), nrm = new Int8Array(n * 4), uvq = new Uint16Array(n * 2), index = new Uint32Array(m.tris * 3);
    D.decodeVertexBuffer(new Uint8Array(pos.buffer), n, 8, part(m.pos));
    D.decodeVertexBuffer(new Uint8Array(nrm.buffer), n, 4, part(m.nrm));
    D.decodeVertexBuffer(new Uint8Array(uvq.buffer), n, 4, part(m.uv));
    D.decodeIndexBuffer(new Uint8Array(index.buffer), index.length, 4, part(m.idx));
    const position = new Float32Array(n * 3), normal = new Int8Array(n * 3), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { position[i * 3 + k] = m.min[k] + (pos[i * 4 + k] / m.q) * m.size[k]; normal[i * 3 + k] = nrm[i * 4 + k]; }
    for (let i = 0; i < n * 2; i++) uv[i] = uvq[i] / m.q;
    return { name: m.name, tex: m.tex, at: m.at, position, normal, uv, index: n > 65535 ? index : new Uint16Array(index) };
  });
  return { info: head.info, meshes };
}
