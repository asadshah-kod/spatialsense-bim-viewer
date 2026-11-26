// Render real gallery posters from the actual sample scenes, using this viewer.
//
//   npm run dev                     (terminal 1)
//   node scripts/posters.mjs        (terminal 2)  [--only construction-site] [--internal]
//
// Writes public/posters/<id>.jpg. For samples with a `preview`, also writes
// <id>-preview.jpg and <id>-full.jpg rendered from the SAME camera pose (the compare slider).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const internal = args.includes('--internal');
const BASE = process.env.SPLAT_STUDIO_URL ?? 'http://127.0.0.1:5199';
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const OUT = path.join(ROOT, 'public/posters');
fs.mkdirSync(OUT, { recursive: true });
const pw = process.env.PLAYWRIGHT_MODULE ?? '/Users/mac/Documents/Kodifly/kodifly-platform/node_modules/.pnpm/playwright@1.60.0/node_modules/playwright';
const { chromium } = createRequire(import.meta.url)(pw);

// ids come from the catalogue; parsed loosely to avoid a TS build step
const catalogue = fs.readFileSync(path.join(ROOT, 'src/content/samples.ts'), 'utf8');
const entries = catalogue
  .split(/\n  \{\n    id: /)
  .slice(1)
  .map((block) => ({ id: /^'([a-z0-9-]+)'/.exec(block)[1], cleared: !/tier: 'internal'/.test(block), hasPreview: /\n    preview: \{/.test(block) }));
const todo = entries.filter((e) => (only ? e.id === only : e.cleared || internal));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });

async function render(page, url, waitMs) {
  await page.goto(url);
  for (let i = 0; i < 1500; i++) {
    const ph = await page.evaluate(() => window.__splatStudio?.load.phase).catch(() => null);
    if (ph === 'ready' || ph === 'error') break;
    if (ph === 'refining' && i > 75) break; // paged scenes: give streaming ~15 s, then shoot
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(waitMs);
}

async function shoot(page, file) {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(1200);
  const stage = await page.$('.viewer-stage');
  await stage.screenshot({ path: file, type: 'jpeg', quality: 84 });
  console.log('wrote', path.relative(ROOT, file), Math.round(fs.statSync(file).size / 1024), 'KB');
}

for (const e of todo) {
  const page = await ctx.newPage();
  const q = `poster=1${e.cleared ? '' : '&internal=1'}`;
  await render(page, `${BASE}/explore/${e.id}?${q}${e.hasPreview ? '&variant=full' : ''}`, 2500);
  const phase = await page.evaluate(() => window.__splatStudio?.load.phase);
  if (phase === 'error') {
    console.log('SKIP', e.id, await page.evaluate(() => window.__splatStudio.load.error?.title));
    await page.close();
    continue;
  }
  await shoot(page, path.join(OUT, `${e.id}.jpg`));
  if (e.hasPreview) {
    const pose = await page.evaluate(() => window.__splatStudio.rig.getPose());
    await shoot(page, path.join(OUT, `${e.id}-full.jpg`));
    await render(page, `${BASE}/explore/${e.id}?${q}&variant=preview`, 1500);
    await page.evaluate((p) => window.__splatStudio.rig.setPose(p, 0), pose);
    await page.waitForTimeout(800);
    await shoot(page, path.join(OUT, `${e.id}-preview.jpg`));
  }
  await page.close();
}
await browser.close();
