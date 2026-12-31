import * as THREE from 'three';
import { loadWorld, FloorText } from './assets.js';
import { Play } from './play.js';
import { Studio } from './studio.js';
import { Output } from './output.js';
import { StudioInput, ZedInput, WebcamInput } from './inputs.js';
import { drawSensor } from './sensorview.js';
import { BONE_NAMES } from './body.js';
import { fromCorners, calibrateDepth, calibratePicture, UPRIGHT, TURNED } from './calibrate.js';
import { findDot, DOTS, map3 } from './projection.js';
import { sound } from './sound.js';
import { Rehab } from './rehab/session.js';
import { SessionPanel } from './rehab/panel.js';
import { SimCheck } from './simcheck.js';

const $ = (id) => document.getElementById(id), store = { get(k, d) { try { return JSON.parse(localStorage.getItem('studio.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('studio.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const query = new URLSearchParams(location.search), WORLDS = { garden: ['Lotus reach', './worlds/garden.js', 'Garden'], canyon: ['Canyon trail', './worlds/canyon.js', 'Canyon'], river: ['River crossing', './worlds/river.js', 'River', false] };
const canvas = $('stage'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.info.autoReset = true;
let dpr = Math.min(devicePixelRatio || 1, 1.75), view = 'eyes', out = false, worldName = '', world = null, busy = false, mode = 'studio', drawFor = 'player', cal = store.get('cal', null), quads = store.get('corners', null), last = performance.now(), slow = 0, eye = [0, -0.6, 1.6];
const say = (text, bad) => { $('status').textContent = text || ''; $('status').classList.toggle('bad', !!bad); }, keys = {}, worlds = {};
const size = () => { renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight, false); }; addEventListener('resize', size); size();
const detail = Math.min(3200, Math.max(320, +query.get('px') || 1600)), play = new Play(renderer, 3.2, 2, detail), output = new Output(play), studio = { input: new StudioInput() }; let room, input = studio.input;

// ---- Rehabilitation: one patient profile and session shared by every world
const rehab = new Rehab(store.get('profile', undefined)), simcheck = new SimCheck(), coach = new FloorText(0.075, '#ffe9c4'); coach.position.set(0, 0.84, 0.02); let doneAt = -1e9, depthSeen = 0, fps = 0, fpsN = 0, fpsAt = 0;
const panel = new SessionPanel({ rehab, store, game: () => ({ key: worldName, name: WORLDS[worldName]?.[0] || worldName }), names: Object.fromEntries(Object.entries(WORLDS).map(([k, w]) => [k, w[0]])), say, onStart: () => world?.reset() });
$('sessionBtn').onclick = () => panel.toggle();
function coachSay(phase, dt, now) { const s = rehab.session; if (s && phase === 'done') { panel.stop(); doneAt = now; } const msg = phase === 'rest' ? `Rest  ${Math.ceil(s.restLeft)} s` : phase === 'away' ? 'Step in to continue' : now - doneAt < 9000 ? 'Session complete. Well done!' : ''; coach.set(msg); coach.fade(!!msg, dt); }
const progress = (text, k) => { $('loadText').textContent = text; $('loadBar').value = k; };
async function setWorld(name) {
  if (busy || name === worldName) return; busy = true; const first = !world; try { if (!worlds[name]) { if (!first) say(`Opening ${WORLDS[name][0]}…`); const [a, m] = await Promise.all([WORLDS[name][3] === false ? null : loadWorld(name, (k) => first && progress(`Opening ${WORLDS[name][0]}…`, 0.4 + 0.6 * k)), import(WORLDS[name][1])]); worlds[name] = new m[WORLDS[name][2]](a); worlds[name].rehab = rehab; if (!first) say(''); } world = worlds[name]; world.reset(); worldName = name; rehab.game = name; world.scene.add(coach); store.set('world', name); studio.input.person.wantCrouch = false; for (const b of $('worlds').children) b.setAttribute('aria-pressed', b.dataset.w === name); hint(); } catch (e) { say(e.message, true); if (first) throw e; } finally { busy = false; }
}
const hint = () => { $('hint').textContent = mode !== 'studio' ? '' : view === 'sensor' ? 'The simulated ZED 2i, with its real lens and depth error.' : `Click the floor to walk there. Space jumps${view === 'room' ? ', drag to look around' : ''}.`; };
function setView(v) { view = v; for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === v); $('sensor').hidden = v !== 'sensor'; if (v === 'sensor' && mode === 'studio') { studio.input.sensor = $('useSensor').checked = true; } hint(); }
for (const [k, [label]] of Object.entries(WORLDS)) { const b = document.createElement('button'); b.textContent = label; b.dataset.w = k; b.onclick = () => { setWorld(k); }; $('worlds').append(b); }
for (const b of $('views').children) b.onclick = () => setView(b.dataset.v);

async function setInput(kind) {
  if (input !== studio.input) input.close(); mode = kind; input = studio.input; room.body.visible = kind === 'studio'; $('simZed').hidden = kind !== 'studio'; say('');
  if (kind === 'zed') { const z = (input = new ZedInput(say)); if (cal?.kind === 'depth') z.depth.setArea(cal); z.open(query.get('bridge') || undefined); }
  if (kind === 'webcam') { const w = new WebcamInput(say); input = w; try { await w.open(); if (cal?.kind === 'picture') w.setFloor(cal.toFloor); } catch (e) { w.close(); if (input === w) { say(e.name === 'NotAllowedError' ? 'The camera is blocked for this page. Allow it in the address bar, then choose it again.' : e.name === 'NotFoundError' ? 'No camera was found on this device.' : e.name === 'ModelBlocked' ? 'Body tracking could not load from this page. It works in the version on your PC.' : `The camera did not start: ${e.message}`, true); document.querySelector('[name=input][value=studio]').checked = true; const t = $('status').textContent; await setInput('studio'); say(t, true); return; } } }
  notes(); hint(); const live = kind === 'webcam'; $('camBtn').textContent = live ? 'Stop camera' : 'Play with my camera'; $('camView').hidden = !live; $('views').children[0].textContent = live ? 'Play view' : "Player's eyes"; $('views').children[3].hidden = live; if (live) { $('camView').replaceChildren(input.feed.canvas); if (view !== 'eyes') setView('eyes'); }
}

// ---- Projector output and lining up
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const applyOutput = () => output.set(cal?.out || fromCorners(quads || UPRIGHT)); applyOutput();
const notes = () => { $('calNote').textContent = cal?.kind === 'depth' ? `Lined up by the ZED: ${(cal.area.w).toFixed(2)} × ${cal.area.h.toFixed(2)} m of floor, within ${Math.max(1, Math.round(cal.error * 1000))} mm.` : quads ? `Corners set by hand.${cal?.kind === 'picture' ? ' The camera is lined up too.' : ''}` : 'Not lined up yet.'; $('auto').disabled = mode === 'studio'; $('auto').title = mode === 'studio' ? 'Choose the ZED or a camera first' : ''; };
async function project(on = true) { out = on; document.body.classList.toggle('out', on); $('setup').hidden = true; if (on) { setTimeout(quiet, 2500); if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.().catch(() => {}); } else { endHand(); if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); } $('sensor').hidden = on || view !== 'sensor'; canvas.focus(); }
let hush; const quiet = () => document.body.classList.toggle('quiet', out && $('handles').hidden); addEventListener('pointermove', () => { document.body.classList.remove('quiet'); clearTimeout(hush); hush = setTimeout(quiet, 2500); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && out && !aligning) project(false); });
const tip = (text, ...buttons) => { const t = $('tip'); t.hidden = !text; t.replaceChildren(); if (!text) return; const p = document.createElement('p'); p.textContent = text; t.append(p); if (buttons.length) { const r = document.createElement('div'); r.className = 'row'; for (const [label, fn, main] of buttons) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (main) b.className = 'main'; r.append(b); } t.append(r); } };
let aligning = false;
function byHand() {
  project(true); cal = null; quads ||= UPRIGHT.map((c) => c.map((v) => 0.08 + v * 0.84)); output.u.grid.value = 1; const box = $('handles'); box.hidden = false; box.replaceChildren(); const names = ['near left', 'near right', 'far right', 'far left'];
  const place = () => { applyOutput(); [...box.children].forEach((b, i) => { b.style.left = `${quads[i][0] * 100}%`; b.style.top = `${quads[i][1] * 100}%`; }); };
  quads.forEach((_, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', `Corner, ${names[i]}`); b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); b.onpointermove = (m) => { quads[i] = [Math.min(1, Math.max(0, m.clientX / innerWidth)), Math.min(1, Math.max(0, m.clientY / innerHeight))]; place(); }; }; b.onpointerup = () => { b.onpointermove = null; }; b.onkeydown = (e) => { const s = e.shiftKey ? 0.01 : 0.001, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); quads[i] = quads[i].map((v, k) => Math.min(1, Math.max(0, v + d[k]))); place(); } }; box.append(b); });
  place(); tip('Mark a rectangle 3.2 m wide and 2 m deep on the floor with tape. Drag each corner until the grid sits on the tape.', ['Turn around', () => { quads = [quads[2], quads[3], quads[0], quads[1]]; place(); }], ['Save', () => { store.set('corners', quads); store.set('cal', null); endHand(); notes(); }, true]);
}
function endHand() { $('handles').hidden = true; output.u.grid.value = 0; if (!aligning) tip(''); }
async function byCamera() {
  aligning = true; await project(true); const seen = []; try {
    tip('Step off the floor. Dots will appear for about ten seconds.'); await wait(3000); tip(''); output.dot([0, 0], false); await wait(600); const settle = async () => { await wait(mode !== 'zed' ? 320 : input.watchers ? 700 : 260); for (let i = 0; i < 100 && input.ws?.bufferedAmount; i++) await wait(50); }; await settle(); let dark = await input.snap();
    for (const uv of DOTS) { output.dot(uv, true); await settle(); const lit = await input.snap(), d = findDot(dark.data, lit.data, dark.w, dark.h); if (d) seen.push({ uv, x: d.x, y: d.y }); output.dot([0, 0], false); await settle(); dark = await input.snap(); }
    if (seen.length < 6) throw new Error(`The camera saw ${seen.length} of ${DOTS.length} dots. Dim the room, and point the camera so it sees the whole picture.`);
    if (mode === 'zed') { const z = input.depth; if (!z.floor) throw new Error('The camera has not found the floor yet.'); const c = calibrateDepth(seen, z.img, z.floor); if (!c) throw new Error('The dots did not fit a flat floor. Clear the floor and try again.'); cal = { kind: 'depth', ...c }; z.setArea(cal); }
    else { if (!quads) throw new Error('Line up the corners by hand first. Then this finds the camera.'); const c = calibratePicture(seen, fromCorners(quads)); if (!c) throw new Error('The dots did not line up. Try again.'); cal = { kind: 'picture', toFloor: c.toFloor, error: c.error }; input.setFloor(cal.toFloor); }
    store.set('cal', cal); applyOutput(); tip('Lined up. Step in.'); await wait(1800); tip('');
  } catch (e) { tip(e.message, ['Close', () => tip('')], ['Try again', () => byCamera(), true]); } finally { output.picture(); aligning = false; notes(); }
}

$('camBtn').onclick = async () => { const k = mode === 'webcam' ? 'studio' : 'webcam', b = $('camBtn'); sound.start(); document.querySelector(`[name=input][value=${k}]`).checked = true; b.disabled = true; try { await setInput(k); } finally { b.disabled = false; } }; $('setupBtn').onclick = () => { $('setup').hidden = !$('setup').hidden; notes(); }; $('closeSetup').onclick = () => { $('setup').hidden = true; $('setupBtn').focus(); }; $('project').onclick = () => project(true); $('hand').onclick = byHand; $('auto').onclick = byCamera; $('restart').onclick = () => world.reset();
$('light').oninput = (e) => { output.u.light.value = +e.target.value; room.u.gain.value = 1.5 * (+e.target.value / 1.15); }; $('roomLight').oninput = (e) => { room.u.room.value = +e.target.value; roomTint(); }; $('snd').onchange = (e) => { sound.on = e.target.checked; }; $('useSensor').onchange = (e) => { studio.input.sensor = e.target.checked; if (!e.target.checked && view === 'sensor') setView('eyes'); };
const roomTint = () => { const k = room.u.room.value; for (const m of [room.room, room.unit]) m.material.color.setRGB(k * 1.35, k * 1.35, k * 1.35); };
for (const r of document.querySelectorAll('[name=input]')) r.onchange = () => setInput(r.value); for (const r of document.querySelectorAll('[name=eye]')) r.onchange = () => { drawFor = r.value; };

// ---- Pointer and keys
let drag = null; canvas.onpointerdown = (e) => { sound.start(); drag = { x: e.clientX, y: e.clientY, az: room.orbit.az, el: room.orbit.el, moved: false }; canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 7) drag.moved = true; if (view === 'room' && drag.moved) { room.orbit.az = drag.az + dx * 0.005; room.orbit.el = Math.min(1.45, Math.max(0.06, drag.el + dy * 0.004)); } };
canvas.onpointerup = (e) => { if (drag && !drag.moved && !out && mode === 'studio') { const f = room.pick((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); if (f) studio.input.walk(...f); } drag = null; }; canvas.onwheel = (e) => { if (view === 'room') room.orbit.d = Math.min(4.6, Math.max(1.2, room.orbit.d * Math.exp(e.deltaY * 0.0008))); };
addEventListener('pointerdown', () => sound.start(), { once: true }); $('jump').onclick = () => { studio.input.take(); keys.jump = true; };
const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', KeyC: 'crouch', ShiftLeft: 'crouch' };
addEventListener('keydown', (e) => { if (/^(INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== 'checkbox') return; if (KEY[e.code]) { if (mode === 'studio' && !out) { studio.input.take(); e.preventDefault(); } keys[KEY[e.code]] = true; } else if (e.code === 'Space' && e.target.tagName !== 'BUTTON' && e.target.type !== 'checkbox') { e.preventDefault(); studio.input.take(); keys.jump = true; } else if (e.code === 'Escape' && out) project(false); else if (e.code === 'KeyF') project(!out); else if (e.code === 'Digit1') setWorld('garden'); else if (e.code === 'Digit2') setWorld('canyon'); else if (e.code === 'Digit3') setWorld('river'); }); addEventListener('keyup', (e) => { if (KEY[e.code]) keys[KEY[e.code]] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// ---- Isaac Sim stands in for the room: it gets the projector's picture and the moving person
let small, sheet, sentAt = 0, awayAt = 0; function relay(now, dt) {
  if (mode !== 'zed' || !input.watchers) return; studio.input.sensor = false; simcheck.addTruth(studio.input.update(dt, world, keys).events, now);
  // The person goes to Isaac Sim at the camera's 30 a second, not every frame: 120 kB each time.
  if (now - awayAt >= (aligning ? 400 : 33)) { awayAt = now; const P = studio.input.fig.P, m = new ArrayBuffer(40 + P.byteLength), v = new DataView(m); v.setUint32(0, 0x3144455a, true); v.setUint32(4, 3, true); v.setUint32(8, P.length / 3, true); new Float32Array(m, 40).set(aligning ? P.map((q, i) => (i % 3 === 1 ? q - 6 : q)) : P); input.send(m); }
  if (now - sentAt < (aligning ? 150 : 45)) return; sentAt = now; const w = Math.min(1280, detail), h = w / 1.6; small ||= new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, colorSpace: THREE.SRGBColorSpace }); if (!sheet) { sheet = document.createElement('canvas'); sheet.width = w; sheet.height = h; sheet.px = new Uint8Array(w * h * 4); sheet.x = sheet.getContext('2d'); sheet.pix = sheet.x.createImageData(w, h); } output.u.asp.value = w / h; output.pass.draw(renderer, small); const { px, pix } = sheet; renderer.readRenderTargetPixels(small, 0, 0, w, h, px); renderer.setRenderTarget(null); for (let y = 0; y < h; y++) pix.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); sheet.x.putImageData(pix, 0, 0); const z = input; sheet.toBlob((b) => b && z.send(b), 'image/jpeg', 0.85);
}

function step(dt, now) {
  if (mode === 'webcam') $('camView').classList.toggle('seen', !!input.seen);
  const r = input.update(dt, world, keys, now); coachSay(rehab.feed(dt, r.players, r.events), dt, now); world.update(dt, r.players, r.events); panel.tick();
  if (mode === 'zed' && input.watchers) { simcheck.addFound(r.events, now); if (input.count !== depthSeen) { depthSeen = input.count; simcheck.frame(); } if (now - (simAt || 0) > 2000) { simAt = now; const c = simcheck.summary(); $('hint').textContent = c.trueSteps ? `Sim check: ${Math.round(c.detectionRate * 100)}% of ${c.trueSteps} steps found, ${c.errorMeanCm} cm off, ${c.latencyMeanMs} ms late, ${c.depthFps} depth fps` : 'Sim check: waiting for steps'; } } if (mode === 'studio' && (!out || drawFor === 'player')) room.moved();
  const p = r.players[0], me = mode === 'studio' ? { eye: studio.input.person.eye } : p, steady = mode === 'webcam' && view === 'eyes', cam = !out && room.view(steady ? 'play' : view === 'sensor' ? 'room' : view, innerWidth, innerHeight, me, dt), many = r.players.length > 1;
  const want = drawFor === 'all' || (many && drawFor === 'player') ? [0, 0, 7] : (drawFor === 'view' || steady) && cam ? cam.position.toArray() : p ? p.eye : eye, k = drawFor === 'view' || (p && !many) ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 4); eye = eye.map((v, i) => v + (want[i] - v) * k); const e = [Math.max(-4, Math.min(4, eye[0])), Math.max(-5, Math.min(4, eye[1])), Math.max(0.5, eye[2])];
  room.showFeet(mode === 'studio' ? [] : r.players); play.render(world, e, now / 1000 % 1000); relay(now, dt);
  if (out) output.draw(renderer, innerWidth, innerHeight); else if (view === 'sensor') { if (now - (sensorAt || 0) > 60) { sensorAt = now; drawSensor($('sensor'), mode === 'studio' ? studio.input.depth : input.depth); } } else room.render();
}
let sensorAt = 0, simAt = 0; function frame(now) { fpsN++; if (now - fpsAt > 1000) { fps = Math.round((fpsN * 1000) / (now - fpsAt)); fpsN = 0; fpsAt = now; } requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); if (dt <= 0) return; slow += ((now - last > 26 ? 1 : 0) - slow) * 0.02; last = now; if (slow > 0.75 && dpr > 1 && !test) { dpr = Math.max(1, dpr - 0.35); slow = 0; size(); } step(dt, now); }
const test = query.has('test');
try {
  const a = await loadWorld('room', (k) => progress('Loading the room…', 0.4 * k)); room = new Studio(renderer, a, play); room.names = BONE_NAMES; room.setFigure(studio.input.fig); roomTint(); await setWorld(WORLDS[query.get('world')] ? query.get('world') : 'garden'); setView(query.get('view') || 'eyes'); notes(); $('load').style.opacity = 0; setTimeout(() => $('load').remove(), 500);
  if (query.get('input')) { const q = document.querySelector(`[name=input][value="${query.get('input') === 'zed' ? 'zed' : 'studio'}"]`); q.checked = true; await setInput(q.value); }
  if (test || query.has('lab')) window.lab = { step, get world() { return world; }, get eye() { return eye; }, studio, room, renderer, play, output, setView, setWorld, setInput, project, get input() { return input; }, get cal() { return cal; }, get out() { return out; }, setCorners(q) { quads = q; applyOutput(); }, set drawFor(v) { drawFor = v; }, THREE, map3, byCamera, rehab, panel, simcheck, get worldName() { return worldName; }, get fps() { return fps; }, get mode() { return mode; } }; if (!test) requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
} catch (e) { console.error(e); progress(`The studio could not start: ${e.message}`, 0); }
