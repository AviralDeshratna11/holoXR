import test from 'node:test'; import assert from 'node:assert/strict';
import { cleanProfile, DEFAULT_PROFILE } from '../src/rehab/profile.js';
import { Level } from '../src/rehab/adapt.js';
import { StepLog, footSide, symmetry } from '../src/rehab/gait.js';
import { Session, Rehab, History } from '../src/rehab/session.js';

test('profiles are cleaned: bad values fall back, names are trimmed of odd characters', () => {
  const p = cleanProfile({ id: '<script>P-01', reach: 5, pace: -1, side: 'up', minutes: 'x', jumps: 1 });
  assert.equal(p.id, 'scriptP-01'); assert.equal(p.reach, 0.8); assert.equal(p.pace, 0); assert.equal(p.side, 'none'); assert.equal(p.minutes, DEFAULT_PROFILE.minutes); assert.equal(p.jumps, true);
  assert.deepEqual(cleanProfile(), { ...DEFAULT_PROFILE });
});

test('the level settles where most repetitions succeed', () => {
  // A simulated patient who succeeds with probability falling as the level rises.
  let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const L = new Level(1); let ok = 0, n = 0;
  for (let i = 0; i < 4000; i++) { const p = 1 - L.value / 11, hit = rnd() < p; if (i > 500) { ok += hit; n++; } L.result(hit); }
  const rate = ok / n; assert.ok(rate > 0.6 && rate < 0.85, `success ${rate}`); assert.ok(L.history.length > 10);
  const M = new Level(10); M.result(true); M.result(true); M.result(true); assert.equal(M.value, 10); // never above the top
});

test('which foot landed is judged from the body and the walking direction', () => {
  const still = { pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 } }; // facing +y: left is -x
  assert.equal(footSide(-0.1, 0, still), 'left'); assert.equal(footSide(0.1, 0, still), 'right');
  const east = { pos: { x: 0, y: 0 }, vel: { x: 0.8, y: 0 } }; // walking +x: left is +y
  assert.equal(footSide(0.2, 0.1, east), 'left'); assert.equal(footSide(0.2, -0.1, east), 'right');
});

test('step length, cadence and symmetry from alternating strikes', () => {
  const g = new StepLog(); let x = 0;
  for (let i = 0; i < 20; i++) { const left = i % 2 === 0; x += left ? 0.5 : 0.3; g.add(i * 0.5, x, left ? 0.1 : -0.1, left ? 'left' : 'right'); }
  const s = g.summary(); assert.equal(s.steps, 20); assert.equal(s.cadence, 120);
  assert.ok(Math.abs(s.stepLengthLeft - Math.hypot(0.5, 0.2)) < 1e-3, `${s.stepLengthLeft}`); assert.ok(Math.abs(s.stepLengthRight - Math.hypot(0.3, 0.2)) < 1e-3);
  assert.ok(s.stepLengthSymmetry > 30); assert.equal(symmetry(1, 1), 0);
});

test('a session counts only active time, rests on schedule, pauses when the patient leaves, and ends', () => {
  const s = new Session({ minutes: 4, restEvery: 1, restFor: 10 }, 'garden'), me = [{ pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 } }];
  let phases = new Set(); for (let i = 0; i < 59 * 10; i++) phases.add(s.feed(0.1, me, []));
  assert.ok(!phases.has('rest')); for (let i = 0; i < 20; i++) phases.add(s.feed(0.1, me, [])); assert.equal(s.phase, 'rest');
  for (let i = 0; i < 101; i++) s.feed(0.1, me, []); assert.equal(s.phase, 'play'); const before = s.active;
  for (let i = 0; i < 50; i++) s.feed(0.1, [], []); assert.equal(s.phase, 'away'); assert.ok(s.active - before < 2.2, 'time stops soon after they leave');
  for (let i = 0; i < 4000 && s.phase !== 'done'; i++) s.feed(0.1, me, []); assert.equal(s.phase, 'done'); assert.ok(Math.abs(s.active - 240) < 0.2);
});

test('repetitions are recorded with the level, summarised by side, and exported', () => {
  const r = new Rehab({ id: 'P-7', level: 2, restEvery: 0 }); r.start('garden');
  for (let i = 0; i < 6; i++) r.trial({ task: 'reach', ok: i !== 4, rt: 1 + i * 0.1, error: 0.05, dist: 0.3 + i * 0.02, side: i % 2 ? 'left' : 'right', dir: 90 });
  r.trial({ task: 'balance', ok: true, sway: 0.012, side: 'centre' });
  const sum = r.session.summary(); assert.equal(sum.reps, 7); assert.equal(sum.successes, 6); assert.equal(sum.left.reps, 3); assert.equal(sum.balance.holds, 1);
  assert.equal(sum.levelStart, 2); assert.ok(sum.levelEnd >= 2);
  const csv = r.session.toCSV().trim().split('\n'); assert.equal(csv.length, 8); assert.match(csv[0], /^t,task,ok,rt/); assert.match(csv[1], /reach/);
  const s = r.stop(); assert.equal(s.phase, 'done'); assert.equal(r.session, null);
  const mem = {}, store = { get: (k, d) => mem[k] ?? d, set: (k, v) => { mem[k] = v; } }; History.add(store, sum); History.add(store, { ...sum, id: 'P-8' });
  assert.equal(History.of(store, 'P-7').length, 1); History.clear(store, 'P-7'); assert.equal(History.all(store).length, 1);
});

test('without a session the level still follows the player and nothing is recorded', () => {
  const r = new Rehab({ level: 5 }); for (let i = 0; i < 3; i++) r.trial({ ok: true }); assert.equal(r.level.value, 6); assert.equal(r.paused, false); assert.equal(r.feed(0.1, [], []), 'free');
});
