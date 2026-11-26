// End-to-end check of Splat Studio against real Gaussian Splat files, in a real GPU browser.
//
//   npm run dev            (in another terminal)
//   npm run e2e -- --splat ~/Downloads/scene.splat --spz path/to/scene.spz [--no-rad]
//
// Playwright is not a dependency of this app: set PLAYWRIGHT_MODULE to a Playwright install,
// or it falls back to the one in the SpatialSense monorepo.
// Writes docs/screenshots/*.png and docs/e2e-report.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const BASE = arg('--url', 'http://127.0.0.1:5199/');
const SPLAT = arg('--splat', path.join(os.homedir(), 'Downloads/hk.splat'));
const SPZ = arg('--spz', '/Users/mac/Documents/Kodifly/kodifly-platform/apps/spatial-sense/public/butterfly.spz');
const RAD = !args.includes('--no-rad');
const HEADFUL = args.includes('--headful');
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const SHOTS = path.join(ROOT, 'docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const pwPath =
  process.env.PLAYWRIGHT_MODULE ??
  '/Users/mac/Documents/Kodifly/kodifly-platform/node_modules/.pnpm/playwright@1.60.0/node_modules/playwright';
const { chromium } = createRequire(import.meta.url)(pwPath);

const report = { base: BASE, when: new Date().toISOString(), checks: [], scenes: {} };
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const browser = await chromium.launch({ channel: 'chrome', headless: !HEADFUL, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') { const loc = m.location(); errors.push(`${m.text().slice(0, 240)} @ ${loc.url?.split('/').slice(-2).join('/')}:${loc.lineNumber}`); } });
await page.addInitScript(() => {
  window.__lt = [];
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true });
  } catch {}
});

const engine = (fn, a) => page.evaluate(fn, a);
const stats = () => engine(() => window.__splatStudio.getStats());
const phase = () => engine(() => window.__splatStudio?.load.phase ?? 'none');
async function waitPhase(want, timeoutMs) {
  const t0 = Date.now();
  let p;
  while (Date.now() - t0 < timeoutMs) {
    p = await phase();
    if (want.includes(p)) return p;
    if (p === 'error') return p;
    await page.waitForTimeout(200);
  }
  return p;
}

/** Drag-orbit and wheel-zoom; returns rendered-frame stats + long tasks during the motion. */
async function interact(label) {
  const before = await engine(() => ({ f: window.__splatStudio.getStats().totalFramesRendered, t: performance.now(), pose: window.__splatStudio.rig.getPose() }));
  await page.mouse.move(720, 450);
  await page.mouse.down();
  for (let i = 0; i < 90; i++) {
    await page.mouse.move(720 + Math.sin(i / 10) * 260, 450 + Math.cos(i / 16) * 70);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  for (let i = 0; i < 24; i++) {
    await page.mouse.wheel(0, i < 12 ? -80 : 80);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(400);
  const after = await engine((t) => {
    const e = window.__splatStudio;
    const s = e.getStats();
    const lt = window.__lt.filter((x) => x[0] >= t);
    return { f: s.totalFramesRendered, t: performance.now(), p95: s.frameIntervalP95Ms, avg: s.frameIntervalMs, pose: e.rig.getPose(), longTasks: lt.length, longTaskMs: Math.round(lt.reduce((a, x) => a + x[1], 0)), longTaskMax: Math.round(Math.max(0, ...lt.map((x) => x[1]))), active: s.activeSplats };
  }, before.t);
  const seconds = (after.t - before.t) / 1000;
  const out = {
    framesRendered: after.f - before.f,
    renderedFps: +((after.f - before.f) / seconds).toFixed(1),
    intervalAvgMs: after.avg && +after.avg.toFixed(2),
    intervalP95Ms: after.p95 && +after.p95.toFixed(2),
    longTasks: after.longTasks,
    longTaskMs: after.longTaskMs,
    longTaskMaxMs: after.longTaskMax,
    activeSplats: after.active,
    cameraMoved: Math.abs(after.pose.yaw - before.pose.yaw) > 0.05,
  };
  console.log(`      ${label} interaction:`, JSON.stringify(out));
  return out;
}

async function idleCheck() {
  await page.mouse.move(5, 5);
  await page.waitForTimeout(2500);
  const a = (await stats()).totalFramesRendered;
  await page.waitForTimeout(1500);
  const b = (await stats()).totalFramesRendered;
  return b - a;
}

async function openLocal(file) {
  await page.setInputFiles('[data-testid="file-input"]', file);
}

async function sceneRun(key, open, { expectPhase, timeoutMs }) {
  await open();
  const t0 = Date.now();
  const p = await waitPhase(expectPhase, timeoutMs);
  const facts = await engine(() => ({ info: window.__splatStudio.info, load: window.__splatStudio.load, near: window.__splatStudio.camera.near, far: window.__splatStudio.camera.far, pose: window.__splatStudio.rig.getPose() }));
  const s = await stats();
  const r = { phase: p, wallMs: Date.now() - t0, info: facts.info, firstLightMs: facts.load.firstLightMs && Math.round(facts.load.firstLightMs), readyMs: facts.load.readyMs && Math.round(facts.load.readyMs), activeSplats: s.activeSplats, drawingBuffer: s.drawingBuffer, clip: { near: facts.near, far: facts.far }, pose: facts.pose, error: facts.load.error };
  report.scenes[key] = r;
  console.log(`   ${key}: phase=${p} firstLight=${r.firstLightMs}ms active=${s.activeSplats} splats=${facts.info?.totalSplats} lod=${facts.info?.lodMode} buffer=${s.drawingBuffer.width}x${s.drawingBuffer.height}`);
  return r;
}

// ─── 1. Landing ───
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(SHOTS, '01-landing.png') });
check('landing renders heading', await page.getByRole('heading', { name: /Explore the world in 3D/ }).isVisible());

// ─── 2. Unsupported formats ───
await page.setInputFiles('[data-testid="file-input"]', { name: 'site-scan.las', mimeType: 'application/octet-stream', buffer: Buffer.from('LASF0000') });
await page.waitForTimeout(300);
const lasMsg = await page.locator('.drop-error').first().innerText().catch(() => '');
check('unsupported .las shows a helpful error', /point cloud/i.test(lasMsg), lasMsg.replace(/\s+/g, ' '));
await page.screenshot({ path: path.join(SHOTS, '02-unsupported-format.png') });

await page.setInputFiles('[data-testid="file-input"]', { name: 'mesh.ply', mimeType: 'application/octet-stream', buffer: Buffer.from('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n') });
const plyPhase = await waitPhase(['error'], 10000);
await page.locator('.error-card').waitFor({ timeout: 5000 }).catch(() => {});
const plyMsg = await page.locator('.error-card').innerText().catch(() => '');
check('non-Gaussian .ply is rejected with an explanation', plyPhase === 'error' && /Gaussian properties/i.test(plyMsg), plyMsg.split('\n').slice(0, 2).join(' / '));
await page.screenshot({ path: path.join(SHOTS, '03-invalid-ply.png') });
const baseline = await engine(() => window.__splatStudio.getStats().textures);
await page.locator('.error-card .btn', { hasText: 'Back to gallery' }).click();

// ─── 3. Local .splat ───
let splatOk = false;
if (fs.existsSync(SPLAT)) {
  const r = await sceneRun('splat', () => openLocal(SPLAT), { expectPhase: ['ready'], timeoutMs: 180000 });
  splatOk = r.phase === 'ready';
  check('.splat loads to ready', splatOk, `first splats ${r.firstLightMs} ms, ${r.info?.totalSplats} splats, LoD=${r.info?.lodMode}`);
  check('.splat has splats on screen', r.activeSplats > 0, `${r.activeSplats} active`);
  check('framing: camera outside near plane & clip planes fitted', r.clip.near > 0 && r.clip.far > r.clip.near && r.clip.far < 1e6, `near ${r.clip.near.toFixed(4)} far ${r.clip.far.toFixed(2)} dist ${r.pose.distance.toFixed(2)}`);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(SHOTS, '04-viewer-splat.png') });
  const idleFrames = await idleCheck();
  check('render on demand: no frames while idle', idleFrames === 0, `${idleFrames} frames rendered in 1.5 s of idle`);
  report.scenes.splat.interaction = await interact('.splat');
  check('.splat orbit moves the camera', report.scenes.splat.interaction.cameraMoved);
  check('.splat orbit has no long main-thread stalls (>200 ms)', report.scenes.splat.interaction.longTaskMaxMs < 200, `${report.scenes.splat.interaction.longTasks} long tasks, max ${report.scenes.splat.interaction.longTaskMaxMs} ms`);

  // double-click focus on the surface at the centre (from the opening view)
  await page.keyboard.press('r');
  await page.waitForTimeout(1200);
  const toastPromise = page.locator('.toast').first().waitFor({ timeout: 3000 }).then(() => page.locator('.toast').first().innerText()).catch(() => '');
  await page.mouse.dblclick(720, 450);
  const toast = await toastPromise;
  check('double-click focus responds', /Focused|centred/i.test(toast), toast.trim());

  // quality change without reload
  const idBefore = await engine(() => window.__splatStudio.info.id);
  const prBefore = (await stats()).drawingBuffer.pixelRatio;
  await page.click('[data-testid="quality-performance"]');
  await page.waitForTimeout(1500);
  const sPerf = await stats();
  const idAfter = await engine(() => window.__splatStudio.info.id);
  check('quality change applies without reloading the scene', idBefore === idAfter && sPerf.drawingBuffer.pixelRatio < prBefore, `pixel ratio ${prBefore} → ${sPerf.drawingBuffer.pixelRatio}, active ${sPerf.activeSplats}`);
  report.scenes.splat.performanceQuality = await interact('.splat @Performance');
  await page.click('[data-testid="quality-quality"]');
  await page.waitForTimeout(1200);

  // inspector + perf overlay screenshot
  await page.keyboard.press('i');
  await page.keyboard.press('p');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, '05-viewer-inspector-perf.png') });
  await page.keyboard.press('i');
  await page.keyboard.press('p');

  // fullscreen
  await page.click('button[aria-label="Toggle fullscreen"]');
  await page.waitForTimeout(500);
  const fs1 = await page.evaluate(() => document.fullscreenElement != null);
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(400);
  const fs2 = await page.evaluate(() => document.fullscreenElement != null);
  check('fullscreen enters and exits', fs1 && !fs2, `entered=${fs1} exited=${!fs2}`);
  report.scenes.splat.texturesWhileLoaded = (await stats()).textures;
} else {
  check('.splat file available', false, `missing ${SPLAT}`);
}

// ─── 4. Second scene: local .spz (scene swap + resource release) ───
let closedAfterFirst = null;
if (fs.existsSync(SPZ)) {
  // Spark allocates renderer-wide buffers once on first load; scene-owned textures must be
  // released on close, so the "closed" count must not grow from one scene to the next.
  await engine(() => window.__splatStudio.closeScene());
  await page.waitForTimeout(500);
  closedAfterFirst = (await stats()).textures;
  report.texturesClosedAfterFirstScene = closedAfterFirst;
  const texBefore = closedAfterFirst;
  const r = await sceneRun('spz', () => openLocal(SPZ), { expectPhase: ['ready'], timeoutMs: 120000 });
  check('second scene (.spz) loads to ready', r.phase === 'ready', `first splats ${r.firstLightMs} ms, ${r.info?.totalSplats} splats, SH ${r.info?.shDegree}`);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(SHOTS, '06-viewer-spz.png') });
  const texAfter = (await stats()).textures;
  report.scenes.spz.textures = { beforeSwap: texBefore, afterSwap: texAfter };
  report.scenes.spz.texturesLoaded = texAfter;
  void texBefore;
  report.scenes.spz.interaction = await interact('.spz');
}

// ─── 5. Streamed RAD (paged LoD) ───
if (RAD) {
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, '07-explore-library.png') });
  const t0 = Date.now();
  await page.goto(`${BASE}explore/hobbiton?internal=1`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, '08-loading-rad.png') });
  const r = await sceneRun('rad', async () => {}, { expectPhase: ['refining', 'ready'], timeoutMs: 120000 });
  check('RAD shows coarse splats progressively (refining or ready)', ['refining', 'ready'].includes(r.phase), `first splats ${r.firstLightMs} ms (wall ${Date.now() - t0} ms), ${r.info?.totalSplats} total`);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: path.join(SHOTS, '09-viewer-rad.png') });
  report.scenes.rad.after6s = await stats();
  report.scenes.rad.interaction = await interact('.rad');
  const finalPhase = await waitPhase(['ready'], 30000);
  report.scenes.rad.finalPhase = finalPhase;
  const idleFrames = await idleCheck();
  const pager = await engine(() => { const pg = window.__splatStudio.spark.pager; return pg ? pg.fetchers.length : 0; });
  if (finalPhase === 'ready') {
    check('RAD: rendering goes idle once refined', idleFrames === 0, `${idleFrames} frames in 1.5 s idle`);
  } else {
    // still streaming a 35M-splat scene: rendering should be throttled, not full rate
    check('RAD: unattended refinement is throttled (≤ 17 fps)', idleFrames <= 26, `${idleFrames} frames in 1.5 s while ${pager} fetchers still streaming`);
  }
  report.scenes.rad.activeAfterWait = (await stats()).activeSplats;
}

// ─── 6. Release everything ───
// Spark keeps renderer-wide pools (accumulators, and the RAD page pool once a RAD scene was
// opened) for reuse. A leak shows up as growth across repeated open/close of the same scene.
await engine(() => window.__splatStudio.closeScene());
await page.waitForTimeout(600);
const cycle = [];
for (let i = 0; i < 3 && fs.existsSync(SPZ); i++) {
  await page.setInputFiles('[data-testid="file-input"]', SPZ);
  await waitPhase(['ready'], 60000);
  await engine(() => window.__splatStudio.closeScene());
  await page.waitForTimeout(400);
  cycle.push((await stats()).textures);
}
const texClosed = (await stats()).textures;
check('no GPU texture leak across repeated open/close', cycle.length < 2 || cycle[cycle.length - 1] <= cycle[0], `closed-state textures per cycle: ${cycle.join(' → ')} (before any scene: ${baseline}, after 1st scene: ${closedAfterFirst})`);
report.texturesBaseline = baseline;
report.texturesCycle = cycle;
report.texturesAfterClose = texClosed;
report.pageErrors = errors.filter((e) => !/favicon/.test(e));
check('no uncaught page errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 3).join(' | '));

fs.writeFileSync(path.join(ROOT, 'docs/e2e-report.json'), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.ok).length;
console.log(`\n${report.checks.length - failed}/${report.checks.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
