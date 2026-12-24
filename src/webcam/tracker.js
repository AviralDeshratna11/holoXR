// Finds bodies in the picture with MediaPipe Pose Landmarker. Runs on this device;
// no image leaves it.
import { PoseLandmarker } from '../../vendor/mediapipe/vision_bundle.mjs';
import { MaskReader } from './maskreader.js';

const url = (p) => new URL(`../../${p}`, import.meta.url).href;

async function load(path, onProgress) {
  const res = await fetch(url(path));
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length; onProgress(n);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Some hosts hold back unusual file types. If the model cannot be fetched, the
// person can pick the file once; it is then kept in this browser.
const shelf = (mode, use) => new Promise((ok, no) => {
  const open = indexedDB.open('floorlight', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const r = use(open.result.transaction('files', mode).objectStore('files')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); };
});
let picked = null;
export async function pickModel(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = String.fromCharCode(...bytes.slice(0, 16)); // a zip bundle, sometimes padded
  if (bytes.length < 1e6 || !head.includes('PK')) throw new Error('That is not a tracking file');
  picked = bytes;
  await shelf('readwrite', (s) => s.put(bytes, 'model')).catch(() => {});
}
async function loadModel(say) {
  if (picked) return picked;
  try { return await load('models/pose_landmarker_lite.task', say); }
  catch (e) {
    const kept = await shelf('readonly', (s) => s.get('model')).catch(() => null);
    if (kept) return kept;
    throw Object.assign(new Error(e.message), { name: 'ModelBlocked' });
  }
}

export class BodyTracker {
  constructor() { this.small = document.createElement('canvas'); this.ctx = this.small.getContext('2d', { alpha: false }); this.ms = 0; this.wantMasks = true; this.tick = 0; }
  async init(onProgress = () => {}) {
    const got = [0, 0], say = (i) => (n) => { got[i] = n; onProgress((got[0] + got[1]) / 15.35e6); };
    const [model] = await Promise.all([loadModel(say(0)), load('vendor/mediapipe/vision_wasm_internal.wasm', say(1))]);
    this.fileset = {
      wasmLoaderPath: url('vendor/mediapipe/vision_wasm_internal.js'),
      wasmBinaryPath: url('vendor/mediapipe/vision_wasm_internal.wasm'), // already in the browser cache
    };
    this.model = model;
    await this.make(1);
  }
  async make(count) {
    this.lm?.close(); this.lm = null; this.count = count;
    const canvas = document.createElement('canvas');
    this.reader = new MaskReader(canvas);
    const opt = (delegate) => ({
      canvas,
      baseOptions: { modelAssetBuffer: this.model.slice(), delegate }, runningMode: 'VIDEO', numPoses: count,
      minPoseDetectionConfidence: 0.55, minPosePresenceConfidence: 0.55, minTrackingConfidence: 0.55, outputSegmentationMasks: true,
    });
    for (const d of this.delegate ? [this.delegate] : ['GPU', 'CPU']) {
      try { this.lm = await PoseLandmarker.createFromOptions(this.fileset, opt(d)); this.delegate = d; return; }
      catch (e) { if (d === 'CPU' || this.delegate) throw e; console.warn('GPU tracking unavailable, using the processor', e); }
    }
  }
  detect(canvas, t) {
    if (!this.lm) return null;
    const k = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
    const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
    if (this.small.width !== w || this.small.height !== h) { this.small.width = w; this.small.height = h; }
    this.ctx.drawImage(canvas, 0, 0, w, h);
    const t0 = performance.now(), masks = [];
    let poses = [];
    this.lm.detectForVideo(this.small, t, (r) => {
      poses = r.landmarks.map((lm, i) => ({ lm: lm.map((p) => ({ ...p })), world: r.worldLandmarks[i]?.map((p) => ({ ...p })), mask: i }));
      if (this.wantMasks) r.segmentationMasks?.forEach((m, i) => masks.push(m.hasWebGLTexture() ? this.reader.read(m, i) : { w: m.width, h: m.height, data: this.bytes(m.getAsFloat32Array(), i) }));
    });
    this.ms += (performance.now() - t0 - this.ms) * 0.1;
    return { poses, masks };
  }
  // Mask values 0..1 become 0..255, reusing one buffer per person.
  bytes(f, i) {
    this.buf ||= [];
    let b = this.buf[i];
    if (!b || b.length !== f.length) b = this.buf[i] = new Uint8Array(f.length);
    for (let k = 0; k < f.length; k++) b[k] = f[k] * 255;
    return b;
  }
  close() { this.lm?.close(); this.lm = null; }
}
