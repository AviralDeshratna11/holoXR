// Difficulty that follows the patient: three successes in a row raise the level, two misses in a
// row lower it. This settles where most repetitions succeed, which keeps people motivated.
export class Level {
  constructor(start = 3, min = 1, max = 10) { this.min = min; this.max = max; this.value = Math.min(max, Math.max(min, Math.round(start))); this.wins = 0; this.losses = 0; this.history = [this.value]; }
  // Returns +1, -1 or 0: how the level moved.
  result(ok) {
    if (ok) { this.wins++; this.losses = 0; } else { this.losses++; this.wins = 0; }
    let move = 0;
    if (this.wins >= 3 && this.value < this.max) move = 1;
    else if (this.losses >= 2 && this.value > this.min) move = -1;
    if (move) { this.value += move; this.wins = this.losses = 0; this.history.push(this.value); }
    return move;
  }
  // 0 at the lowest level, 1 at the highest.
  get t() { return (this.value - this.min) / Math.max(1, this.max - this.min); }
}
