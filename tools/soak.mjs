// Unattended end-to-end run. Opens the studio in a browser, takes the camera feed from the bridge
// (Isaac Sim, or the bridge's stand-in), lets the demonstration patient play every game in a
// therapy session, and writes a report: how many true steps the camera loop found, how far off and
// how late, frame rates, the session report, screenshots, and any page errors.
//
//   npm install && npx playwright install chromium        once
//   node tools/soak.mjs --minutes 15                      studio at http://localhost:8000, bridge running
//   node tools/soak.mjs --channel chrome --headed         watch it in your own Chrome
//
// Exits with code 1 if fewer than --min-detection of the true steps were found, so it can gate CI.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const opt = { url: 'http://localhost:8000/', minutes: 10, worlds: 'garden,canyon,river', out: '', headed: false, channel: '', gl: 'auto', px: 1280, minDetection: 0.5, every: 10, window: 1000 };
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase()); if (!(k in opt)) { console.error(`Unknown option --${k}`); process.exit(2); } opt[k] = typeof opt[k] === 'boolean' ? true : typeof opt[k] === 'number' ? +process.argv[++i] : process.argv[++i]; }
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), out = opt.out || path.join('runs', `soak-${stamp}`); fs.mkdirSync(out, { recursive: true });
const log = (...a) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}`; console.log(line); fs.appendFileSync(path.join(out, 'log.txt'), line + '\n'); };

// WebGL on a server: an NVIDIA GPU through EGL or Vulkan, else SwiftShader on the CPU (slow but works).
const gl = { auto: [], egl: ['--use-gl=egl'], vulkan: ['--use-angle=vulkan', '--enable-features=Vulkan'], swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }[opt.gl];
if (!gl) { console.error('--gl must be auto, egl, vulkan or swiftshader'); process.exit(2); }
const browser = await chromium.launch({ headless: !opt.headed, channel: opt.channel || undefined, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', ...gl] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } }), errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const target = new URL(opt.url); target.searchParams.set('input', 'zed'); target.searchParams.set('lab', ''); target.searchParams.set('px', String(opt.px));
log('Opening', target.href, 'output to', out);
await page.goto(target.href); await page.waitForFunction(() => window.lab && !document.getElementById('load'), null, { timeout: 180000 });
const renderer = await page.evaluate(() => { const g = lab.renderer.getContext(), d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; }); log('WebGL renderer:', renderer);
// Wait for the bridge and for whoever renders the room (Isaac Sim or the stand-in).
try { await page.waitForFunction(() => lab.input?.watchers > 0, null, { timeout: 120000 }); } catch { log('No Isaac Sim or stand-in reached the bridge in 2 minutes. Is the bridge running?'); await browser.close(); process.exit(1); }
try { await page.waitForFunction(() => !!lab.input?.depth?.floor, null, { timeout: 120000 }); } catch { log('The camera never found the floor. Check the camera mount in the scene.'); }
log('Camera loop running:', await page.evaluate(() => document.getElementById('status').textContent));

const worlds = opt.worlds.split(','), slot = (opt.minutes * 60000) / worlds.length, wait = (ms) => page.waitForTimeout(ms);
await page.evaluate((w) => { lab.simcheck.window = w; }, opt.window);
await page.evaluate((m) => { lab.simcheck.reset(); lab.panel.fill({ ...lab.rehab.profile, id: 'SOAK', minutes: Math.ceil(m) + 2, restEvery: 0, side: 'left', level: 3 }); lab.panel.read(); lab.panel.start(); }, opt.minutes);
const samples = [];
for (const w of worlds) {
  await page.evaluate((w) => lab.setWorld(w), w); log('World:', w); const end = Date.now() + slot; let shot = false;
  while (Date.now() < end) {
    await wait(Math.min(opt.every * 1000, Math.max(100, end - Date.now())));
    const s = await page.evaluate(() => ({ world: lab.worldName, fps: lab.fps, check: lab.simcheck.summary(), reps: lab.rehab.session?.trials.length ?? null, level: lab.rehab.level.value, status: document.getElementById('status').textContent }));
    samples.push({ t: Date.now(), ...s }); log(`${s.world} ${s.fps} fps | steps found ${Math.round(s.check.detectionRate * 100)}% of ${s.check.trueSteps}, false ${s.check.falseSteps}, ${s.check.errorMeanCm} cm, ${s.check.latencyMeanMs} ms, depth ${s.check.depthFps} fps | reps ${s.reps}, level ${s.level}`);
    if (!shot && Date.now() > end - slot / 2) { shot = true; for (const v of ['eyes', 'room']) { await page.evaluate((v) => lab.setView(v), v); await wait(1500); await page.screenshot({ path: path.join(out, `${w}_${v}.png`) }); } await page.evaluate(() => lab.setView('eyes')); }
  }
}
const session = await page.evaluate(() => { const s = lab.rehab.session ? lab.panel.stop() : null; return s ? { json: s.toJSON(), csv: s.toCSV() } : null; });
const check = await page.evaluate(() => lab.simcheck.summary()), fpsList = samples.map((s) => s.fps).sort((a, b) => a - b);
const report = { when: new Date().toISOString(), url: target.href, renderer, minutes: opt.minutes, worlds, check, pageFps: { median: fpsList[fpsList.length >> 1] ?? 0, min: fpsList[0] ?? 0 }, session: session?.json.summary ?? null, errors, samples };
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1)); if (session) { fs.writeFileSync(path.join(out, 'session.json'), JSON.stringify(session.json, null, 1)); fs.writeFileSync(path.join(out, 'session.csv'), session.csv); }
log(`Done. Steps found ${Math.round(check.detectionRate * 100)}% (${check.detected} of ${check.trueSteps}), ${check.falseSteps} false, error ${check.errorMeanCm} cm (90% under ${check.errorP90Cm}), latency ${check.latencyMeanMs} ms (90% under ${check.latencyP90Ms}), page ${report.pageFps.median} fps, ${errors.length} page errors.`);
await browser.close();
process.exit(check.trueSteps && check.detectionRate >= opt.minDetection ? 0 : 1);
