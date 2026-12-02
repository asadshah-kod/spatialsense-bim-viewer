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
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const only = arg('--only', null);
const BASE = arg('--url', process.env.BIM_VIEWER_URL ?? 'http://127.0.0.1:5200');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'public/posters');
fs.mkdirSync(OUT, { recursive: true });
const pw = process.env.PLAYWRIGHT_MODULE ?? 'playwright';
/** CHROME_PATH=/path/to/chrome or PW_CHANNEL=chrome|msedge; otherwise Playwright's own Chromium (npx playwright install chromium). */
const browserFrom = (env) => (env.CHROME_PATH ? { executablePath: env.CHROME_PATH } : env.PW_CHANNEL ? { channel: env.PW_CHANNEL } : {});
const { chromium } = (() => {
  try {
    return createRequire(import.meta.url)(pw);
  } catch {
    console.error('Playwright not found: set PLAYWRIGHT_MODULE to a Playwright install (e.g. path/to/node_modules/playwright).');
    process.exit(2);
  }
})();

const samples = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/sampleData.json'), 'utf8'));
const todo = samples.filter((s) => !only || s.id === only);

// Vulkan ANGLE reaches the real GPU in headless Chrome on Linux, so it is only passed there
const browser = await chromium.launch({ ...browserFrom(process.env), headless: true, args: [...(process.platform === 'linux' ? ['--use-angle=vulkan', '--enable-features=Vulkan'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] });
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
await browser.close();
