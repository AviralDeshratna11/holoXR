// Turns raw body landmarks into players that games understand.
// No browser APIs here, so tests can run it in Node.
//
// A player, in play-area metres (x right, y away from the camera or up the wall):
//   { id, color, pos:{x,y}, vel:{x,y}, headZ, state:'stand'|'jump'|'crouch',
//     airborneAt, contacts:[{key, x, y, active, fresh}], world:{x,z}|null, armsUp }
// `contacts` are feet on a floor and hands on a wall. `fresh` is true for the one
// frame in which a contact begins, so a game can react once per step or touch.

import { OneEuro, Slope, worldToArea, NOSE_DROP, clamp } from './geometry.js';

export const COLORS = ['#ff7a3c', '#35c9ff', '#c8f04a', '#ffffff'];

const L = { nose: 0, shL: 11, shR: 12, wrL: 15, wrR: 16, ixL: 19, ixR: 20, hipL: 23, hipR: 24,
  anL: 27, anR: 28, heL: 29, heR: 30, toL: 31, toR: 32 };

export const TUNING = {
  jumpHip: 0.85,     // m/s, hips moving up
  jumpFeet: 0.5,     // m/s, slower foot moving up
  jumpMax: 900,      // ms before we assume the landing was missed
  footStill: 0.6,    // m/s, slower than this counts as planted
  footLift: 0.11,    // m, one foot this far above the other is in the air
  crouch: 0.74, rise: 0.82, // share of standing head height
  keepLost: 1500,    // ms to remember someone who disappears
  confirm: 3,        // frames before a new body becomes a player
};

const n = (p) => ({ x: p.x * 2 - 1, y: 1 - p.y * 2, v: p.visibility ?? 1 });
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });

class Point {
  constructor(a, b) { this.fx = new OneEuro(a, b); this.fy = new OneEuro(a, b); }
  next(p, t) { return { x: this.fx.next(p.x, t), y: this.fy.next(p.y, t) }; }
  get vel() { return { x: this.fx.dx, y: this.fy.dx }; }
}

class Player {
  constructor(id, t) {
    this.id = id; this.color = COLORS[(id - 1) % 3];
    this.seen = 0; this.lastSeen = t; this.center = null;
    this.pos = { x: 0, y: 0 }; this.vel = { x: 0, y: 0 };
    this.headZ = 0; this.state = 'stand'; this.airborneAt = -1e9; this.world = null;
    this.contacts = []; this.armsUp = false; this.fullBody = false; this.sample = null;
    this.air = null; this.crouchSince = 0; this.standing = null;
    this.f = { L: new Point(2.2, 1.5), R: new Point(2.2, 1.5), hL: new Point(2, 2), hR: new Point(2, 2),
      pos: new Point(1.6, 1.2), nose: new Point(1.8, 1) };
    this.s = { hip: new Slope(), Ly: new Slope(), Ry: new Slope(), Lx: new Slope(), Rx: new Slope() };
    this.was = {};
  }

  update(lm, world, t, env, events) {
    const p = (i) => n(lm[i]);
    const hip = mid(p(L.hipL), p(L.hipR)), nose = p(L.nose), sh = mid(p(L.shL), p(L.shR));
    this.center = { x: sh.x, y: sh.y };
    const wl = p(L.wrL), wr = p(L.wrR);
    this.armsUp = wl.v > 0.5 && wr.v > 0.5 && wl.y > nose.y + 0.05 && wr.y > nose.y + 0.05;
    const feet = { L: foot(p, L.anL, L.heL, L.toL), R: foot(p, L.anR, L.heR, L.toR) };
    this.fullBody = [feet.L, feet.R].every((q) => q.v > 0.45 && q.y > -0.995 && Math.abs(q.x) < 1);
    this.sample = this.fullBody && nose.y < 0.98 && nose.v > 0.5 ? { fx: (feet.L.x + feet.R.x) / 2, fy: (feet.L.y + feet.R.y) / 2, nx: nose.x, ny: nose.y } : null;
    if (env.mode === 'wall') this.updateWall(p, nose, t, env, events);
    else if (this.fullBody) this.updateFloor(feet, hip, nose, world, t, env, events);
    else this.contacts = []; // feet out of view: say so rather than guess
  }

  updateWall(p, nose, t, env, events) {
    const { area } = env;
    const contacts = [];
    for (const [key, i, w, f] of [['handL', L.ixL, L.wrL, this.f.hL], ['handR', L.ixR, L.wrR, this.f.hR]]) {
      const q = p(i);
      const ok = Math.min(q.v, p(w).v) > 0.5 && Math.abs(q.x) < 1.02 && Math.abs(q.y) < 1.02;
      if (!ok) { this.was[key] = false; continue; }
      const s = f.next(q, t);
      contacts.push({ key, x: (s.x * area.fullW) / 2, y: (s.y * area.fullH) / 2, active: true, fresh: !this.was[key] });
      this.was[key] = true;
    }
    this.contacts = contacts;
    const c = contacts[0] ? contacts.reduce((a, b) => (a.y > b.y ? a : b)) : { x: (nose.x * area.fullW) / 2, y: (nose.y * area.fullH) / 2 };
    this.move(c, t);
    this.state = 'stand';
    emitFresh(this, events);
  }

  updateFloor(feet, hip, nose, world, t, env, events) {
    const { cam, area } = env, T = TUNING;
    const L_ = this.f.L.next(feet.L, t), R_ = this.f.R.next(feet.R, t);
    const lowY = Math.min(L_.y, R_.y);
    // Metres per image unit, at the player's distance.
    const ground = this.air ? this.air.world : cam.floorHit((L_.x + R_.x) / 2, (L_.y + R_.y) / 2);
    if (!ground || ground.z < -9) { this.contacts = []; return; }
    const m = cam.tv * cam.viewDepth(ground.z);
    const vHip = this.s.hip.push(hip.y, t) * m;
    const vy = { L: this.s.Ly.push(feet.L.y, t) * m, R: this.s.Ry.push(feet.R.y, t) * m };
    const vx = { L: this.s.Lx.push(feet.L.x, t) * m * cam.aspect, R: this.s.Rx.push(feet.R.x, t) * m * cam.aspect };

    // Jump: hips and both feet all rise together. Walking away only lifts the
    // feet in the picture, and lifting one knee only moves one foot.
    if (!this.air && vHip > T.jumpHip && Math.min(vy.L, vy.R) > T.jumpFeet) {
      const back = { L: this.s.Ly.first, R: this.s.Ry.first };
      const w = this.world || ground;
      this.air = { t, foot: Math.min(back.L, back.R), world: { ...w }, hx: hip.x };
      this.state = 'jump';
      events.push({ type: 'jump', id: this.id });
    } else if (this.air) {
      const age = t - this.air.t;
      const down = Math.min(feet.L.y, feet.R.y) <= this.air.foot + 0.05 / m;
      if ((age > 180 && down) || age > T.jumpMax) {
        this.air = null; this.state = 'stand';
        events.push({ type: 'land', id: this.id });
      }
    }
    if (this.air) this.airborneAt = t;

    let w;
    if (this.air) w = { x: this.air.world.x + (hip.x - this.air.hx) * m * cam.aspect, z: this.air.world.z };
    else w = ground;
    this.world = w;

    const contacts = [];
    for (const k of ['L', 'R']) {
      const o = k === 'L' ? 'R' : 'L', f = k === 'L' ? L_ : R_;
      const hit = cam.floorHit(f.x, f.y);
      if (!hit) continue;
      // World landmarks have y pointing down, so a raised foot has a smaller y.
      const lift = world ? world[k === 'L' ? L.anR : L.anL].y - world[k === 'L' ? L.anL : L.anR].y : 0;
      const planted = !this.air && lift < T.footLift && Math.hypot(vx[k], vy[k]) < T.footStill;
      const a = worldToArea(hit, area);
      contacts.push({ key: 'foot' + k, ...a, active: planted, fresh: planted && !this.was[k] });
      this.was[k] = planted;
    }
    this.contacts = contacts;
    this.move(worldToArea(w, area), t);

    const ns = this.f.nose.next(nose, t);
    this.headZ = cam.heightAt(ns.x, ns.y, w.z);
    if (this.standing === null) this.standing = env.personHeight - NOSE_DROP;
    if (this.state === 'stand' && !this.air) {
      const lim = env.personHeight;
      this.standing += (clamp(Math.max(this.headZ, this.standing * 0.93), lim * 0.55, lim * 1.2) - this.standing) * 0.02;
    }
    if (!this.air) {
      const share = this.headZ / this.standing;
      if (share < T.crouch) {
        this.crouchSince ||= t;
        if (this.state !== 'crouch' && t - this.crouchSince > 80) { this.state = 'crouch'; events.push({ type: 'crouch', id: this.id }); }
      } else {
        this.crouchSince = 0;
        if (this.state === 'crouch' && share > T.rise) { this.state = 'stand'; events.push({ type: 'rise', id: this.id }); }
      }
    }
    emitFresh(this, events);
    this.lowY = lowY;
  }

  move(p, t) { this.pos = this.f.pos.next(p, t); this.vel = this.f.pos.vel; }
}

function foot(p, an, he, to) {
  const h = p(he), t = p(to), a = p(an);
  return { x: (h.x + t.x) / 2, y: (h.y + t.y) / 2, v: Math.max(Math.min(h.v, t.v), a.v * 0.8) };
}

function emitFresh(pl, events) {
  for (const c of pl.contacts) if (c.fresh) events.push({ type: 'step', id: pl.id, x: c.x, y: c.y });
}

// The pairing with the lowest total cost. Two or three people, so trying them all is quick.
function assign(players, bodies, cost) {
  let best = [], low = Infinity;
  const go = (i, pairs, sum, taken) => {
    if (i === players.length) { if (sum < low) { low = sum; best = pairs; } return; }
    go(i + 1, pairs, sum + 2, taken); // this player was not seen
    bodies.forEach((b, k) => { const c = cost(players[i], b); if (!taken.includes(k) && c < 2) go(i + 1, [...pairs, [players[i], b]], sum + c, [...taken, k]); });
  };
  go(0, [], 0, []);
  return best;
}

// Keeps the same id on the same person from frame to frame.
export class PlayerTracker {
  constructor(max = 2) { this.max = max; this.list = []; }
  reset() { this.list = []; }
  update(poses, t, env) {
    const events = [];
    const bodies = poses.map((q) => {
      const a = n(q.lm[L.shL]), b = n(q.lm[L.shR]);
      const hip = mid(n(q.lm[L.hipL]), n(q.lm[L.hipR])), c = mid(a, b);
      return { ...q, c, size: Math.max(0.02, c.y - hip.y), free: true };
    }).filter((b) => b.c.v > 0.4);
    // Match on where each person was heading and how big they look, not just on
    // who is closest: when two people cross, the closest body is the wrong one.
    const cost = (pl, b) => {
      const dt = Math.min(400, t - pl.lastSeen), px = pl.center.x + pl.drift.x * dt, py = pl.center.y + pl.drift.y * dt;
      const d = Math.hypot(px - b.c.x, py - b.c.y);
      return d > 0.6 ? 9 : d + 1.2 * Math.min(0.6, Math.abs(Math.log(b.size / pl.size)));
    };
    const used = new Set();
    for (const [pl, b] of assign(this.list, bodies, cost)) {
      const dt = Math.max(1, t - pl.lastSeen), k = Math.min(1, dt / 160);
      pl.drift.x += k * ((b.c.x - pl.center.x) / dt - pl.drift.x); pl.drift.y += k * ((b.c.y - pl.center.y) / dt - pl.drift.y);
      pl.size += Math.min(1, dt / 500) * (b.size - pl.size);
      used.add(pl); b.free = false; pl.body = b;
    }
    for (const b of bodies) {
      if (!b.free || this.list.length >= this.max) continue;
      // The model sometimes reports one person twice.
      if (bodies.some((o) => !o.free && Math.hypot(o.c.x - b.c.x, o.c.y - b.c.y) < 0.05 && Math.abs(Math.log(o.size / b.size)) < 0.12)) continue;
      let id = 1; while (this.list.some((p) => p.id === id)) id++;
      const pl = new Player(id, t); pl.body = b; pl.center = b.c; pl.size = b.size; pl.drift = { x: 0, y: 0 };
      this.list.push(pl); used.add(pl); b.free = false;
    }
    for (const pl of this.list) {
      if (used.has(pl)) {
        pl.seen++; pl.lastSeen = t; pl.mask = pl.body.mask ?? -1;
        const mine = [];
        pl.update(pl.body.lm, pl.body.world, t, env, mine);
        if (pl.seen === TUNING.confirm) events.push({ type: 'enter', id: pl.id });
        if (pl.seen >= TUNING.confirm) events.push(...mine);
      } else { pl.mask = -1; for (const c of pl.contacts) c.fresh = false; }
    }
    this.list = this.list.filter((pl) => {
      const keep = t - pl.lastSeen < (pl.seen >= TUNING.confirm ? TUNING.keepLost : 120);
      if (!keep && pl.seen >= TUNING.confirm) events.push({ type: 'leave', id: pl.id });
      return keep;
    });
    return { players: this.list.filter((p) => p.seen >= TUNING.confirm), events };
  }
}
