// The person's body surface in the floor frame, for the studio view, the simulated camera and exports.
import { Body } from './body.js';
import { Person } from './person.js';
export class Figure {
  constructor(height = 1.72, cell = 0.02) { this.person = new Person(height); this.body = new Body({ b: this.person.b, p: { height, girth: 1 } }, cell); this.T = this.body.tris; this.P = new Float32Array(this.body.count * 3); }
  pose() {
    const J = this.person.joints(), { person: q } = this, c = Math.cos(q.face), s = Math.sin(q.face), K = {}; // into a frame where the person faces +z and y is up
    for (const k in J) { const x = J[k][0] - q.pos[0], y = J[k][1] - q.pos[1]; K[k] = [-x * s + y * c, J[k][2], x * c + y * s]; }
    const B = this.body.pose(K), { P } = this; for (let i = 0; i < P.length; i += 3) { const l = B[i], f = B[i + 2]; P[i] = q.pos[0] + f * c - l * s; P[i + 1] = q.pos[1] + f * s + l * c; P[i + 2] = B[i + 1]; }
    return this;
  }
}
