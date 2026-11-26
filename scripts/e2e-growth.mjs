// End-to-end checks for the growth experience: home hero, gallery, sample deep link,
// Scene report, capture, pro-tool gates, lead hand-off, analytics privacy, SEO meta, mobile.
//
//   npm run dev          (terminal 1)
//   node scripts/e2e-growth.mjs [--splat ~/Downloads/hk.splat]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const BASE = arg('--url', 'http://127.0.0.1:5199');
const LOCAL = arg('--splat', path.join(os.homedir(), 'Downloads/hk.splat'));
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const SHOTS = path.join(ROOT, 'docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const pw = process.env.PLAYWRIGHT_MODULE ?? '/Users/mac/Documents/Kodifly/kodifly-platform/node_modules/.pnpm/playwright@1.60.0/node_modules/playwright';
const { chromium } = createRequire(import.meta.url)(pw);

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const hideHints = `const st=document.createElement('style');st.textContent='.nav-hint{visibility:hidden!important}';document.head.appendChild(st);`;

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
// lead hand-off target: intercept so tests never hit the real site
let handoff = null;
await ctx.route('https://www.spatialsense.app/**', (route) => {
  handoff = route.request().url();
  return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>SpatialSense (test stub)</title>' });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
const waitPhase = async (want, ms, sel = '__splatStudio') => {
  const t0 = Date.now();
  let ph;
  while (Date.now() - t0 < ms) {
    ph = await page.evaluate((s) => window[s]?.load.phase, sel).catch(() => null);
    if (want.includes(ph) || ph === 'error') return ph;
    await page.waitForTimeout(250);
  }
  return ph;
};
const meta = () => page.evaluate(() => ({ title: document.title, desc: document.querySelector('meta[name=description]')?.content, canonical: document.querySelector('link[rel=canonical]')?.href, og: document.querySelector('meta[property="og:image"]')?.content }));

// ── Home ──
await page.goto(`${BASE}/`);
check('home: hero heading visible', await page.getByRole('heading', { name: /Explore the world in 3D/ }).isVisible());
const heroPh = await waitPhase(['ready', 'refining'], 60000, '__heroEngine');
const heroInfo = await page.evaluate(() => ({ first: window.__heroEngine?.load.firstLightMs, splats: window.__heroEngine?.getStats().activeSplats, bytes: window.__heroEngine?.load.bytesLoaded }));
check('home: live hero preview renders', heroPh === 'ready' && heroInfo.splats > 0, `first splats ${Math.round(heroInfo.first)} ms, ${heroInfo.splats} splats, ${(heroInfo.bytes / 1e6).toFixed(1)} MB fetched`);
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(SHOTS, '10-home-hero.png') });
let m = await meta();
check('home: SEO meta', /Gaussian Splat Viewer/.test(m.title) && m.desc?.length > 50 && m.canonical?.endsWith('/') && m.og?.endsWith('.jpg'), m.title);
// hero must not trap page scrolling
const y0 = await page.evaluate(() => document.querySelector('.site').scrollTop);
await page.mouse.move(900, 400);
await page.mouse.wheel(0, 800);
await page.waitForTimeout(600);
const y1 = await page.evaluate(() => document.querySelector('.site').scrollTop);
check('home: wheel over hero scrolls the page (not trapped)', y1 > y0 + 200, `scrollTop ${y0} → ${y1}`);
await page.evaluate(() => document.querySelector('#collection-title')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(1800);
await page.screenshot({ path: path.join(SHOTS, '11-home-collection.png') });
const homeCards = await page.locator('[data-testid^=sample-card-]').count();
check('home: collection mosaic shows a curated set', homeCards >= 8, `${homeCards} cards`);
await page.evaluate(() => document.querySelector('.story')?.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(SHOTS, '12-home-story.png') });
await page.evaluate(() => document.querySelector('#pro-title')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(SHOTS, '13-home-for-teams.png') });
const leadOnHome = await page.locator('[data-testid=lead-form]').count();
check('home: no sales form interrupting the page', leadOnHome === 0);
const heroPaused = await page.evaluate(() => window.__heroEngine?.paused);
check('home: hero engine pauses when scrolled off-screen', heroPaused === true);

// ── Lead form (its own page) ──
await page.goto(`${BASE}/get-a-walkthrough`);
await page.waitForTimeout(1200);
await page.locator('[data-testid=lead-form] button[type=submit]').click();
const errCount = await page.locator('[data-testid=lead-form] .err').count();
check('lead: validates required fields', errCount === 4, `${errCount} errors shown`);
await page.screenshot({ path: path.join(SHOTS, '14-home-lead.png') });
await page.fill('#lf-email', 'pm@contractor.example');
await page.fill('#lf-company', 'Example Builders');
await page.selectOption('#lf-role', 'contractor');
await page.selectOption('#lf-capture', 'construction');
await Promise.all([page.waitForURL(/spatialsense\.app/, { timeout: 15000 }).catch(() => null), page.locator('[data-testid=lead-form] button[type=submit]').click()]);
const hu = handoff ? new URL(handoff) : null;
check(
  'lead: hands off to spatialsense.app/free-trial with prefill + UTM',
  hu && hu.pathname === '/free-trial' && hu.searchParams.get('email') === 'pm@contractor.example' && hu.searchParams.get('utm_source') === 'splat_studio' && hu.searchParams.get('role') === 'contractor',
  handoff ?? 'no navigation',
);

// ── Explore + sample deep link ──
await page.goto(`${BASE}/explore`);
await page.waitForTimeout(800);
const cards = await page.locator('[data-testid^=sample-card-]').count();
check('explore: public gallery has a curated collection (≥ 15 scenes)', cards >= 15, `${cards} cards`);
await page.screenshot({ path: path.join(SHOTS, '15-explore.png') });
const tabs = await page.locator('.cats .cat').allInnerTexts();
await page.locator('.cats .cat', { hasText: /^Vehicles/ }).click();
await page.waitForTimeout(500);
const vehicleCards = await page.locator('[data-testid^=sample-card-]').count();
check('explore: category tabs filter the collection', tabs.length >= 8 && vehicleCards > 0 && vehicleCards < cards, `${tabs.length} tabs · Vehicles shows ${vehicleCards}`);
await page.screenshot({ path: path.join(SHOTS, '15b-explore-vehicles.png') });
await page.goto(`${BASE}/credits`);
await page.waitForTimeout(600);
const creditRows = await page.locator('table.credits tbody tr').count();
const creditText = await page.locator('table.credits').innerText();
check('credits: every public scene credited with author + licence', creditRows === cards && /CC BY 4.0/.test(creditText) && /MIT/.test(creditText), `${creditRows} rows`);
await page.goto(`${BASE}/explore?internal=1`);
await page.waitForTimeout(800);
const internalCards = await page.locator('[data-testid^=sample-card-]').count();
const banner = await page.locator('.internal-banner').isVisible();
check('explore: internal mode adds unlicensed scenes, clearly labelled', internalCards > cards && banner, `${internalCards} cards`);
await page.screenshot({ path: path.join(SHOTS, '16-explore-internal.png') });

await page.goto(`${BASE}/explore/construction-site`);
await page.evaluate(hideHints);
const t0 = Date.now();
const firstPh = await waitPhase(['refining', 'ready'], 60000);
const early = await page.evaluate(() => ({ first: window.__splatStudio.load.firstLightMs, active: window.__splatStudio.getStats().activeSplats, phase: window.__splatStudio.load.phase }));
check('sample: fast preview is explorable while full detail streams', ['refining', 'ready'].includes(firstPh) && early.first < 15000 && early.active > 0, `first splats ${Math.round(early.first)} ms · ${early.active.toLocaleString()} splats · phase ${early.phase}`);
await page.screenshot({ path: path.join(SHOTS, '23-viewer-sample-preview-refining.png') });
// move the camera during the upgrade: the swap must not reset it
await page.mouse.move(720, 450);
await page.mouse.down();
await page.mouse.move(900, 470, { steps: 20 });
await page.mouse.up();
await page.waitForTimeout(800);
const poseBefore = await page.evaluate(() => window.__splatStudio.rig.getGoal());
const sp = await waitPhase(['ready'], 300000);
const si = await page.evaluate(() => ({ info: window.__splatStudio.info, upgraded: window.__splatStudio.upgradedFromPreview, readyMs: window.__splatStudio.load.readyMs, pose: window.__splatStudio.rig.getGoal() }));
check('sample: full scene replaces the preview in place', sp === 'ready' && si.upgraded && si.info?.totalSplats === 6956285, `${si.info?.totalSplats?.toLocaleString()} splats · full detail at ${Math.round(si.readyMs)} ms (wall ${Date.now() - t0} ms)`);
const dYaw = Math.abs(si.pose.yaw - poseBefore.yaw);
const dDist = Math.abs(si.pose.distance / poseBefore.distance - 1);
// a full re-frame would move yaw by ~0.35 rad and distance by ~45%; allow only inertia residue
check('sample: swap keeps the visitor\'s camera', dYaw < 0.01 && dDist < 0.01, `Δyaw ${dYaw.toExponential(2)} rad · Δdistance ${(dDist * 100).toFixed(3)}%`);
m = await meta();
check('sample: per-scene SEO meta + OG image', /Steel-frame construction site/.test(m.title) && m.og?.includes('/posters/construction-site.jpg'), m.title);
// orbit so the report has a real "while moving" measurement
await page.mouse.move(720, 450);
await page.mouse.down();
for (let i = 0; i < 80; i++) {
  await page.mouse.move(720 + Math.sin(i / 10) * 220, 450);
  await page.waitForTimeout(16);
}
await page.mouse.up();
await page.waitForTimeout(800);
await page.click('[data-testid=report-button]');
await page.waitForTimeout(500);
const reportText = await page.locator('[data-testid=scene-report]').innerText().catch(() => '');
const reportHref = await page.locator('[data-testid=report-cta]').getAttribute('href').catch(() => '');
check('scene report: shows measured facts', /6,956,285/.test(reportText) && /While moving/.test(reportText) && /(First splats|Preview) on screen/.test(reportText) && /Full detail ready/.test(reportText), reportText.split('\n').slice(1, 9).join(' | '));
check('scene report: recommends RAD + keeping colour for this .splat', /Convert to RAD/.test(reportText) && /view-dependent colour/i.test(reportText));
check('scene report: CTA tagged health_report', /utm_source=splat_studio/.test(reportHref) && /utm_medium=health_report/.test(reportHref), reportHref);
await page.screenshot({ path: path.join(SHOTS, '17-viewer-scene-report.png') });
await page.click('[data-testid=report-button]');

await page.click('[data-testid=pro-menu]');
await page.waitForTimeout(250);
await page.click('[data-testid=pro-bim]');
await page.waitForTimeout(300);
const gate = await page.locator('[data-testid=pro-gate]').innerText().catch(() => '');
check('pro tool gate explains the SpatialSense feature', /Overlay your BIM/.test(gate), gate.split('\n')[0]);
await page.screenshot({ path: path.join(SHOTS, '18-viewer-pro-gate.png') });
await page.keyboard.press('Escape');

const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click('[data-testid=capture-button]')]);
let dlInfo = 'no download';
if (dl) {
  const f = path.join(os.tmpdir(), `capture-${Date.now()}.png`);
  await dl.saveAs(f);
  const b = fs.readFileSync(f);
  dlInfo = `${dl.suggestedFilename()} · ${b.readUInt32BE(16)}×${b.readUInt32BE(20)} · ${Math.round(b.length / 1024)} KB`;
  fs.copyFileSync(f, path.join(SHOTS, '19-export-capture.png'));
}
check('capture: exports a PNG of the current view', !!dl && /spatialsense\.png$/.test(dl.suggestedFilename()), dlInfo);

const promptShown = await page.locator('[data-testid=usecase-prompt]').waitFor({ timeout: 26000 }).then(() => true).catch(() => false);
check('sample → product prompt appears after exploring (not before)', promptShown);
if (promptShown) await page.screenshot({ path: path.join(SHOTS, '20-viewer-usecase-prompt.png') });

// the next page load resets the in-memory event buffer: keep what this page recorded
const eventsSamplePage = await page.evaluate(() => window.__growthEvents ?? []);

// ── A third-party gallery scene opens, with its credit shown ──
await page.goto(`${BASE}/explore/bmw-m235`);
await page.evaluate(hideHints);
const bmw = await waitPhase(['ready'], 90000);
await page.waitForTimeout(2000);
const credit = await page.locator('[data-testid=scene-credit]').innerText().catch(() => '');
check('gallery scene: BMW opens in 3D with its author + licence credited', bmw === 'ready' && /roman-apollo/.test(credit) && /MIT/.test(credit), credit);
await page.screenshot({ path: path.join(SHOTS, '24-viewer-bmw.png') });

// ── Local file: analytics must never contain the filename ──
if (fs.existsSync(LOCAL)) {
  await page.setInputFiles('[data-testid="file-input"]', LOCAL);
  await waitPhase(['ready'], 120000);
}
const events = [...eventsSamplePage, ...(await page.evaluate(() => window.__growthEvents ?? []))];
const names = events.map((e) => e.event);
const payload = JSON.stringify(events);
const localName = path.basename(LOCAL);
check(
  'analytics: funnel events recorded',
  ['landing_page_viewed', 'sample_gallery_viewed', 'file_load_started', 'file_loaded', 'scene_health_report_viewed', 'capture_exported', 'demo_requested', 'lead_submitted'].every((n) => names.includes(n)) || ['file_load_started', 'file_loaded', 'scene_health_report_viewed', 'capture_exported'].every((n) => names.includes(n)),
  [...new Set(names)].join(', '),
);
check('analytics: no file names, emails or company in any payload', !payload.includes(localName) && !payload.includes('construction.splat') && !payload.includes('@') && !payload.includes('Example Builders'), `${events.length} events checked`);

// ── Mobile ──
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const mp = await mobile.newPage();
await mp.goto(`${BASE}/`);
await mp.waitForTimeout(2500);
const mHero = await mp.evaluate(() => ({ engine: !!window.__heroEngine, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
check('mobile: poster-only hero (no splat download), no horizontal overflow', !mHero.engine && !mHero.overflow);
await mp.screenshot({ path: path.join(SHOTS, '21-mobile-home.png') });
await mp.goto(`${BASE}/explore`);
await mp.waitForTimeout(1000);
await mp.screenshot({ path: path.join(SHOTS, '22-mobile-explore.png') });
await mobile.close();

check('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
fs.writeFileSync(path.join(ROOT, 'docs/e2e-growth-report.json'), JSON.stringify({ when: new Date().toISOString(), checks }, null, 2));
const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
