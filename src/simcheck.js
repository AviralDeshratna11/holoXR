// End-to-end check for simulation runs (Isaac Sim or the bridge's stand-in). The studio knows where
// the virtual person's feet really landed; the camera pipeline reports where it felt them. Matching
// the two gives detection rate, false steps, position error and latency of the whole loop.
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

export class SimCheck {
  // radius: metres a detected step may be from the true one; window: ms it may arrive after it.
  // minMove: a true step counts only if that foot moved this far, the rule touch.js uses to ignore shuffling.
  constructor({ radius = 0.15, window = 1000, early = 120, minMove = 0.11 } = {}) { this.radius = radius; this.window = window; this.early = early; this.minMove = minMove; this.reset(); }
  reset() { this.truth = []; this.found = []; this.matched = 0; this.errors = []; this.lags = []; this.extra = 0; this.frames = 0; this.start = null; this.last = null; this.feet = {}; this.shuffles = 0; }
  // t: ms on one clock (performance.now()).
  addTruth(events, t) {
    for (const e of events) { if (e.type !== 'step') continue; const k = e.side || '?', was = this.feet[k]; this.feet[k] = [e.x, e.y]; if (was && Math.hypot(e.x - was[0], e.y - was[1]) < this.minMove) { this.shuffles++; continue; } this.truth.push({ t, x: e.x, y: e.y, used: false }); } this.start ??= t; this.last = t; this.settle(t); }
  addFound(events, t) { for (const e of events) if (e.type === 'step') this.found.push({ t, x: e.x, y: e.y }); this.settle(t); }
  frame() { this.frames++; }
  // Match detections to truth once the window for them has passed.
  settle(now) {
    const keep = [];
    for (const f of this.found) {
      let best = null, bd = Infinity;
      for (const g of this.truth) { if (g.used || f.t < g.t - this.early || f.t > g.t + this.window) continue; const d = Math.hypot(f.x - g.x, f.y - g.y); if (d < this.radius && d < bd) { bd = d; best = g; } }
      if (best) { best.used = true; this.matched++; this.errors.push(bd); this.lags.push(Math.max(0, f.t - best.t)); }
      else if (now - f.t > this.window) this.extra++;
      else keep.push(f); // a true step may still arrive for it
    }
    this.found = keep;
    // Forget truth that can no longer be matched, but keep count of it.
    this.missed = (this.missed || 0) + this.truth.filter((g) => !g.used && now - g.t > this.window + 200).length;
    this.truth = this.truth.filter((g) => !g.used && now - g.t <= this.window + 200);
  }
  summary() {
    const total = this.matched + (this.missed || 0) + this.truth.length, secs = this.start != null && this.last != null ? (this.last - this.start) / 1000 : 0;
    return {
      trueSteps: total, detected: this.matched, falseSteps: this.extra,
      detectionRate: total ? +(this.matched / total).toFixed(3) : 0,
      precision: this.matched + this.extra ? +(this.matched / (this.matched + this.extra)).toFixed(3) : 0,
      errorMeanCm: +(mean(this.errors) * 100).toFixed(1), errorP90Cm: +(pct(this.errors, 0.9) * 100).toFixed(1),
      latencyMeanMs: Math.round(mean(this.lags)), latencyP90Ms: Math.round(pct(this.lags, 0.9)),
      depthFps: secs > 0 ? +(this.frames / secs).toFixed(1) : 0, seconds: Math.round(secs), shufflesIgnored: this.shuffles,
    };
  }
}
