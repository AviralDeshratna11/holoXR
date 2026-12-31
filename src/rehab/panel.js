// The therapist's panel: the patient's profile, starting and ending a session, the live count,
// the report, and past sessions. Everything is kept in this browser's storage on this PC.
import { cleanProfile, DEFAULT_PROFILE } from './profile.js';
import { History } from './session.js';

const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e; };
const fmt = { reach: (v) => `${Math.round(v * 100)} cm`, pace: (v) => (v < 0.25 ? 'Slow' : v < 0.6 ? 'Steady' : v < 0.85 ? 'Brisk' : 'Fast'), level: (v) => `${v}`, minutes: (v) => `${v} min`, restEvery: (v) => (+v ? `${v} min` : 'Never') };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function download(name, text, type = 'text/plain') { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

export class SessionPanel {
  // rehab: Rehab; store: { get, set }; game(): { key, name } of the world in play.
  constructor({ rehab, store, game, names = {}, say = () => {}, onStart = () => {} }) {
    this.names = names; this.onStart = onStart; this.rehab = rehab; this.store = store; this.game = game; this.say = say; this.root = document.getElementById('session'); this.form = document.getElementById('profile');
    this.fill(rehab.profile);
    this.form.oninput = () => this.read(); this.form.onsubmit = (e) => e.preventDefault();
    this.$('sessStart').onclick = () => this.start(); this.$('sessStop').onclick = () => this.stop(); this.$('sessClose').onclick = () => this.toggle(false);
    this.$('skipRest').onclick = () => this.rehab.session?.skipRest();
    this.history();
  }
  $(id) { return document.getElementById(id); }
  toggle(on = this.root.hidden) { this.root.hidden = !on; if (on) this.history(); }
  fill(p) {
    for (const [k, v] of Object.entries(p)) { const f = this.form.elements[k]; if (!f) continue; if (f instanceof RadioNodeList) f.value = v; else if (f.type === 'checkbox') f.checked = v; else f.value = v; }
    this.outputs();
  }
  outputs() { for (const o of this.form.querySelectorAll('output[data-for]')) { const f = this.form.elements[o.dataset.for]; if (f) o.value = fmt[f.name] ? fmt[f.name](+f.value) : f.value; } }
  read() {
    const F = this.form.elements, raw = { ...this.rehab.profile }; for (const k of Object.keys(DEFAULT_PROFILE)) { const f = F[k]; if (!f) continue; raw[k] = f instanceof RadioNodeList ? f.value : f.type === 'checkbox' ? f.checked : f.type === 'text' ? f.value : +f.value; }
    const p = cleanProfile(raw); this.outputs(); if (!this.rehab.session) this.rehab.setProfile(p); this.store.set('profile', p); this.pending = p; this.history(); return p;
  }
  start() {
    const p = this.read(); this.rehab.setProfile(p); const g = this.game(); this.rehab.start(g.key); this.onStart(); this.form.inert = true; this.$('sessStart').hidden = true; this.$('sessStop').hidden = false; this.$('report').hidden = true; this.$('live').hidden = false; this.say(`Session started for ${p.id}`);
  }
  stop() {
    const s = this.rehab.stop(); this.form.inert = false; this.$('sessStart').hidden = false; this.$('sessStop').hidden = true; this.$('live').hidden = true; if (!s) return null;
    const sum = s.summary(), played = [...new Set(s.trials.map((t) => t.game).filter(Boolean))]; sum.gameName = (played.length ? played : [s.game]).map((k) => this.names[k] || k).join(', '); if (s.trials.length) History.add(this.store, sum); this.report(s, sum); this.history(); this.toggle(true); this.say('Session saved on this computer'); return s;
  }
  // Every frame while a session runs.
  tick() {
    const s = this.rehab.session; if (!s || this.root.hidden) return; const now = performance.now(); if (now - (this.at || 0) < 250) return; this.at = now;
    const sum = s.summary(), phase = { play: 'In play', rest: `Resting, ${Math.ceil(s.restLeft)} s`, away: 'Paused: nobody on the floor', done: 'Finished' }[s.phase];
    this.$('liveTime').textContent = clock(s.left); this.$('liveReps').textContent = sum.reps; this.$('liveOk').textContent = sum.reps ? `${sum.successRate}%` : '–'; this.$('liveLevel').textContent = this.rehab.level.value; this.$('livePhase').textContent = phase; this.$('skipRest').hidden = s.phase !== 'rest';
  }
  report(s, sum) {
    const box = this.$('report'), rows = [
      ['Game', sum.gameName || sum.game], ['Active time', `${sum.activeMinutes} min`], ['Repetitions', `${sum.reps} (${sum.successRate}% successful)`],
      ['Level', `${sum.levelStart} → ${sum.levelEnd}`], ['Reaction time', sum.reactionMean ? `${sum.reactionMean.toFixed(2)} s average` : '–'],
      ['Left side', sideText(sum.left)], ['Right side', sideText(sum.right)],
      ['Steps', sum.gait.steps ? `${sum.gait.steps} (L ${sum.gait.left} / R ${sum.gait.right}), ${sum.gait.cadence} a minute` : '–'],
      ['Step length', sum.gait.stepLengthLeft || sum.gait.stepLengthRight ? `L ${cm(sum.gait.stepLengthLeft)} / R ${cm(sum.gait.stepLengthRight)}, symmetry ${sum.gait.stepLengthSymmetry}%` : '–'],
      ['Balance holds', sum.balance.holds ? `${sum.balance.steady} of ${sum.balance.holds} steady, sway ${cm(sum.balance.swayMean)}` : '–'],
    ];
    const stamp = sum.started.slice(0, 16).replace(/[:T]/g, '-'), base = `${sum.id}_${sum.game}_${stamp}`;
    box.replaceChildren(el('h3', { textContent: 'Session report' }), el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
      el('p', { className: 'note', textContent: 'Step sides are estimated from where each foot lands; sway is the body centre seen by the camera, not a force plate.' }),
      el('div', { className: 'row' }, el('button', { textContent: 'Download report', onclick: () => download(`${base}.json`, JSON.stringify(s.toJSON(), null, 1), 'application/json') }), el('button', { textContent: 'Download CSV', onclick: () => download(`${base}.csv`, s.toCSV(), 'text/csv') })));
    box.hidden = false;
  }
  history() {
    const id = (this.pending || this.rehab.profile).id, past = History.of(this.store, id).slice(-8).reverse(), box = this.$('history');
    if (!past.length) { box.replaceChildren(el('p', { className: 'note', textContent: `No sessions saved for ${id} yet.` })); return; }
    const list = el('ol', { className: 'past' }, ...past.map((s) => el('li', {}, el('span', { textContent: `${s.started.slice(0, 10)} · ${s.gameName || s.game}` }), el('span', { textContent: `${s.reps} reps, ${s.successRate}%, level ${s.levelStart}→${s.levelEnd}` }))));
    box.replaceChildren(el('h3', { textContent: `Past sessions for ${id}` }), list, el('div', { className: 'row' }, el('button', { textContent: 'Download all (CSV)', onclick: () => download(`${id}_sessions.csv`, historyCSV(History.of(this.store, id)), 'text/csv') }), el('button', { textContent: 'Forget this patient', onclick: () => { if (confirm(`Delete every saved session for ${id} from this computer?`)) { History.clear(this.store, id); this.history(); } } })));
  }
}
const cm = (m) => `${Math.round(m * 100)} cm`;
const sideText = (s) => (s.reps ? `${s.ok} of ${s.reps}${s.reactionMean ? `, ${s.reactionMean.toFixed(2)} s` : ''}${s.reachMax ? `, reach ${cm(s.reachMax)}` : ''}` : '–');
function historyCSV(list) {
  const cols = ['started', 'game', 'activeMinutes', 'reps', 'successRate', 'levelStart', 'levelEnd', 'reactionMean', 'leftOk', 'leftReps', 'rightOk', 'rightReps', 'steps', 'cadence', 'stepLengthLeft', 'stepLengthRight', 'stepLengthSymmetry', 'swayMean'];
  const row = (s) => [s.started, s.game, s.activeMinutes, s.reps, s.successRate, s.levelStart, s.levelEnd, s.reactionMean, s.left.ok, s.left.reps, s.right.ok, s.right.reps, s.gait.steps, s.gait.cadence, s.gait.stepLengthLeft, s.gait.stepLengthRight, s.gait.stepLengthSymmetry, s.balance.swayMean];
  return [cols.join(','), ...list.map((s) => row(s).join(','))].join('\n') + '\n';
}
