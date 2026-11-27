// End-to-end checks for the site and growth experience: home hero, gallery, sample deep link,
// Scene report, capture, pro-tool gates, lead hand-off, analytics privacy, SEO meta, mobile.
//
//   npm run dev          (terminal 1)
//   node scripts/e2e-growth.mjs [--ifc path/to/model.ifc] [--url http://127.0.0.1:5200]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const BASE = arg('--url', 'http://127.0.0.1:5200');
const LOCAL = path.resolve(arg('--ifc', path.join(ROOT, 'public/samples/ifc/tall-building.ifc')));
const SHOTS = path.join(ROOT, 'docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const pw = process.env.PLAYWRIGHT_MODULE ?? path.join(ROOT, '../kodifly-platform/node_modules/.pnpm/playwright@1.60.0/node_modules/playwright');
const { chromium } = createRequire(import.meta.url)(pw);
const samples = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/sampleData.json'), 'utf8'));

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const hideHints = `const st=document.createElement('style');st.textContent='.nav-hint{visibility:hidden!important}';document.head.appendChild(st);`;

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-gpu', '--ignore-gpu-blocklist'] });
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
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 200));
});
const waitPhase = async (want, ms, sel = '__bimViewer') => {
  const t0 = Date.now();
  let ph;
  while (Date.now() - t0 < ms) {
    ph = await page.evaluate((s) => window[s]?.load.phase, sel).catch(() => null);
    if (want.includes(ph) || ph === 'error') return ph;
    await page.waitForTimeout(150);
  }
  return ph;
};
const meta = () =>
  page.evaluate(() => ({
    title: document.title,
    desc: document.querySelector('meta[name=description]')?.content,
    canonical: document.querySelector('link[rel=canonical]')?.href,
    og: document.querySelector('meta[property="og:image"]')?.content,
    ld: JSON.parse(document.getElementById('route-jsonld')?.textContent || '[]').map((x) => x['@type']),
  }));

// ── Home ──
await page.goto(`${BASE}/`);
check('home: hero heading visible', await page.getByRole('heading', { name: /Explore your model in 3D/ }).isVisible());
const heroPh = await waitPhase(['ready'], 60000, '__heroEngine');
const heroInfo = await page.evaluate(() => ({ first: window.__heroEngine?.load.firstLightMs, triangles: window.__heroEngine?.getStats().triangles, name: window.__heroEngine?.info?.name }));
check('home: live hero model renders', heroPh === 'ready' && heroInfo.triangles > 0, `${heroInfo.name} · first frame ${Math.round(heroInfo.first)} ms · ${heroInfo.triangles} triangles`);
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(SHOTS, '10-home-hero.png') });
let m = await meta();
check('home: SEO meta + JSON-LD', /IFC Viewer/.test(m.title) && m.desc?.length > 50 && m.canonical?.endsWith('/') && m.og?.endsWith('.jpg') && m.ld.includes('SoftwareApplication'), `${m.title} · ${m.ld.join(', ')}`);
// drag turns the hero model
const yawA = await page.evaluate(() => window.__heroEngine.rig.getGoal().yaw);
await page.mouse.move(720, 620);
await page.mouse.down();
await page.mouse.move(900, 620, { steps: 15 });
await page.mouse.up();
await page.waitForTimeout(300);
const yawB = await page.evaluate(() => window.__heroEngine.rig.getGoal().yaw);
check('home: drag turns the hero model', Math.abs(yawB - yawA) > 0.1, `yaw ${yawA.toFixed(2)} → ${yawB.toFixed(2)}`);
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
const compare = await page.locator('.pro img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src')));
check('home: compare slider shows the two discipline models', compare.includes('/posters/compare-architecture.jpg') && compare.includes('/posters/compare-structural.jpg'), compare.join(' + '));
await page.evaluate(() => document.querySelector('.pro .fineprint')?.scrollIntoView({ block: 'end' }));
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(SHOTS, '12-home-compare.png') });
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
  hu && hu.pathname === '/free-trial' && hu.searchParams.get('email') === 'pm@contractor.example' && hu.searchParams.get('utm_source') === 'bim_viewer' && hu.searchParams.get('role') === 'contractor',
  handoff ?? 'no navigation',
);

// ── Explore + credits ──
await page.goto(`${BASE}/explore`);
await page.waitForTimeout(800);
const cards = await page.locator('[data-testid^=sample-card-]').count();
check('explore: gallery shows every sample', cards === samples.length, `${cards} cards`);
await page.screenshot({ path: path.join(SHOTS, '15-explore.png') });
const tabs = await page.locator('.cats .cat').allInnerTexts();
await page.locator('.cats .cat', { hasText: /^Infrastructure/ }).click();
await page.waitForTimeout(500);
const infraCards = await page.locator('[data-testid^=sample-card-]').count();
check('explore: category tabs filter the collection (only populated ones shown)', tabs.length >= 5 && infraCards > 0 && infraCards < cards, `${tabs.length} tabs (${tabs.map((t) => t.split('\n')[0]).join(', ')}) · Infrastructure shows ${infraCards}`);
await page.screenshot({ path: path.join(SHOTS, '15b-explore-infrastructure.png') });
await page.goto(`${BASE}/credits`);
await page.waitForTimeout(600);
const creditRows = await page.locator('table.credits tbody tr').count();
const creditText = await page.locator('table.credits').innerText();
check('credits: every sample credited with author, licence, source and schema', creditRows === cards && /CC BY 4.0/.test(creditText) && /MIT/.test(creditText) && /IFC4X3/.test(creditText) && /Original IFC/.test(creditText), `${creditRows} rows`);
await page.screenshot({ path: path.join(SHOTS, '16-credits.png') });

// ── A gallery sample, deep-linked ──
const deep = samples.find((s) => s.id === 'advanced-project') ?? samples[0];
await page.goto(`${BASE}/explore/${deep.id}`);
await page.evaluate(hideHints);
const t0 = Date.now();
const sp = await waitPhase(['ready'], 90000);
const si = await page.evaluate(() => ({ info: window.__bimViewer.info, load: window.__bimViewer.load, tri: window.__bimViewer.getStats().triangles }));
check('sample: pre-converted model opens fast, without converting in the browser', sp === 'ready' && si.info.prebuilt && si.tri > 0, `${deep.title}: ${(si.load.bytesLoaded / 1048576).toFixed(1)} MB .frag (IFC ${(deep.sizeBytes / 1048576).toFixed(0)} MB) · first frame ${Math.round(si.load.firstLightMs)} ms (wall ${Date.now() - t0} ms)`);
m = await meta();
check('sample: per-model SEO meta, OG image and 3DModel JSON-LD', m.title.includes(deep.title) && m.og?.endsWith(`/posters/${deep.id}.jpg`) && m.ld.includes('3DModel') && m.ld.includes('BreadcrumbList'), m.title);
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
check(
  'scene report: shows measured facts',
  reportText.includes(deep.elementCount.toLocaleString('en-US')) && /IFC schema\s+IFC2X3/.test(reportText) && /Storeys/.test(reportText) && /Conversion \(at build\)/.test(reportText) && /While moving/.test(reportText) && /First frame on screen/.test(reportText),
  reportText.split('\n').slice(1, 12).join(' | '),
);
check('scene report: a 44 MB IFC is pointed to server conversion in SpatialSense', /Convert once/.test(reportText) && /Compare the design with the site/.test(reportText));
check('scene report: CTA tagged health_report', /utm_source=bim_viewer/.test(reportHref) && /utm_medium=health_report/.test(reportHref), reportHref);
await page.screenshot({ path: path.join(SHOTS, '17-viewer-scene-report.png') });
await page.click('[data-testid=report-button]');

// the Share pill in the top bar opens the same Share gate (as on the Splat Viewer)
const pill = page.locator('[data-testid=topbar-share]');
const pillFirst = await page.evaluate(() => document.querySelector('.tb-right')?.firstElementChild?.getAttribute('data-testid'));
await pill.click();
await page.waitForTimeout(400);
const pillGate = await page.locator('[data-testid=pro-gate]').innerText().catch(() => '');
const pillHref = await page.locator('[data-testid=pro-gate] a').getAttribute('href').catch(() => '');
const ph = pillHref ? new URL(pillHref) : null;
check(
  'share pill: first in the top bar, opens the Share gate with the Splat Viewer CTA',
  pillFirst === 'topbar-share' && /^Share this model with your team/.test(pillGate) && /Try it in SpatialSense/.test(pillGate) && ph?.origin + ph?.pathname === 'https://www.spatialsense.app/' && ph?.searchParams.get('tool') === 'share',
  `${pillGate.split('\n')[0]} → ${pillHref}`,
);
await page.screenshot({ path: path.join(SHOTS, '27-viewer-share-pill.png') });
await pill.click();
await page.waitForTimeout(300);
check('share pill: a second click closes the gate', (await page.locator('[data-testid=pro-gate]').count()) === 0);

await page.click('[data-testid=pro-menu]');
await page.waitForTimeout(400);
const menuItems = await page.locator('.more-pop[aria-label="SpatialSense tools"] [role=menuitem]').allInnerTexts();
check('tools menu: exactly Share, Model tree, 2D / 3D, Storeys, First person, Select', menuItems.map((t) => t.trim()).join('|') === 'Share|Model tree|2D / 3D|Storeys|First person|Select', menuItems.map((t) => t.trim()).join(' · '));
await page.screenshot({ path: path.join(SHOTS, '18-viewer-pro-gate.png') });
await page.click('[data-testid=pro-share]');
await page.waitForTimeout(300);
const shareGate = page.locator('[data-testid=pro-gate]');
const shareText = await shareGate.innerText().catch(() => '');
const shareHref = await shareGate.locator('a').getAttribute('href').catch(() => '');
const su = shareHref ? new URL(shareHref) : null;
check(
  'share gate: base copy, Splat Viewer CTA tagged with the tool',
  /^Share this model with your team/.test(shareText) && /send a link stakeholders can open on any device, with access control and comments/.test(shareText) && /Try it in SpatialSense/.test(shareText) && su?.pathname === '/' && su.searchParams.get('tool') === 'share' && su.searchParams.get('utm_medium') === 'pro_tool',
  shareText.split('\n').slice(0, 2).join(' / '),
);
await page.screenshot({ path: path.join(SHOTS, '18b-viewer-share-gate.png') });
await shareGate.locator('a').click({ modifiers: [] }).catch(() => {});
await page.waitForTimeout(300);
const shareEvent = await page.evaluate(() => (window.__growthEvents ?? []).some((e) => e.event === 'upgrade_cta_clicked' && e.props.cta_id === 'pro_share' && e.props.placement === 'pro_tool'));
check('share gate: CTA click tracked like the base (upgrade_cta_clicked, pro_share)', shareEvent);
await page.bringToFront();
await page.keyboard.press('Escape');
await page.click('[data-testid=pro-menu]');
await page.waitForTimeout(250);
await page.click('[data-testid=pro-explorer]');
await page.waitForTimeout(300);
const gate = await page.locator('[data-testid=pro-gate]').innerText().catch(() => '');
check('pro tool gate names the tool and what it does in SpatialSense', /^Model tree/.test(gate) && /Browse, search, show or hide objects/.test(gate) && /in SpatialSense/.test(gate) && /Sign up for free today/.test(gate), gate.split('\n').slice(0, 2).join(' / '));
await page.keyboard.press('Escape');

const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click('[data-testid=capture-button]')]);
let dlInfo = 'no download';
if (dl) {
  const f = path.join(os.tmpdir(), `capture-${Date.now()}.png`);
  await dl.saveAs(f);
  const b = fs.readFileSync(f);
  dlInfo = `${dl.suggestedFilename()} · ${b.readUInt32BE(16)}×${b.readUInt32BE(20)} · ${Math.round(b.length / 1024)} KB`;
  fs.copyFileSync(f, path.join(SHOTS, '19-export-capture.png'));
  fs.rmSync(f);
}
check('capture: exports a PNG of the current view', !!dl && /spatialsense\.png$/.test(dl.suggestedFilename()), dlInfo);

const promptShown = await page.locator('[data-testid=usecase-prompt]').waitFor({ timeout: 26000 }).then(() => true).catch(() => false);
check('sample → product prompt appears after exploring (not before)', promptShown);
if (promptShown) await page.screenshot({ path: path.join(SHOTS, '20-viewer-usecase-prompt.png') });

// the next page load resets the in-memory event buffer: keep what this page recorded
const eventsSamplePage = await page.evaluate(() => window.__growthEvents ?? []);

// ── Another gallery model opens, with its credit shown ──
await page.goto(`${BASE}/explore/tall-building`);
await page.evaluate(hideHints);
const tall = await waitPhase(['ready'], 60000);
await page.waitForTimeout(2200);
const credit = await page.locator('[data-testid=scene-credit]').innerText().catch(() => '');
check('gallery model: Tall Building opens in 3D with its author + licence credited', tall === 'ready' && /André Wisén/.test(credit) && /MIT/.test(credit), credit);
await page.screenshot({ path: path.join(SHOTS, '24-viewer-sample.png') });

// ── Blog ──
await page.goto(`${BASE}/`);
await page.locator('.site-nav').getByRole('link', { name: 'Blog' }).click();
await page.waitForTimeout(900);
const blogCards = await page.locator('[data-testid^=post-card-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('post-card-', '') + (e.classList.contains('feature') ? '*' : '')));
const blogCurrent = await page.locator('.site-nav [aria-current=page]').innerText().catch(() => '');
const footerBlog = await page.locator('.site-footer nav a').allInnerTexts();
m = await meta();
check(
  'blog: nav and footer link to it; index lists every post, newest featured',
  page.url().endsWith('/blog') && blogCurrent === 'Blog' && footerBlog.join('|').startsWith('Gallery|Blog|') && blogCards.length === 3 && blogCards[0].endsWith('*') && m.ld.includes('Blog'),
  `${blogCards.join(', ')} · ${m.title}`,
);
await page.screenshot({ path: path.join(SHOTS, '28-blog.png') });
await page.locator('[data-testid=post-card-what-is-an-ifc-file]').click();
await page.waitForTimeout(900);
const post = await page.evaluate(() => ({
  h1: document.querySelector('.post h1')?.textContent,
  meta: document.querySelector('.post-meta')?.textContent,
  h2s: document.querySelectorAll('.prose h2').length,
  table: !!document.querySelector('.prose table'),
  hero: document.querySelector('.post-hero')?.getAttribute('src'),
  tryBtn: document.querySelector('.post-try button')?.textContent,
  cta: document.querySelector('.post-cta h2')?.textContent,
  related: document.querySelectorAll('.post-related .post-card').length,
}));
m = await meta();
const ogType = await page.evaluate(() => document.querySelector('meta[property="og:type"]')?.content);
check(
  'blog post: article, hero render, sample button, CTA and related posts; article metadata',
  /^What is an IFC file/.test(post.h1) && /min read · SpatialSense team/.test(post.meta) && post.h2s >= 4 && post.table && post.hero === '/posters/tall-building.jpg' && /Open the tall building in 3D/.test(post.tryBtn) && post.related === 2 && ogType === 'article' && m.ld.includes('BlogPosting'),
  `${post.h1} · ${post.meta} · ${post.h2s} sections · ${m.title}`,
);
await page.screenshot({ path: path.join(SHOTS, '29-blog-post.png') });
// an in-article link navigates inside the app
await page.locator('.prose a[href="/view"]').first().click();
await page.waitForTimeout(600);
check('blog post: in-article links navigate within the site', page.url().endsWith('/view') && (await page.getByRole('heading', { name: /Open an IFC model/ }).isVisible()));

// ── /view without a file offers to open one ──
await page.goto(`${BASE}/view`);
await page.waitForTimeout(600);
check('/view without a file explains and offers to open one', await page.getByRole('heading', { name: /Open an IFC model/ }).isVisible());

// ── Local file: analytics must never contain the filename ──
await page.goto(`${BASE}/explore`);
await page.setInputFiles('[data-testid="file-input"]', LOCAL);
await waitPhase(['ready'], 120000);
const events = [...eventsSamplePage, ...(await page.evaluate(() => window.__growthEvents ?? []))];
const names = events.map((e) => e.event);
const payload = JSON.stringify(events);
const localName = path.basename(LOCAL);
check('analytics: funnel events recorded', ['showcase_model_opened', 'file_load_started', 'file_loaded', 'scene_health_report_viewed', 'upgrade_cta_clicked', 'capture_exported', 'sample_gallery_viewed'].every((n) => names.includes(n)) || ['file_load_started', 'file_loaded', 'scene_health_report_viewed', 'capture_exported'].every((n) => names.includes(n)), [...new Set(names)].join(', '));
check('analytics: no file names, emails or company in any payload', !payload.includes(localName) && !payload.includes('.ifc') && !payload.includes('@') && !payload.includes('Example Builders'), `${events.length} events checked`);

// ── Mobile ──
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const mp = await mobile.newPage();
await mp.goto(`${BASE}/`);
await mp.waitForTimeout(2500);
const mHero = await mp.evaluate(() => ({ engine: !!window.__heroEngine, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
check('mobile: poster-only hero (no model download), no horizontal overflow', !mHero.engine && !mHero.overflow);
await mp.screenshot({ path: path.join(SHOTS, '21-mobile-home.png') });
await mp.goto(`${BASE}/explore`);
await mp.waitForTimeout(1000);
await mp.screenshot({ path: path.join(SHOTS, '22-mobile-explore.png') });
await mp.goto(`${BASE}/explore/tall-building`);
const mph = await (async () => {
  const t = Date.now();
  let ph;
  while (Date.now() - t < 60000) {
    ph = await mp.evaluate(() => window.__bimViewer?.load.phase).catch(() => null);
    if (ph === 'ready' || ph === 'error') break;
    await mp.waitForTimeout(200);
  }
  return ph;
})();
await mp.waitForTimeout(1500);
await mp.screenshot({ path: path.join(SHOTS, '23-mobile-viewer.png') });
check('mobile: viewer opens a sample', mph === 'ready');
await mobile.close();

check('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
fs.writeFileSync(path.join(ROOT, 'docs/e2e-growth-report.json'), JSON.stringify({ when: new Date().toISOString(), checks }, null, 2));
const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
