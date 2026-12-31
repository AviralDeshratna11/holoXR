// Quick check that the studio loads and every game runs without errors, with screenshots.
// Needs the studio served (python serve.py --no-open). Exits 1 on any page error.
//   node tools/smoke.mjs [--url http://localhost:8000/] [--gl swiftshader] [--out runs/smoke] [--channel chrome]
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const opt = { url: 'http://localhost:8000/', gl: 'auto', out: 'runs/smoke', channel: '', seconds: 6 };
for (let i = 2; i < process.argv.length; i += 2) { const k = process.argv[i].replace(/^--/, ''); if (!(k in opt)) { console.error(`Unknown option --${k}`); process.exit(2); } opt[k] = typeof opt[k] === 'number' ? +process.argv[i + 1] : process.argv[i + 1]; }
const gl = { auto: [], egl: ['--use-gl=egl'], vulkan: ['--use-angle=vulkan', '--enable-features=Vulkan'], swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }[opt.gl];
fs.mkdirSync(opt.out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: opt.channel || undefined, args: ['--ignore-gpu-blocklist', '--force_high_performance_gpu', ...gl] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(opt.url); url.searchParams.set('lab', ''); url.searchParams.set('px', '960');
const t0 = Date.now(); await page.goto(url.href); await page.waitForFunction(() => window.lab && !document.getElementById('load'), null, { timeout: 180000 });
console.log(`Loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await page.evaluate(() => { lab.panel.fill({ ...lab.rehab.profile, id: 'SMOKE', minutes: 5, restEvery: 0 }); lab.panel.read(); lab.panel.start(); });
for (const w of ['garden', 'canyon', 'river']) {
  await page.evaluate((w) => lab.setWorld(w), w); await page.waitForTimeout(opt.seconds * 1000);
  await page.screenshot({ path: path.join(opt.out, `${w}.png`) });
  const s = await page.evaluate(() => ({ world: lab.worldName, name: lab.world.name, fps: lab.fps, phase: lab.world.phase }));
  console.log(`${s.name}: ${s.fps} fps, phase ${s.phase}`);
}
const sum = await page.evaluate(() => lab.panel.stop()?.summary());
console.log(`Session: ${sum?.reps ?? 0} repetitions, level ${sum?.levelStart}→${sum?.levelEnd}`);
await browser.close();
if (errors.length) { console.error(`${errors.length} page errors:\n${errors.slice(0, 20).join('\n')}`); process.exit(1); }
console.log('No page errors.');
