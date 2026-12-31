// Gait measures from foot strikes on the floor. The depth camera does not know which foot is
// which, so the side is judged from where the foot lands against the body and the walking direction.

// facing: unit vector of the way the person faces; with no clear walking direction they face +y.
export function facing(player) {
  const v = player?.vel, s = v ? Math.hypot(v.x, v.y) : 0;
  return s > 0.25 ? { x: v.x / s, y: v.y / s } : { x: 0, y: 1 };
}

// 'left' or 'right': which foot made a strike at (x, y), for a player at player.pos.
export function footSide(x, y, player) {
  const f = facing(player), dx = x - player.pos.x, dy = y - player.pos.y;
  return dx * -f.y + dy * f.x > 0 ? 'left' : 'right'; // the person's left is (-fy, fx)
}

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
// Robinson symmetry index, in %: 0 is perfectly even.
export const symmetry = (l, r) => (l + r > 0 ? (100 * Math.abs(l - r)) / ((l + r) / 2) : 0);

// Collects strikes and works out step length, cadence and left/right balance.
export class StepLog {
  constructor() { this.steps = []; }
  // t in seconds.
  add(t, x, y, side) {
    const prev = this.steps[this.steps.length - 1];
    // A step's length is the distance from the other foot's last strike, if it was recent.
    const length = prev && prev.side !== side && t - prev.t < 2 ? Math.hypot(x - prev.x, y - prev.y) : null;
    const s = { t, x, y, side, length }; this.steps.push(s); return s;
  }
  summary() {
    const L = this.steps.filter((s) => s.side === 'left'), R = this.steps.filter((s) => s.side === 'right');
    const len = (a) => a.map((s) => s.length).filter((v) => v != null), lenL = mean(len(L)), lenR = mean(len(R));
    // Cadence over walking bouts only: gaps of more than 2 s between strikes are not walking.
    let walk = 0, n = 0; for (let i = 1; i < this.steps.length; i++) { const g = this.steps[i].t - this.steps[i - 1].t; if (g < 2) { walk += g; n++; } }
    return {
      steps: this.steps.length, left: L.length, right: R.length,
      stepLengthLeft: +lenL.toFixed(3), stepLengthRight: +lenR.toFixed(3),
      stepLengthSymmetry: +symmetry(lenL, lenR).toFixed(1),
      cadence: walk > 0 ? Math.round((n / walk) * 60) : 0, // steps a minute while walking
    };
  }
}
