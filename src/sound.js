// Small synthesised sounds. Silent until the first click, as browsers require.
let ac, out; export const sound = {
  on: true,
  start() { if (ac) { ac.resume(); return; } try { ac = new AudioContext(); out = ac.createGain(); out.gain.value = 0.32; out.connect(ac.destination); } catch { /* no audio here */ } },
  tone(f, dur = 0.3, type = 'sine', vol = 0.3, to = f, delay = 0) { if (!ac || !this.on || ac.state !== 'running') return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02); },
  drop() { const f = 420 + Math.random() * 260; this.tone(f, 0.16, 'sine', 0.22, f * 2.1); this.tone(f * 1.5, 0.12, 'sine', 0.1, f * 2.8, 0.05); },
  bell(i = 0) { const f = 392 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][i % 8] / 12); this.tone(f, 1.6, 'sine', 0.22); this.tone(f * 2.01, 0.9, 'sine', 0.08); this.tone(f * 3.02, 0.4, 'sine', 0.04); },
  crystal(i = 0) { this.tone(880 * 2 ** ((i % 6) / 6), 0.35, 'triangle', 0.13); },
  thud() { this.tone(130, 0.35, 'sine', 0.5, 42); this.tone(210, 0.12, 'square', 0.05, 70); },
  whoosh() { this.tone(240, 0.22, 'sine', 0.1, 520); },
};
