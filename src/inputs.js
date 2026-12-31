// Where players come from. Each input returns { players, events } in play-area metres:
// x to the player's right, y towards the projector unit, z up.
import { DepthCam, MOUNT } from './depthcam.js';
import { Figure } from './figure.js';
import { TouchTracker, fitFloor, placeFloor } from './touch.js';
import { map3 } from './projection.js';
const none = { players: [], events: [] };

// Runs the touch detection on depth pictures, wherever they come from.
export class DepthInput {
  constructor() { this.touch = new TouchTracker(); this.scale = 1; this.place = { x: 0, y: MOUNT.y, turn: 0 }; this.fits = []; this.pending = []; }
  setArea(cal) { this.scale = cal?.scale ?? 1; this.place = cal ? { ...cal.place, turn: 0 } : { x: 0, y: MOUNT.y, turn: 0 }; this.touch = new TouchTracker(3.2 * this.scale, 2 * this.scale); this.aim(); }
  findFloor() { this.fits = []; this.floor = null; this.pose = null; }
  aim() { if (this.floor) this.pose = placeFloor(this.floor, this.place.x, this.place.y, this.place.turn); }
  feed(img, t, bodies) {
    this.img = img; if (!this.floor) { const f = fitFloor(img); if (f) this.fits.push(f); if (this.fits.length < 5) return none; this.floor = this.fits.sort((a, b) => a.t[2] - b.t[2])[2]; this.aim(); }
    const r = this.touch.update(img, this.pose, t, (bodies || []).map((b) => ({ id: b.id, eye: this.pose.R.map((q, i) => q[0] * b.eye[0] + q[1] * b.eye[1] + q[2] * b.eye[2] + this.pose.t[i]) }))), k = 1 / this.scale;
    return { players: k === 1 ? r.players : r.players.map((p) => ({ ...p, pos: { x: p.pos.x * k, y: p.pos.y * k }, vel: { x: p.vel.x * k, y: p.vel.y * k }, eye: p.eye.map((v) => v * k), contacts: p.contacts.map((c) => ({ ...c, x: c.x * k, y: c.y * k })) })), events: k === 1 ? r.events : r.events.map((e) => ('x' in e ? { ...e, x: e.x * k, y: e.y * k } : e)) };
  }
}

// A person inside the studio view. They act by themselves until you take over.
export class StudioInput {
  constructor() { this.fig = new Figure(1.72, 0.0155); this.fig.person.reset(0, -0.6); this.fig.pose(); this.auto = true; this.sensor = false; this.t = 0; this.last = 0; this.held = none; }
  get person() { return this.fig.person; }
  take() { this.auto = false; this.idle = 0; }
  walk(x, y) { this.take(); this.person.goal = [Math.max(-1.45, Math.min(1.45, x)), Math.max(-1, Math.min(0.85, y))]; }
  update(dt, world, keys) {
    const p = this.person; this.t += dt; if (!this.auto) { this.idle += dt; const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), dy = (keys.up ? 1 : 0) - (keys.down ? 1 : 0); if (dx || dy) { this.idle = 0; p.goal = [Math.max(-1.45, Math.min(1.45, p.pos[0] + dx * 0.4)), Math.max(-1, Math.min(0.85, p.pos[1] + dy * 0.4))]; } if (keys.jump) { p.jump(); keys.jump = false; this.idle = 0; } p.wantCrouch = !!keys.crouch; if (this.idle > 25) this.auto = true; }
    if (this.auto) world.demo(p, this.t); const ev = p.update(dt, world.walkSpeed ?? (world.speed ? 2 : 1.25)); this.fig.pose(); const up = p.hop > 0.04, eye = p.eye;
    const mine = { id: 1, pos: { x: p.pos[0], y: p.pos[1] }, vel: { x: p.vel[0], y: p.vel[1] }, eye, state: up ? 'jump' : p.crouch > 0.6 ? 'crouch' : 'stand', contacts: ['L', 'R'].map((s) => { const f = p.foot[s]; return { key: s, x: f.x + 0.06 * Math.cos(f.a), y: f.y + 0.06 * Math.sin(f.a), active: f.down && !up, fresh: false }; }) };
    const truth = { players: [mine], events: ev.map((e) => ({ ...e, id: 1, x: e.type === 'step' ? e.x + 0.06 * Math.cos(p.face) : p.pos[0], y: e.type === 'step' ? e.y + 0.06 * Math.sin(p.face) : p.pos[1] })) };
    if (!this.sensor) return truth;
    // Let the simulated ZED watch, and use only what the touch detection makes of its picture.
    if (!this.cam) { this.cam = new DepthCam(3); this.depth = new DepthInput(); } let events = []; if (this.t - this.last >= 1 / 20) { this.last = this.t; const r = this.depth.feed(this.cam.see([{ P: this.fig.P, T: this.fig.T }]), this.t * 1000); this.held = r; events = r.events; } return { players: this.held.players, events };
  }
}

// The real ZED 2i, or the one in Isaac Sim, through bridge/zed_bridge.py.
export class ZedInput {
  constructor(status = () => {}) { this.status = status; this.depth = new DepthInput(); this.held = none; this.count = 0; this.url = 'ws://localhost:8765'; }
  open(url = this.url) {
    this.url = url; this.closed = false; this.status('Looking for the camera bridge…'); let ws; try { ws = new WebSocket(url); } catch { this.status('This page cannot reach the bridge. Run the studio from your PC.', true); return; } this.ws = ws; ws.binaryType = 'arraybuffer'; ws.onopen = () => { ws.send(JSON.stringify({ role: 'studio' })); this.status('Connected. Finding the floor…'); };
    ws.onclose = () => { if (this.closed) return; this.status('No camera bridge yet. Start it with "Start with ZED".', true); this.held = none; this.timer = setTimeout(() => this.open(url), 2500); };
    ws.onmessage = (m) => { if (typeof m.data === 'string') { const j = JSON.parse(m.data); if (j.bodies) this.bodies = j.bodies; if ('watchers' in j) this.watchers = j.watchers; if (j.error) this.status(j.error, true); return; } const v = new DataView(m.data), type = v.getUint32(4, true), w = v.getUint32(8, true), h = v.getUint32(12, true), img = { w, h, f: v.getFloat32(16, true), cx: v.getFloat32(20, true), cy: v.getFloat32(24, true) }, t = v.getFloat64(32, true); if (v.getUint32(0, true) !== 0x3144455a) return; if (type === 1) { img.depth = new Uint16Array(m.data, 40); this.latest = { img, t }; ws.send('{"got":1}'); } else if (type === 2) { this.picture?.({ w, h, grey: new Uint8Array(m.data, 40) }); this.picture = null; } };
  }
  // One grey camera picture, for calibration.
  snap() { return new Promise((ok, no) => { if (this.ws?.readyState !== 1) return no(new Error('The camera bridge is not connected')); const stop = setTimeout(() => no(new Error('The camera sent no picture')), 8000); this.picture = (p) => { clearTimeout(stop); const rgba = new Uint8ClampedArray(p.w * p.h * 4); for (let i = 0; i < p.w * p.h; i++) rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = p.grey[i]; ok({ w: p.w, h: p.h, data: rgba }); }; this.ws.send(JSON.stringify({ snap: 1 })); }); }
  send(blob) { if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 4e5) this.ws.send(blob); }
  // Works on the newest depth picture only, so a slow PC skips pictures instead of falling behind.
  update() {
    if (!this.latest) return { players: this.held.players, events: [] }; const { img, t } = this.latest, had = !!this.depth.floor; this.latest = null; this.held = this.depth.feed(img, t, this.bodies); this.count++;
    if (!had && this.depth.floor) this.status(`Camera ready, ${this.depth.floor.t[2].toFixed(2)} m above the floor`); else if (!this.depth.floor && this.count % 90 === 60) this.status('The camera cannot see enough floor. Tilt it down.', true); return this.held;
  }
  close() { this.closed = true; clearTimeout(this.timer); this.ws?.close(); }
}

// Any ordinary camera. Less exact than the ZED, but every laptop has one.
export class WebcamInput {
  constructor(status = () => {}) { this.status = status; this.held = none; this.new = []; this.samples = []; this.height = 1.7; }
  async open() {
    const [{ CameraFeed }, { BodyTracker }, pl, geo] = await Promise.all([import('./webcam/camera.js'), import('./webcam/tracker.js'), import('./webcam/players.js'), import('./webcam/geometry.js')]); this.geo = geo; this.feed = new CameraFeed(); this.status('Waiting for the camera…'); await this.feed.open(); this.status('Loading body tracking…'); this.body = new BodyTracker(); this.body.wantMasks = false; await this.body.init((k) => this.status(`Loading body tracking ${Math.round(Math.min(1, k) * 100)}%`)); this.people = new pl.PlayerTracker(2); this.cam = new geo.FloorCamera({ aspect: this.feed.canvas.width / this.feed.canvas.height, tilt: 8, height: 1 }); this.area = geo.autoArea(this.cam); this.status('Step back until your feet are in view');
  }
  // toFloor: camera picture -> play area, from calibration. Without it the view is estimated from your body.
  setFloor(toFloor) { this.toFloor = toFloor; this.adapt = null; }
  env() {
    if (!this.toFloor) return { cam: this.cam, area: this.area };
    if (!this.adapt) { const H = this.toFloor, mir = this.feed.mirror, uv = (x, y) => map3(H, mir ? (1 - x) / 2 : (x + 1) / 2, (1 - y) / 2), scale = (x, y) => { const a = uv(x - 0.02, y), b = uv(x + 0.02, y); return Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.04; }, asp = this.cam.aspect; let near = 1; this.adapt = { aspect: asp, tv: 1, floorHit: (x, y) => { const p = uv(x, y); near = scale(x, y) / asp; return Math.abs(p[0]) < 6 && Math.abs(p[1]) < 6 ? { x: p[0], z: p[1] - 4 } : null; }, viewDepth: () => near, heightAt: (x, y) => { const f = this.footY ?? -0.8; return (y - f) * near * 1.05; } }; } return { cam: this.adapt, area: { w: 3.2, h: 2, near: 3, fullW: 3.2, fullH: 2 } };
  }
  update(dt, world, keys, now) {
    if (!this.body?.lm || !this.feed.grab()) return this.take(); const r = this.body.detect(this.feed.canvas, now); if (!r) return this.take(); const e = this.env(), out = this.people.update(r.poses, now, { ...e, mode: 'floor', personHeight: this.height }), cal = !!this.toFloor;
    for (const p of out.players) { if (p.sample) this.footY = p.sample.fy; if (p.sample && !cal && p.state === 'stand' && now - (this.at || 0) > 90 && this.samples.length < 90) { this.at = now; this.samples.push(p.sample); if (this.samples.length % 30 === 0) { const s = this.geo.solveFloor(this.samples, { aspect: this.cam.aspect, lens: this.cam.lens, personHeight: this.height }); this.cam.tilt = s.tilt; this.cam.height = s.height; this.cam.update(); this.area = this.geo.autoArea(this.cam); } } }
    const kx = cal ? 1 : 3.2 / Math.max(1.6, this.area.w), ky = cal ? 1 : 2 / Math.max(1.2, this.area.h), fix = (p) => ({ x: p.x * kx, y: -p.y * ky });
    const seen = out.players.filter((p) => p.fullBody); this.held = { players: seen.map((p) => { const pos = fix(p.pos); return { id: p.id, pos, vel: { x: p.vel.x * kx, y: -p.vel.y * ky }, state: p.state, eye: [pos.x, pos.y + 0.1, p.state === 'crouch' ? 1.05 : this.height * 0.93], contacts: p.contacts.map((c) => ({ ...c, ...fix(c) })) }; }) }; this.new.push(...out.events.map((ev) => { const p = out.players.find((q) => q.id === ev.id); return { ...ev, ...fix('x' in ev ? ev : p?.pos || { x: 0, y: 0 }) }; }));
    if (seen.length !== this.seen) { this.seen = seen.length; this.status(seen.length ? (seen.length > 1 ? `${seen.length} players in view` : 'You are in view') : 'Step back until your feet are in view'); } return this.take();
  }
  take() { const r = { players: this.held.players, events: this.new }; this.new = []; return r; }
  async snap() { for (let i = 0; i < 40 && !this.feed.grab(); i++) await new Promise((r) => setTimeout(r, 20)); const c = document.createElement('canvas'); c.width = 640; c.height = Math.round((640 * this.feed.canvas.height) / this.feed.canvas.width); const x = c.getContext('2d', { willReadFrequently: true }); if (this.feed.mirror) { x.translate(640, 0); x.scale(-1, 1); } x.drawImage(this.feed.canvas, 0, 0, c.width, c.height); return { w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data }; }
  close() { this.feed?.close(); this.body?.close(); }
}
