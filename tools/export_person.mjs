// Writes the standing person's surface for the Isaac Sim scene: counts, points, triangles.
import fs from 'fs'; import { StudioInput } from '../src/inputs.js';
const f = new StudioInput().fig, head = new Uint32Array([f.P.length / 3, f.T.length / 3]);
fs.writeFileSync(process.argv[2], Buffer.concat([head, f.P, f.T].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
