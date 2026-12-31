// A therapy session: the clock, rests, pausing when the patient steps off, and the record of every
// repetition. Worlds report repetitions through Rehab.trial(); nothing here draws anything.
import { cleanProfile } from './profile.js';
import { Level } from './adapt.js';
import { StepLog, footSide } from './gait.js';

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r3 = (v) => Math.round(v * 1000) / 1000;

export class Session {
  constructor(profile, game, startedAt = Date.now()) {
    this.profile = cleanProfile(profile); this.game = game; this.startedAt = startedAt;
    this.trials = []; this.gait = new StepLog(); this.active = 0; this.phase = 'play'; this.away = 0; this.lastRest = 0; this.restLeft = 0; this.rests = 0;
    this.levelStart = this.profile.level;
  }
  get left() { return Math.max(0, this.profile.minutes * 60 - this.active); }
  // Call every frame. Returns the phase: 'play', 'rest', 'away' or 'done'.
  feed(dt, players, events) {
    const here = players.length > 0, p = this.profile;
    if (this.phase === 'done') return this.phase;
    if (this.phase === 'rest') { this.restLeft -= dt; if (this.restLeft <= 0) { this.phase = 'play'; this.lastRest = this.active; } return this.phase; }
    this.away = here ? 0 : this.away + dt;
    if (this.phase === 'away') { if (here) this.phase = 'play'; return this.phase; }
    if (this.away > 2) { this.phase = 'away'; return this.phase; }
    this.active += dt;
    for (const e of events) if (e.type === 'step' && players[0]) this.gait.add(this.active, e.x, e.y, footSide(e.x, e.y, players[0]));
    if (this.active >= p.minutes * 60) this.phase = 'done';
    else if (p.restEvery > 0 && this.active - this.lastRest >= p.restEvery * 60 && this.left > 45) { this.phase = 'rest'; this.restLeft = p.restFor; this.rests++; }
    return this.phase;
  }
  skipRest() { if (this.phase === 'rest') this.restLeft = 0; }
  end() { this.phase = 'done'; this.endedAt = Date.now(); }
  // r: { task, ok, rt (s), error (m), dir (deg), dist (m), side, level, ...extra }
  trial(r) { this.trials.push({ t: r3(this.active), ...r }); }
  summary() {
    const T = this.trials, ok = T.filter((t) => t.ok), rts = ok.map((t) => t.rt).filter(Number.isFinite), errs = ok.map((t) => t.error).filter(Number.isFinite);
    const side = (s) => { const a = T.filter((t) => t.side === s), g = a.filter((t) => t.ok); return { reps: a.length, ok: g.length, reactionMean: r3(mean(g.map((t) => t.rt).filter(Number.isFinite))), reachMax: r3(Math.max(0, ...g.map((t) => t.dist || 0))) }; };
    const holds = T.filter((t) => t.task === 'balance'), tasks = {}; for (const t of T) { const k = (tasks[t.task] ||= { reps: 0, ok: 0 }); k.reps++; if (t.ok) k.ok++; }
    return {
      id: this.profile.id, game: this.game, started: new Date(this.startedAt).toISOString(), ended: new Date(this.endedAt || Date.now()).toISOString(),
      activeMinutes: +(this.active / 60).toFixed(1), rests: this.rests,
      reps: T.length, successes: ok.length, successRate: T.length ? Math.round((100 * ok.length) / T.length) : 0,
      reactionMean: r3(mean(rts)), reactionMedian: r3(median(rts)), errorMean: r3(mean(errs)),
      levelStart: this.levelStart, levelEnd: T.length ? T[T.length - 1].level : this.levelStart,
      tasks, left: side('left'), right: side('right'), centre: side('centre'),
      balance: { holds: holds.length, steady: holds.filter((t) => t.ok).length, swayMean: r3(mean(holds.map((t) => t.sway).filter(Number.isFinite))) },
      gait: this.gait.summary(), profile: this.profile,
    };
  }
  toJSON() { return { summary: this.summary(), trials: this.trials }; }
  toCSV() {
    const cols = ['t', 'task', 'ok', 'rt', 'error', 'dir', 'dist', 'side', 'level', 'sway', 'speed', 'hits', 'stones', 'game'], esc = (v) => (v == null ? '' : typeof v === 'number' ? String(r3(v)) : `"${String(v).replace(/"/g, '""')}"`);
    return [cols.join(','), ...this.trials.map((t) => cols.map((c) => esc(c === 'ok' ? (t.ok ? 1 : 0) : t[c])).join(','))].join('\n') + '\n';
  }
}

// What the worlds see: the profile, the level, and where repetitions go. Works with or without a
// session running; without one nothing is recorded but the level still follows the player.
export class Rehab {
  constructor(profile) { this.setProfile(profile); this.session = null; }
  setProfile(profile) { this.profile = cleanProfile(profile); this.level = new Level(this.profile.level); }
  get paused() { return !!this.session && this.session.phase !== 'play'; }
  start(game) { this.level = new Level(this.profile.level); this.session = new Session(this.profile, game); return this.session; }
  stop() { const s = this.session; if (s) { s.end(); this.session = null; } return s; }
  feed(dt, players, events) { return this.session ? this.session.feed(dt, players, events) : 'free'; }
  // Returns how the level moved: +1, -1 or 0.
  trial(r) {
    const level = this.level.value, move = this.level.result(!!r.ok);
    if (this.session && this.session.phase === 'play') this.session.trial({ ...r, level, game: this.game || this.session.game });
    return move;
  }
}

// Past sessions, kept on this PC. store: { get(key, default), set(key, value) }.
export const History = {
  all(store) { return store.get('sessions', []); },
  add(store, summary) { const a = [...this.all(store), summary].slice(-200); store.set('sessions', a); return a; },
  of(store, id) { return this.all(store).filter((s) => s.id === id); },
  clear(store, id) { store.set('sessions', this.all(store).filter((s) => s.id !== id)); },
};
