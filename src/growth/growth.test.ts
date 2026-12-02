import { describe, expect, it } from 'vitest';

import { populatedCategories, SAMPLES, sampleById, visibleSamples } from '../content/samples';
import { POSTS } from '../content/blog';
import { jsonLdFor, pageSeo } from '../content/seo';
import { parseRoute, routePath } from '../router';
import type { LoadState, SceneInfo } from '../types/scene';
import { capturedEvents, elementBucket, sanitize, sizeBucket, sizeLimitProps, track } from './events';
import { buildHealthReport, shortGpu } from './healthReport';
import { leadHandoffUrl, SIZE_LIMIT_SIGNUP_URL, spatialSenseUrl, trackSizeLimitSignup } from './links';

describe('analytics privacy', () => {
  it('drops file names, paths, URLs, emails and unknown keys', () => {
    const p = sanitize({
      format: 'ifc',
      sample_id: 'tall-building',
      file_name: 'client-hq.ifc',
      source: 'C:\\projects\\tower.ifc',
      category: 'https://x.test/a',
      role: 'me@corp.com',
      cta_id: 'site.rvt',
      element_bucket: '<10K',
      tool: 'storeys',
    });
    expect(p).toEqual({ format: 'ifc', sample_id: 'tall-building', element_bucket: '<10K', tool: 'storeys' });
  });

  it('buckets sizes and element counts', () => {
    expect(sizeBucket(4e6)).toBe('<10MB');
    expect(sizeBucket(256e6)).toBe('<1GB');
    expect(sizeBucket(null)).toBe('unknown');
    expect(elementBucket(13)).toBe('<1K');
    expect(elementBucket(4_200)).toBe('<10K');
    expect(elementBucket(250_000)).toBe('>=100K');
    expect(elementBucket(null)).toBe('unknown');
  });

  it('tracks only sanitized properties', () => {
    track('file_loaded', { format: 'ifc', file: 'client-hq.ifc', first_light_ms: 1200, schema: 'IFC4' });
    expect(capturedEvents().at(-1)!.props).toEqual({ format: 'ifc', first_light_ms: 1200, schema: 'IFC4' });
  });
});

describe('sample catalogue', () => {
  it('has unique ids and credits every sample with a verified open licence', () => {
    expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(SAMPLES.length);
    for (const s of visibleSamples()) {
      expect(s.credit.author).toBeTruthy();
      expect(s.credit.license).toMatch(/^(MIT|CC BY 4\.0)$/);
      expect(s.credit.sourceUrl).toMatch(/^https:\/\/github\.com\//);
      expect(s.originalUrl).toMatch(/^https:\/\/raw\.githubusercontent\.com\/.+\/[0-9a-f]{40}\//);
      expect(s.source.url).toBe(`/samples/${s.id}.frag`);
      expect(s.source.name).toMatch(/\.ifc$/i);
      expect(s.schema).toMatch(/^IFC(2X3|4|4X3)/);
      expect(s.elementCount).toBeGreaterThan(0);
      expect(s.tier).toBe('A');
    }
  });

  it('hides empty categories', () => {
    expect(populatedCategories([])).toEqual([]);
    const one = visibleSamples().filter((s) => s.categories.includes('structure'));
    expect(populatedCategories(one)).toContain('structure');
    expect(sampleById('missing')).toBeUndefined();
  });
});

describe('router', () => {
  it('round-trips routes', () => {
    for (const p of ['/', '/explore', '/explore/tall-building', '/view', '/get-a-walkthrough', '/credits', '/blog', '/blog/what-is-an-ifc-file']) expect(routePath(parseRoute(p))).toBe(p);
    expect(parseRoute('/blog/')).toEqual({ name: 'blog' });
    expect(parseRoute('/explore/')).toEqual({ name: 'explore' });
    expect(parseRoute('/nope').name).toBe('not-found');
  });
});

describe('search metadata', () => {
  const origin = 'https://bim.example.test';
  it('gives every route a distinct title and a description of sane length', () => {
    const routes = ['/', '/explore', '/view', '/get-a-walkthrough', '/credits', ...SAMPLES.map((s) => `/explore/${s.id}`), '/blog', ...POSTS.map((p) => `/blog/${p.slug}`)].map(parseRoute);
    const titles = routes.map((r) => pageSeo(r).title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const r of routes) {
      const d = pageSeo(r).description;
      expect(d.length).toBeGreaterThan(50);
      expect(d.length).toBeLessThan(320);
    }
  });

  it('emits the structured data each page needs', () => {
    const types = (p: string) => jsonLdFor(parseRoute(p), origin).map((x) => x['@type']);
    expect(types('/')).toEqual(['WebSite', 'SoftwareApplication']);
    expect(types('/explore')).toEqual(['WebSite', 'BreadcrumbList', 'CollectionPage']);
    const s = SAMPLES[0]!;
    const ld = jsonLdFor(parseRoute(`/explore/${s.id}`), origin);
    expect(ld.map((x) => x['@type'])).toEqual(['WebSite', 'BreadcrumbList', '3DModel']);
    expect(ld[2]).toMatchObject({ license: s.credit.licenseUrl, creator: { name: s.credit.author }, url: `${origin}/explore/${s.id}` });
  });

  it('describes the blog and its posts like the Splat Viewer does', () => {
    const types = (p: string) => jsonLdFor(parseRoute(p), origin).map((x) => x['@type']);
    expect(types('/blog')).toEqual(['WebSite', 'BreadcrumbList', 'Blog']);
    const post = POSTS[0]!;
    const ld = jsonLdFor(parseRoute(`/blog/${post.slug}`), origin);
    expect(ld.map((x) => x['@type'])).toEqual(['WebSite', 'BreadcrumbList', 'BlogPosting']);
    expect(ld[2]).toMatchObject({ headline: post.title, datePublished: post.date, publisher: { name: 'SpatialSense', logo: `${origin}/brand/spatialsense-logo.svg` } });
    expect(ld[1]!.itemListElement).toHaveLength(3);
    expect(pageSeo(parseRoute(`/blog/${post.slug}`))).toMatchObject({ type: 'article', publishedTime: post.date });
  });
});

describe('blog posts', () => {
  it('parses every post with its frontmatter, newest first, the IFC guide featured', () => {
    expect(POSTS.map((p) => p.slug)).toEqual(['what-is-an-ifc-file', 'ifc-file-formats-explained', 'bim-for-construction']);
    for (const p of POSTS) {
      expect(p.title.length).toBeGreaterThan(20);
      expect(p.description.length).toBeGreaterThan(80);
      expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.image).toMatch(/^\/posters\/[a-z-]+\.jpg$/);
      if (p.sample) expect(sampleById(p.sample)).toBeDefined();
      expect(p.readingMinutes).toBe(Math.max(1, Math.round(p.markdown.split(/\s+/).length / 220)));
      expect(p.html).toContain('<h2');
    }
  });

  it('links only to pages that exist', () => {
    const known = new Set(['/', '/explore', '/view', '/blog', '/credits', '/get-a-walkthrough', ...SAMPLES.map((s) => `/explore/${s.id}`), ...POSTS.map((p) => `/blog/${p.slug}`)]);
    let checked = 0;
    for (const p of POSTS) {
      for (const [, href] of p.html.matchAll(/href="(\/[^"]*)"/g)) {
        expect([...known], `${p.slug} → ${href}`).toContain(href);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});

describe('links', () => {
  it('tags every SpatialSense link with placement UTMs', () => {
    const u = new URL(spatialSenseUrl('health_report'));
    expect(u.searchParams.get('utm_source')).toBe('bim_viewer');
    expect(u.searchParams.get('utm_medium')).toBe('health_report');
    expect(u.searchParams.get('utm_campaign')).toBe('free_viewer');
  });

  it('hands leads to the free-trial page with answers prefilled', () => {
    const u = new URL(leadHandoffUrl({ email: ' a@b.co ', company: 'Acme', role: 'contractor', captureType: 'construction', offer: 'walkthrough' }));
    expect(u.origin + u.pathname).toBe('https://www.spatialsense.app/free-trial');
    expect(u.searchParams.get('email')).toBe('a@b.co');
    expect(u.searchParams.get('role')).toBe('contractor');
  });
});

describe('scene report', () => {
  const info: SceneInfo = {
    id: 'x',
    name: 'private.ifc',
    sizeBytes: 12 * 1048576,
    format: 'ifc',
    formatLabel: 'IFC',
    sourceKind: 'file',
    schema: 'IFC4X3_ADD2',
    elementCount: 4200,
    storeys: 3,
    categories: 18,
    conversionMs: 2400,
    prebuilt: false,
  };
  const load: LoadState = { phase: 'ready', bytesProgress: 1, conversionProgress: 1, bytesLoaded: 1, bytesTotal: 1, startedAt: 0, firstLightMs: 3100, readyMs: 3100, error: null };
  const fact = (r: ReturnType<typeof buildHealthReport>, label: string) => r.facts.find((f) => f.label === label)?.value;

  it('shows measured facts only and omits motion until the visitor moved', () => {
    const r = buildHealthReport({ info, load, motion: null, gpu: { renderer: 'GPU' } });
    expect(fact(r, 'IFC schema')).toBe('IFC4X3');
    expect(fact(r, 'Elements')).toBe('4,200');
    expect(fact(r, 'Storeys')).toBe('3');
    expect(fact(r, 'Categories')).toBe('18');
    expect(fact(r, 'Conversion in your browser')).toBe('2.4 s');
    expect(fact(r, 'First frame on screen')).toBe('3.1 s');
    expect(fact(r, 'While moving')).toBeUndefined();
    const moved = buildHealthReport({ info, load, motion: { fps: 59.6, width: 2880, height: 1800 }, gpu: { renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)' } });
    expect(fact(moved, 'While moving')).toBe('60 fps at 2880×1800 on Apple M3');
    expect(shortGpu('GPU')).toBe('GPU');
  });

  it('suggests server conversion only when this model was slow or large', () => {
    const ids = (i: SceneInfo) => buildHealthReport({ info: i, load, motion: null, gpu: { renderer: 'GPU' } }).recommendations.map((r) => r.id);
    expect(ids(info)).toEqual(['reality-overlay', 'issues-progress']);
    expect(ids({ ...info, conversionMs: 14_000 })[0]).toBe('server-conversion');
    expect(ids({ ...info, sizeBytes: 120 * 1048576 })[0]).toBe('server-conversion');
    // samples were converted at build time: their conversion time says nothing about this browser
    expect(ids({ ...info, prebuilt: true, conversionMs: 14_000 })).not.toContain('server-conversion');
  });
});

describe('size card funnel', () => {
  it('links to the free trial with size_limit and sends both events', () => {
    const u = new URL(SIZE_LIMIT_SIGNUP_URL);
    expect(u.origin + u.pathname).toBe('https://www.spatialsense.app/free-trial');
    expect(u.searchParams.get('utm_medium')).toBe('size_limit');
    track('file_load_failed', { reason_code: 'size_limit', format: 'ifc', ...sizeLimitProps(1.4 * 1073741824, false) });
    expect(capturedEvents().at(-1)?.props).toMatchObject({ reason_code: 'size_limit', format: 'ifc', size_mb: 1434, device: 'desktop' });
    expect(sizeLimitProps(150 * 1048576, true)).toEqual({ size_mb: 150, device: 'phone' });
    trackSizeLimitSignup();
    expect(capturedEvents().at(-1)).toMatchObject({ event: 'upgrade_cta_clicked', props: { cta_id: 'size_limit_signup', placement: 'size_limit' } });
  });
});
