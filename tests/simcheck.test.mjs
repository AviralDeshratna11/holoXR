import test from 'node:test'; import assert from 'node:assert/strict';
import { SimCheck } from '../src/simcheck.js';

test('true and detected steps are matched by place and time', () => {
  const c = new SimCheck(); let t = 0;
  for (let i = 0; i < 20; i++) {
    t += 500; c.addTruth([{ type: 'step', side: i % 2 ? 'L' : 'R', x: i * 0.2, y: 0 }], t);
    // 18 of 20 found, 2 cm off, 150 ms late; one stray detection far away.
    if (i !== 5 && i !== 9) c.addFound([{ type: 'step', x: i * 0.2 + 0.02, y: 0 }], t + 150);
    if (i === 12) c.addFound([{ type: 'step', x: 1.4, y: 0.9 }], t + 10);
    c.frame();
  }
  c.addTruth([], t + 2000); c.addFound([], t + 2000);
  const s = c.summary();
  assert.equal(s.trueSteps, 20); assert.equal(s.detected, 18); assert.equal(s.falseSteps, 1);
  assert.equal(s.detectionRate, 0.9); assert.ok(Math.abs(s.errorMeanCm - 2) < 0.1); assert.equal(s.latencyMeanMs, 150);
});

test('a detection that arrives too late counts as false, and its true step as missed', () => {
  const c = new SimCheck({ window: 300 }); c.addTruth([{ type: 'step', x: 0, y: 0 }], 0); c.addFound([{ type: 'step', x: 0, y: 0 }], 900); c.addTruth([], 2000); c.addFound([], 2000);
  const s = c.summary(); assert.equal(s.detected, 0); assert.equal(s.falseSteps, 1); assert.equal(s.trueSteps, 1);
});

test('small re-plants of the same foot are not counted as steps, as the tracker ignores them', () => {
  const c = new SimCheck(); c.addTruth([{ type: 'step', side: 'L', x: 0, y: 0 }], 0); c.addTruth([{ type: 'step', side: 'L', x: 0.05, y: 0 }], 400); c.addTruth([{ type: 'step', side: 'L', x: 0.4, y: 0 }], 800); c.addTruth([], 5000);
  const s = c.summary(); assert.equal(s.trueSteps, 2); assert.equal(s.shufflesIgnored, 1);
});
