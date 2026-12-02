// End-to-end check of the BIM Viewer against real IFC files, in a real GPU browser.
//
//   npm run dev            (in another terminal)
//   npm run e2e -- [--ifc path/to/model.ifc] [--ifc2 path/to/other.ifc] [--url http://127.0.0.1:5200/] [--headful]
//
// --ifc is the main local file (default: the BIM Whale LargeBuilding sample in public/); pass a
// big real-world IFC to see conversion progress and timings that mean something. --ifc2 is a
// second model for the swap check (default: the IFC4.3 bridge sample).
// Playwright is not a dependency of this app: set PLAYWRIGHT_MODULE to a Playwright install,
// otherwise `playwright` is resolved from node_modules (clear message and exit 2 if missing). The browser is
// Playwright's own Chromium unless CHROME_PATH (a browser binary) or PW_CHANNEL (chrome, msedge) is set.
// Runs on Linux, macOS and Windows.
// Writes docs/screenshots/*.png and docs/e2e-report.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { boxIfc } from './fixtures/make-ifc.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = arg('--url', 'http://127.0.0.1:5200/');
const IFC = path.resolve(arg('--ifc', path.join(ROOT, 'public/samples/ifc/large-building.ifc')));
const IFC2 = path.resolve(arg('--ifc2', path.join(ROOT, 'public/samples/ifc/infra-bridge-ifc4x3.ifc')));
const HEADFUL = args.includes('--headful');
const SHOTS = path.join(ROOT, 'docs/screenshots');
for (const f of [IFC, IFC2]) {
  if (!fs.existsSync(f)) {
    console.log(`SKIP  e2e: test IFC not found at ${f} (pass --ifc / --ifc2 with an existing .ifc file)`);
    process.exit(0);
  }
}
fs.mkdirSync(SHOTS, { recursive: true });

const pwPath = process.env.PLAYWRIGHT_MODULE ?? 'playwright';
/** CHROME_PATH=/path/to/chrome or PW_CHANNEL=chrome|msedge; otherwise Playwright's own Chromium (npx playwright install chromium). */
const browserFrom = (env) => (env.CHROME_PATH ? { executablePath: env.CHROME_PATH } : env.PW_CHANNEL ? { channel: env.PW_CHANNEL } : {});
const { chromium } = (() => {
  try {
    return createRequire(import.meta.url)(pwPath);
  } catch {
    console.error('Playwright not found: set PLAYWRIGHT_MODULE to a Playwright install (e.g. path/to/node_modules/playwright).');
    process.exit(2);
  }
})();

const report = { base: BASE, when: new Date().toISOString(), files: { ifc: path.basename(IFC), ifc2: path.basename(IFC2) }, checks: [], scenes: {} };
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

// Linux only: Vulkan ANGLE reaches the real GPU in headless Chrome (GL falls back to SwiftShader)
const browser = await chromium.launch({ ...browserFrom(process.env), headless: !HEADFUL, args: [...(process.platform === 'linux' ? ['--use-angle=vulkan', '--enable-features=Vulkan'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 240));
});
// conversion workers (a landing page warms one up), so a cancelled load can be checked for a terminated worker
const converters = new Map();
page.on('worker', (w) => {
  if (!/ifcConvert/.test(w.url())) return;
  converters.set(w, false);
  w.on('close', () => converters.set(w, true));
});
await page.addInitScript(() => {
  window.__lt = [];
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true });
  } catch {}
});

const engine = (fn, a) => page.evaluate(fn, a);
const stats = () => engine(() => window.__bimViewer.getStats());
const phase = () => engine(() => window.__bimViewer?.load.phase ?? 'none');
async function waitPhase(want, timeoutMs) {
  const t0 = Date.now();
  let p;
  while (Date.now() - t0 < timeoutMs) {
    p = await phase();
    if (want.includes(p) || p === 'error') return p;
    await page.waitForTimeout(100);
  }
  return p;
}

/** Drag-orbit and wheel-zoom; returns rendered-frame stats + long tasks during the motion. */
async function interact(label) {
  const before = await engine(() => ({ f: window.__bimViewer.getStats().totalFramesRendered, t: performance.now(), pose: window.__bimViewer.rig.getPose() }));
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
    const e = window.__bimViewer;
    const s = e.getStats();
    const lt = window.__lt.filter((x) => x[0] >= t);
    return { f: s.totalFramesRendered, t: performance.now(), p95: s.frameIntervalP95Ms, avg: s.frameIntervalMs, pose: e.rig.getPose(), longTasks: lt.length, longTaskMax: Math.round(Math.max(0, ...lt.map((x) => x[1]))), triangles: s.triangles, buffer: s.drawingBuffer };
  }, before.t);
  const seconds = (after.t - before.t) / 1000;
  const out = {
    framesRendered: after.f - before.f,
    renderedFps: +((after.f - before.f) / seconds).toFixed(1),
    intervalAvgMs: after.avg && +after.avg.toFixed(2),
    intervalP95Ms: after.p95 && +after.p95.toFixed(2),
    longTasks: after.longTasks,
    longTaskMaxMs: after.longTaskMax,
    triangles: after.triangles,
    drawingBuffer: `${after.buffer.width}×${after.buffer.height}`,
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

/** Open a local file and record every phase / conversion-progress change on the way to ready. */
async function openLocal(file, key, shotWhileConverting) {
  const trail = [];
  const t0 = Date.now();
  await page.setInputFiles('[data-testid="file-input"]', file);
  let shot = false;
  let last = '';
  while (Date.now() - t0 < 300_000) {
    const s = await engine(() => (window.__bimViewer ? { p: window.__bimViewer.load.phase, c: window.__bimViewer.load.conversionProgress, b: window.__bimViewer.load.bytesProgress } : null)).catch(() => null);
    if (s && `${s.p}${s.c}` !== last) {
      last = `${s.p}${s.c}`;
      trail.push({ t: Date.now() - t0, phase: s.p, conversion: s.c == null ? null : +s.c.toFixed(3) });
    }
    if (shotWhileConverting && !shot && s?.p === 'converting' && (s.c ?? 0) > 0.15) {
      shot = true;
      await page.screenshot({ path: path.join(SHOTS, shotWhileConverting) });
    }
    if (s?.p === 'ready' || s?.p === 'error') break;
    await page.waitForTimeout(40);
  }
  const facts = await engine(() => ({ info: window.__bimViewer.info, load: window.__bimViewer.load, near: window.__bimViewer.camera.near, far: window.__bimViewer.camera.far, pose: window.__bimViewer.rig.getPose() }));
  const s = await stats();
  const r = {
    phase: facts.load.phase,
    wallMs: Date.now() - t0,
    info: facts.info,
    conversionMs: facts.info?.conversionMs && Math.round(facts.info.conversionMs),
    firstLightMs: facts.load.firstLightMs && Math.round(facts.load.firstLightMs),
    triangles: s.triangles,
    drawingBuffer: s.drawingBuffer,
    clip: { near: facts.near, far: facts.far },
    pose: facts.pose,
    phases: [...new Set(trail.map((x) => x.phase))],
    conversionSteps: trail.filter((x) => x.phase === 'converting' && x.conversion != null).length,
    error: facts.load.error,
  };
  report.scenes[key] = r;
  console.log(`   ${key}: ${r.phase} · ${r.info?.schema} · ${r.info?.elementCount} elements · converted ${r.conversionMs} ms · first frame ${r.firstLightMs} ms · ${r.triangles} triangles`);
  return r;
}

/** Screen points (CSS px) where a ray hits the model: a coarse grid around the centre. */
async function modelPoints() {
  return engine(async () => {
    const e = window.__bimViewer;
    const rect = e.canvas.getBoundingClientRect();
    const hits = [];
    for (let gy = -3; gy <= 3; gy++) {
      for (let gx = -4; gx <= 4; gx++) {
        const x = rect.left + rect.width * (0.5 + gx * 0.06);
        const y = rect.top + rect.height * (0.5 + gy * 0.06);
        const hit = await e.model.raycast({ camera: e.camera, dom: e.canvas, mouse: new e.camera.position.constructor(x, y) }).catch(() => null);
        if (hit) hits.push({ x, y, d: hit.distance });
      }
    }
    return hits;
  });
}

// ─── 1. Landing ───
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(SHOTS, '01-landing.png') });
check('landing renders heading', await page.getByRole('heading', { name: /Explore your model in 3D/ }).isVisible());

// ─── 2. Unsupported and invalid files ───
await page.setInputFiles('[data-testid="file-input"]', { name: 'tower.rvt', mimeType: 'application/octet-stream', buffer: Buffer.from('RVT0000') });
await page.waitForTimeout(300);
const rvtMsg = await page.locator('.drop-error').first().innerText().catch(() => '');
check('unsupported .rvt shows a truthful message, nothing is read', /Revit/.test(rvtMsg) && /IFC/.test(rvtMsg), rvtMsg.replace(/\s+/g, ' '));
await page.screenshot({ path: path.join(SHOTS, '02-unsupported-format.png') });
for (const [name, want] of [
  ['scan.las', /point cloud/i],
  ['car.glb', /mesh model/i],
  ['site.splat', /Gaussian Splat/i],
  ['plan.dwg', /CAD drawing/i],
]) {
  await page.setInputFiles('[data-testid="file-input"]', { name, mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await page.waitForTimeout(200);
  const msg = await page.locator('.drop-error').first().innerText().catch(() => '');
  check(`unsupported ${path.extname(name)} explained`, want.test(msg), msg.split('\n')[0]);
}

await page.setInputFiles('[data-testid="file-input"]', { name: 'renamed.ifc', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 this is a zip, not a STEP file') });
const badPhase = await waitPhase(['error'], 10000);
await page.locator('.error-card').waitFor({ timeout: 5000 }).catch(() => {});
const badMsg = await page.locator('.error-card').innerText().catch(() => '');
check('renamed non-IFC .ifc is rejected before conversion, with a reason', badPhase === 'error' && /ISO-10303-21/.test(badMsg), badMsg.split('\n').slice(0, 2).join(' / '));
await page.screenshot({ path: path.join(SHOTS, '03-invalid-ifc.png') });
const baseline = await engine(() => ({ textures: window.__bimViewer.getStats().textures, geometries: window.__bimViewer.getStats().geometries }));
await page.locator('[data-testid=error-back]').click();

// ─── 2b. Damaged IFC fails fast; Cancel / Back / Esc leave a load cleanly ───
// in-app navigation: a reload would empty the session library
const go = async (p) => {
  await engine((to) => {
    window.__bimViewer = null;
    history.pushState({ inApp: true }, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, p);
  await page.waitForTimeout(300);
};
const libraryNames = async () => {
  await go('/explore');
  return page.locator('#session-title ~ .mosaic h3').allInnerTexts();
};
const DAMAGED = path.join(ROOT, 'scripts/fixtures/damaged-truncated.ifc');
// 30,000 elements: a conversion that takes seconds, so it can be left mid-way
const SLOW = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bim-e2e-')), 'tower-6000-storeys.ifc');
fs.writeFileSync(SLOW, boxIfc(6000));
await go('/view');
const tDamaged = Date.now();
await page.setInputFiles('[data-testid="file-input"]', DAMAGED);
await page.locator('.error-card').waitFor({ timeout: 10000 }).catch(() => {});
const damagedMs = Date.now() - tDamaged;
const damagedMsg = (await page.locator('.error-card').innerText().catch(() => '')).replace(/\s+/g, ' ');
check('damaged IFC (body cut mid-entity) fails within 3 s', damagedMs < 3000 && /couldn.t be read/.test(damagedMsg), `${damagedMs} ms · ${damagedMsg.slice(0, 120)}`);
check('damaged IFC error is plain: no library names or raw parser text', !/web-ifc|abort|native code|technical details/i.test(damagedMsg) && /damaged or incomplete/.test(damagedMsg));
const failedEvent = await engine(() => (window.__growthEvents ?? []).filter((e) => e.event === 'file_load_failed').at(-1)?.props ?? null);
check('failure is reported to analytics as an allow-listed reason only', failedEvent?.reason_code === 'ifc_truncated' && !JSON.stringify(failedEvent).includes('damaged'), JSON.stringify(failedEvent));
const libAfterFail = await libraryNames();
check('failed files are not added to the session library', !libAfterFail.some((n) => /damaged|renamed/.test(n)), `library: [${libAfterFail.join(', ')}]`);

/** Open a slow-to-convert file from `start`, wait until it is converting, then leave by `how`. */
async function leaveWhileConverting(start, how) {
  await go(start);
  await page.waitForTimeout(300);
  const before = errors.length;
  await page.setInputFiles('[data-testid="file-input"]', SLOW);
  const reached = await waitPhase(['converting'], 20000);
  const open = [...converters].filter(([, closed]) => !closed).map(([w]) => w);
  const t0 = Date.now();
  if (how === 'Esc') await page.keyboard.press('Escape');
  else await page.locator(`[data-testid="load-${how === 'Back' ? 'back' : 'cancel'}"]`).click({ timeout: 10000 });
  await page.waitForTimeout(500);
  const state = await engine(() => ({ path: location.pathname, viewer: !!document.querySelector('[data-testid=viewer]'), veil: !!document.querySelector('[data-testid=loading-veil]') }));
  // terminate() is immediate, but Chrome reports a worker busy in wasm closed up to ~1 s later
  const closed = () => open.length > 0 && open.every((w) => converters.get(w));
  for (let i = 0; i < 30 && !closed(); i++) await page.waitForTimeout(100);
  return { reached, ms: Date.now() - t0, state, workersClosed: closed(), workers: open.length, newErrors: errors.slice(before) };
}
const cancel = await leaveWhileConverting('/view', 'Cancel');
check('Cancel while converting returns to the /view page and terminates the conversion worker', cancel.reached === 'converting' && cancel.state.path === '/view' && !cancel.state.viewer && cancel.workersClosed && (await page.getByRole('heading', { name: /Open an IFC model/ }).isVisible()), JSON.stringify(cancel));
check('Cancel raises no page errors', cancel.newErrors.length === 0, cancel.newErrors.join(' | '));
const esc = await leaveWhileConverting('/view', 'Esc');
check('Esc while converting cancels the same way', esc.reached === 'converting' && esc.state.path === '/view' && !esc.state.viewer && esc.workersClosed && esc.newErrors.length === 0, JSON.stringify(esc));
await go('/explore');
const back = await leaveWhileConverting('/', 'Back');
check('Back while converting goes back a page and terminates the conversion worker', back.state.path === '/' && !back.state.viewer && back.workersClosed && back.newErrors.length === 0, JSON.stringify(back));
const libAfterCancel = await libraryNames();
check('cancelled files are not added to the session library', !libAfterCancel.some((n) => /tower/.test(n)), `library: [${libAfterCancel.join(', ')}]`);

// ─── 3. Local IFC: read → convert (real progress) → fragments → first frame ───
check('test IFC file available', fs.existsSync(IFC), IFC);
const r = await openLocal(IFC, 'ifc', '08-loading-convert.png');
check('local .ifc converts and loads to ready', r.phase === 'ready', `${r.info?.name}: ${(r.info?.sizeBytes / 1048576).toFixed(1)} MB ${r.info?.schema}, ${r.info?.elementCount} elements, ${r.info?.storeys} storeys, ${r.info?.categories} classes`);
check(
  'loading phases come from real signals, in order',
  ['reading', 'converting', 'loading-fragments', 'first-light', 'ready'].every((p) => r.phases.includes(p) || (p === 'first-light' && r.phases.includes('ready'))),
  r.phases.join(' → '),
);
check('conversion progress is reported while converting', r.conversionSteps >= 3, `${r.conversionSteps} progress updates · conversion ${r.conversionMs} ms · first frame ${r.firstLightMs} ms`);
check('model is on screen (triangles drawn)', r.triangles > 0, `${r.triangles.toLocaleString()} triangles`);
check('framing: clip planes fitted to the model', r.clip.near > 0 && r.clip.far > r.clip.near && r.clip.far < 1e6 && r.clip.far / r.clip.near < 1e6, `near ${r.clip.near.toFixed(3)} far ${r.clip.far.toFixed(1)} distance ${r.pose.distance.toFixed(1)}`);
await page.waitForTimeout(1800);
await page.screenshot({ path: path.join(SHOTS, '04-viewer-ifc.png') });
const idleFrames = await idleCheck();
check('render on demand: no frames while idle', idleFrames === 0, `${idleFrames} frames rendered in 1.5 s of idle`);
report.scenes.ifc.interaction = await interact('.ifc');
check('orbit moves the camera', report.scenes.ifc.interaction.cameraMoved);
check('orbit has no long main-thread stalls (>200 ms)', report.scenes.ifc.interaction.longTaskMaxMs < 200, `${report.scenes.ifc.interaction.longTasks} long tasks, max ${report.scenes.ifc.interaction.longTaskMaxMs} ms`);
const idleAfter = await idleCheck();
check('render on demand: idle again after moving (fragments frozen)', idleAfter === 0, `${idleAfter} frames in 1.5 s`);

// double-click focus on the surface at the centre (from the opening view)
await page.keyboard.press('r');
await page.waitForTimeout(1200);
const toastPromise = page.locator('.toast').first().waitFor({ timeout: 3000 }).then(() => page.locator('.toast').first().innerText()).catch(() => '');
await page.mouse.dblclick(720, 450);
const toast = await toastPromise;
check('double-click focus responds', /Focused|centred/i.test(toast), toast.trim());

// quality change without reload: resolution and edges change, the model stays
// (quality lives in View options › Advanced)
const pickQuality = async (q) => {
  await page.click('[data-testid="more-menu"]');
  await page.locator('.more-pop .fold > summary').click();
  await page.click(`[data-testid="quality-${q}"]`);
  await page.keyboard.press('Escape');
};
const idBefore = await engine(() => window.__bimViewer.info.id);
await pickQuality('ultra');
await page.waitForTimeout(800);
const sUltra = await stats();
await pickQuality('performance');
await page.waitForTimeout(1200);
const sPerf = await stats();
const q = await engine(() => ({ id: window.__bimViewer.info.id, preset: window.__bimViewer.preset }));
check(
  'quality change applies at runtime without reloading the model',
  idBefore === q.id && sPerf.drawingBuffer.pixelRatio < sUltra.drawingBuffer.pixelRatio && q.preset.edges === false,
  `pixel ratio ${sUltra.drawingBuffer.pixelRatio} → ${sPerf.drawingBuffer.pixelRatio}, edges off, same model id`,
);
report.scenes.ifc.performanceQuality = await interact('.ifc @Performance');
await pickQuality('quality');
await page.waitForTimeout(1200);
report.scenes.ifc.qualityQuality = await interact('.ifc @Quality');

// inspector + perf overlay
await page.keyboard.press('i');
await page.keyboard.press('p');
await page.waitForTimeout(1200);
await page.locator('.inspector .inspector-more > summary').click();
const inspector = await page.locator('.inspector').innerText();
check('inspector shows measured IFC facts', /IFC schema/.test(inspector) && /Elements/.test(inspector) && /Storeys/.test(inspector) && /Conversion/.test(inspector));
await page.screenshot({ path: path.join(SHOTS, '05-viewer-inspector-perf.png') });
await page.keyboard.press('i');
await page.keyboard.press('p');

// fullscreen: the top bar button, then F
await page.click('button[aria-label="Toggle full screen"]');
await page.waitForTimeout(500);
const fs1 = await page.evaluate(() => document.fullscreenElement != null);
await page.keyboard.press('f');
await page.waitForTimeout(400);
const fs2 = await page.evaluate(() => document.fullscreenElement != null);
check('fullscreen enters and exits', fs1 && !fs2, `entered=${fs1} exited=${!fs2}`);

// ─── 4. Distance measurement ───
await page.keyboard.press('r');
await page.waitForTimeout(1300);
const hits = await modelPoints();
const a = hits[0];
const b = hits.reduce((best, h) => (Math.hypot(h.x - a.x, h.y - a.y) > Math.hypot(best.x - a.x, best.y - a.y) ? h : best), a);
await page.click('[data-testid="measure-distance"]');
await page.waitForTimeout(200);
const hint = await page.locator('[data-testid="measure-hint"]').innerText().catch(() => '');
check('distance tool arms from the dock, with a hint', /Click two points/.test(hint), hint.split('\n')[0]);
await page.mouse.click(a.x, a.y);
await page.waitForTimeout(500);
const pending = await engine(() => window.__bimViewer.measureState.pending);
await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
await page.mouse.click(b.x, b.y);
const label = await page.locator('[data-testid="distance-label"]').first().waitFor({ timeout: 5000 }).then(() => page.locator('[data-testid="distance-label"]').first().innerText()).catch(() => '');
const measured = await engine(() => window.__bimViewer.measureState.lengths);
check(
  'distance between two snapped points shows a metre label',
  pending && /^\d+\.\d{2,3} m$/.test(label.trim()) && measured.length === 1 && Math.abs(parseFloat(label) - measured[0]) < 0.01,
  `label "${label.trim()}" · measured ${measured[0]?.toFixed(4)} m between screen points ${hits.length ? `(${Math.round(a.x)},${Math.round(a.y)}) → (${Math.round(b.x)},${Math.round(b.y)})` : '— no hits'}`,
);
report.scenes.ifc.measurement = { label: label.trim(), metres: measured[0] };
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(SHOTS, '09-viewer-measure.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const stopped = await engine(() => !window.__bimViewer.measureState.enabled);
check('Esc stops the distance tool; the measurement stays', stopped && (await page.locator('[data-testid="distance-label"]').count()) === 1);
await page.click('[data-testid="more-menu"]');
await page.click('[data-testid="measure-clear"]');
await page.waitForTimeout(200);
check('clear removes every measurement', (await page.locator('[data-testid="distance-label"]').count()) === 0 && (await engine(() => window.__bimViewer.measureState.lengths.length)) === 0);

// ─── 5. Locked tools open the SpatialSense gate, and do nothing else ───
const tools = ['share', 'explorer', '2d3d', 'storeys', 'first-person', 'select'];
const gateResults = [];
const poseBeforeGates = await engine(() => window.__bimViewer.rig.getGoal());
for (const t of tools) {
  await page.click('[data-testid="pro-menu"]');
  await page.click(`[data-testid="pro-${t}"]`);
  const gate = page.locator('[data-testid="pro-gate"]');
  await gate.waitFor({ timeout: 2000 }).catch(() => {});
  const title = await gate.locator('b').innerText().catch(() => '');
  const href = await gate.locator('a').getAttribute('href').catch(() => '');
  const cta = await gate.locator('a').innerText().catch(() => '');
  const u = href ? new URL(href) : null;
  // Share mirrors the Splat Viewer's gate (SpatialSense home); the BIM tools go to the free trial
  const want = t === 'share' ? { cta: /Try it in SpatialSense/, path: '/' } : { cta: /Sign up for free today/, path: '/free-trial' };
  const ok = !!title && want.cta.test(cta) && u?.pathname === want.path && u.searchParams.get('utm_source') === 'bim_viewer' && u.searchParams.get('tool') === t;
  gateResults.push(`${t}:${ok ? title : 'FAIL'}`);
    await gate.locator('button', { hasText: 'Not now' }).click().catch(() => {});
  if (!ok) break;
}
const poseAfterGates = await engine(() => window.__bimViewer.rig.getGoal());
check('every locked tool opens the gate card with its SpatialSense CTA', gateResults.length === tools.length && gateResults.every((g) => !g.includes('FAIL')), gateResults.join(' · '));
check('locked tools change nothing in the view', JSON.stringify(poseBeforeGates) === JSON.stringify(poseAfterGates) && (await page.locator('[data-testid="pro-gate"]').count()) === 0);

// ─── 6. Second model: IFC4.3 (scene swap) ───
check('second IFC file available', fs.existsSync(IFC2), IFC2);
const r2 = await openLocal(IFC2, 'ifc2');
check('second model (IFC4.3) loads to ready', r2.phase === 'ready' && /^IFC4X3/.test(r2.info?.schema ?? ''), `${r2.info?.schema}, ${r2.info?.elementCount} elements, conversion ${r2.conversionMs} ms, first frame ${r2.firstLightMs} ms`);
await page.waitForTimeout(1800);
await page.screenshot({ path: path.join(SHOTS, '06-viewer-ifc4x3.png') });
report.scenes.ifc2.interaction = await interact('.ifc2');

// ─── 7. Release everything: repeated open/close in one engine must not grow GPU memory ───
await engine(() => window.__bimViewer.closeScene());
await page.waitForTimeout(600);
const cycle = [];
for (let i = 0; i < 3; i++) {
  await engine(async (url) => {
    const bytes = await (await fetch(url)).arrayBuffer();
    void window.__bimViewer.loadScene({ kind: 'file', file: new File([bytes], 'cycle.ifc') });
  }, '/samples/ifc/tall-building.ifc');
  await waitPhase(['ready'], 60000);
  await page.waitForTimeout(500);
  await engine(() => window.__bimViewer.closeScene());
  await page.waitForTimeout(600);
  const s = await stats();
  cycle.push(`${s.textures}t/${s.geometries}g`);
}
const closedGeometries = cycle.map((c) => Number(c.split('/')[1].replace('g', '')));
check('no GPU leak across repeated open/close', closedGeometries[closedGeometries.length - 1] <= closedGeometries[0], `closed-state textures/geometries per cycle: ${cycle.join(' → ')} (empty engine: ${baseline.textures}t/${baseline.geometries}g)`);
report.leakCycle = cycle;

// a viewer that is left disposes its engine, worker and WebGL context
const workersBefore = await engine(() => performance.getEntriesByType('resource').filter((e) => /fragments-worker/.test(e.name)).length);
await page.keyboard.press('Backspace');
await page.waitForTimeout(800);
const left = await engine(() => ({ canvases: document.querySelectorAll('.viewer canvas').length, onPage: !!document.querySelector('[data-testid=viewer]') }));
await page.screenshot({ path: path.join(SHOTS, '07-explore-library.png') });
check('leaving the viewer removes its canvas', !left.onPage && left.canvases === 0, `fragments worker fetched ${workersBefore}× this session`);
const libNames = await page.locator('#session-title ~ .mosaic h3').allInnerTexts();
check('files that opened are listed in the session library', libNames.includes(path.basename(IFC)) && libNames.includes(path.basename(IFC2)), `library: [${libNames.join(', ')}]`);

report.pageErrors = errors.filter((e) => !/favicon/.test(e));
check('no uncaught page errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 3).join(' | '));
report.gpu = await engine(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
});

fs.writeFileSync(path.join(ROOT, 'docs/e2e-report.json'), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.ok).length;
console.log(`\n${report.checks.length - failed}/${report.checks.length} checks passed on ${report.gpu}`);
await browser.close();
process.exit(failed ? 1 : 0);
