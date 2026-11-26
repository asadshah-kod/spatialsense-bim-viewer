// Render real gallery posters from the sample models, using this viewer.
//
//   npm run dev                     (terminal 1)
//   node scripts/posters.mjs        (terminal 2)  [--only tall-building] [--url http://127.0.0.1:5200]
//
// Writes public/posters/<id>.jpg at Ultra quality from each model's opening view, plus
// compare-architecture.jpg and compare-structural.jpg: the two discipline models of the same
// buildingSMART building from the SAME camera pose (the home page compare slider).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const only = arg('--only', null);
const BASE = arg('--url', process.env.BIM_VIEWER_URL ?? 'http://127.0.0.1:5200');
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const OUT = path.join(ROOT, 'public/posters');
fs.mkdirSync(OUT, { recursive: true });
const pw = process.env.PLAYWRIGHT_MODULE ?? path.join(ROOT, '../kodifly-platform/node_modules/.pnpm/playwright@1.60.0/node_modules/playwright');
const { chromium } = createRequire(import.meta.url)(pw);

const samples = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/sampleData.json'), 'utf8'));
const todo = samples.filter((s) => !only || s.id === only);

// Vulkan ANGLE reaches the real GPU in headless Chrome on Linux; elsewhere the flags are ignored
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });

async function open(page, id) {
  await page.goto(`${BASE}/explore/${id}?poster=1`);
  for (let i = 0; i < 300; i++) {
    const ph = await page.evaluate(() => window.__bimViewer?.load.phase).catch(() => null);
    if (ph === 'ready' || ph === 'error') return ph;
    await page.waitForTimeout(200);
  }
  return 'timeout';
}

async function settle(page) {
  await page.evaluate(() => window.__bimViewer.setQuality('ultra'));
  // the opening glide takes 1.4 s; then let the fragments worker finish full-detail tiles
  await page.waitForTimeout(2600);
}

async function shoot(page, file) {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(400);
  const stage = await page.$('.viewer-stage');
  await stage.screenshot({ path: file, type: 'jpeg', quality: 86 });
  console.log('wrote', path.relative(ROOT, file), Math.round(fs.statSync(file).size / 1024), 'KB');
}

const page = await ctx.newPage();
for (const s of todo) {
  const phase = await open(page, s.id);
  if (phase !== 'ready') {
    console.log('SKIP', s.id, phase, await page.evaluate(() => window.__bimViewer?.load.error?.title ?? ''));
    continue;
  }
  await settle(page);
  await shoot(page, path.join(OUT, `${s.id}.jpg`));
}

if (!only || only.startsWith('compare')) {
  // same viewpoint for both disciplines: the architecture model's opening pose
  await open(page, 'building-architecture');
  await settle(page);
  // Fragments places each model relative to its own base coordinates; carry the pose across in
  // the IFC's own coordinates so both renders show the same place from the same point
  const view = () => page.evaluate(() => ({ pose: window.__bimViewer.rig.getPose(), base: window.__bimViewer.fragments.baseCoordinates ?? [0, 0, 0] }));
  const arch = await view();
  await shoot(page, path.join(OUT, 'compare-architecture.jpg'));
  await open(page, 'building-structural');
  const { base } = await view();
  const target = arch.pose.target.map((v, i) => v + base[i] - arch.base[i]);
  await page.evaluate((p) => window.__bimViewer.rig.setPose(p, 0), { ...arch.pose, target });
  await settle(page);
  await shoot(page, path.join(OUT, 'compare-structural.jpg'));
}
if (!only || only === 'hero') {
  // the home hero's placeholder (shown before the 3D arrives, and on phones): the live hero
  // itself, at its opening pose, cropped to the band it occupies, so the two line up exactly
  const hero = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  const hp = await hero.newPage();
  await hp.goto(`${BASE}/`);
  await hp.waitForFunction(() => window.__heroEngine?.load.phase === 'ready', null, { timeout: 60000 });
  await hp.evaluate(() => {
    const e = window.__heroEngine;
    e.rig.autoOrbit = 0;
    e.setQuality('ultra');
    e.resetView(0);
    const st = document.createElement('style');
    st.textContent = '.hero3 > :not(.hero3-stage), .site-nav { visibility: hidden !important; }';
    document.head.appendChild(st);
  });
  await hp.waitForTimeout(3000);
  const clip = await hp.evaluate(() => {
    const r = document.querySelector('.hero3').getBoundingClientRect();
    const [top, bottom] = window.__heroEngine.band;
    return { x: r.left, y: r.top + top * r.height, width: r.width, height: (bottom - top) * r.height };
  });
  const id = await hp.evaluate(() => document.querySelector('[data-testid=hero-scene]') && window.__heroEngine.info?.name);
  const sample = samples.find((s) => s.originalName === id);
  const file = path.join(OUT, `hero-${sample?.id ?? 'unknown'}.jpg`);
  await hp.screenshot({ path: file, type: 'jpeg', quality: 86, clip });
  console.log('wrote', path.relative(ROOT, file), Math.round(fs.statSync(file).size / 1024), 'KB');
  await hero.close();
}
await browser.close();
