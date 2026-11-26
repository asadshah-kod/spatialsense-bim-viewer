import { describe, expect, it } from 'vitest';

import { populatedCategories, SAMPLES, sampleById, visibleSamples } from '../content/samples';
import { parseRoute, routePath } from '../router';
import type { LoadState, SceneInfo } from '../types/scene';
import { capturedEvents, sanitize, sizeBucket, splatBucket, track } from './events';
import { buildHealthReport, shortGpu } from './healthReport';
import { leadHandoffUrl, spatialSenseUrl } from './links';

describe('analytics privacy', () => {
  it('drops file names, paths, URLs, emails and unknown keys', () => {
    const p = sanitize({ format: 'splat', sample_id: 'construction-site', file_name: 'secret-site.ply', source: 'C:\\projects\\site.las', category: 'https://x.test/a', role: 'me@corp.com', cta_id: 'site.splat', splat_bucket: '<0.5M' });
    expect(p).toEqual({ format: 'splat', sample_id: 'construction-site', splat_bucket: '<0.5M' });
  });
  it('buckets sizes and counts', () => {
    expect(sizeBucket(4e6)).toBe('<10MB');
    expect(sizeBucket(256e6)).toBe('<1GB');
    expect(splatBucket(8e6)).toBe('<10M');
  });
  it('tracks only sanitized properties', () => {
    track('file_loaded', { format: 'ply', file: 'client-hq.ply', first_light_ms: 1200 });
    expect(capturedEvents().at(-1)!.props).toEqual({ format: 'ply', first_light_ms: 1200 });
  });
});

describe('sample catalogue', () => {
  it('never shows unlicensed (internal) scenes publicly', () => {
    expect(visibleSamples(false).some((s) => s.tier === 'internal')).toBe(false);
    expect(sampleById('hobbiton', false)).toBeUndefined();
    expect(sampleById('hobbiton', true)?.tier).toBe('internal');
  });
  it('credits every public scene with an author, licence and source', () => {
    for (const s of visibleSamples(false)) {
      expect(s.credit.author.length).toBeGreaterThan(1);
      expect(s.credit.license.length).toBeGreaterThan(2);
      expect(() => new URL(s.credit.sourceUrl)).not.toThrow();
      expect(s.credit.license).not.toMatch(/NC|no licence/i); // nothing non-commercial or unlicensed in public
    }
  });
  it('has a curated public collection with unique ids, real posters and use-cases', () => {
    const pub = visibleSamples(false);
    expect(pub.length).toBeGreaterThanOrEqual(15);
    expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(SAMPLES.length);
    for (const s of SAMPLES) {
      expect(s.poster).toBe(`/posters/${s.id}.jpg`);
      expect(s.useCase.headline.length).toBeGreaterThan(10);
    }
  });
  it('splat counts for .splat files match their byte sizes', () => {
    for (const s of SAMPLES) if (s.source.name.endsWith('.splat') && s.splatCount && s.source.sizeBytes) expect(s.splatCount).toBe(s.source.sizeBytes / 32);
    const c = SAMPLES.find((x) => x.id === 'construction-site')!;
    expect(c.preview!.rangeBytes! % 32).toBe(0);
  });
  it('construction is one category among many, and empty categories are never offered', () => {
    const cats = populatedCategories(visibleSamples(false));
    expect(cats).toContain('construction');
    expect(cats.length).toBeGreaterThanOrEqual(7);
    expect(cats[0]).not.toBe('construction');
  });
});

describe('router', () => {
  it('round-trips routes', () => {
    for (const p of ['/', '/explore', '/explore/construction-site', '/view', '/get-a-walkthrough', '/credits']) expect(routePath(parseRoute(p))).toBe(p);
    expect(parseRoute('/explore/')).toEqual({ name: 'explore' });
    expect(parseRoute('/nope').name).toBe('not-found');
  });
});

describe('links', () => {
  it('tags every SpatialSense link with placement UTMs', () => {
    const u = new URL(spatialSenseUrl('health_report'));
    expect(u.searchParams.get('utm_source')).toBe('splat_studio');
    expect(u.searchParams.get('utm_medium')).toBe('health_report');
  });
  it('hands leads to the free-trial page with answers prefilled', () => {
    const u = new URL(leadHandoffUrl({ email: ' a@b.co ', company: 'Acme', role: 'contractor', captureType: 'construction', offer: 'walkthrough' }));
    expect(u.origin + u.pathname).toBe('https://www.spatialsense.app/free-trial');
    expect(u.searchParams.get('email')).toBe('a@b.co');
    expect(u.searchParams.get('role')).toBe('contractor');
  });
});

describe('scene health report', () => {
  const info: SceneInfo = { id: 'x', name: 'site.splat', sizeBytes: 256_000_000, format: 'splat', formatLabel: 'SPLAT', sourceKind: 'file', totalSplats: 8_000_000, shDegree: 0, lodMode: 'built-in-browser' };
  const load: LoadState = { phase: 'ready', bytesProgress: 1, bytesLoaded: 1, bytesTotal: 1, startedAt: 0, firstLightMs: 21400, readyMs: 21400, error: null };

  it('reports only measured facts and gives format-driven advice', () => {
    const r = buildHealthReport({ info, load, motion: { fps: 51.2, width: 2880, height: 1800 }, gpu: { renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)' }, hiddenFloaterFraction: 0.054 });
    const facts = Object.fromEntries(r.facts.map((f) => [f.label, f.value]));
    expect(facts['Splats']).toBe('8,000,000');
    expect(facts['First splats on screen']).toBe('21.4 s');
    expect(facts['While moving']).toBe('51 fps at 2880×1800 on Apple M3');
    expect(facts['Floaters hidden']).toMatch(/^≈5\.4%/);
    expect(r.recommendations.map((x) => x.id)).toEqual(['large-browser-lod', 'keep-sh', 'floaters']);
    // never promise a number we didn't measure
    for (const rec of r.recommendations) expect(rec.detail).not.toMatch(/\d+\s*(x|×|%)\s*faster/i);
  });

  it('omits what was not measured', () => {
    const r = buildHealthReport({ info: { ...info, totalSplats: null, format: 'rad', formatLabel: 'RAD', lodMode: 'paged', shDegree: null }, load: { ...load, firstLightMs: null }, motion: null, gpu: { renderer: '' }, hiddenFloaterFraction: null });
    const labels = r.facts.map((f) => f.label);
    expect(labels).not.toContain('Splats');
    expect(labels).not.toContain('While moving');
    expect(labels).not.toContain('First splats on screen');
    expect(r.recommendations).toEqual([]);
  });

  it('separates preview time from full-detail time after a progressive upgrade', () => {
    const r = buildHealthReport({ info, load: { ...load, firstLightMs: 3700, readyMs: 50800 }, motion: null, gpu: { renderer: '' }, hiddenFloaterFraction: null, upgradedFromPreview: true });
    const facts = Object.fromEntries(r.facts.map((f) => [f.label, f.value]));
    expect(facts['Preview on screen']).toBe('3.7 s');
    expect(facts['Full detail ready']).toBe('50.8 s');
    expect(facts['First splats on screen']).toBeUndefined();
    expect(r.recommendations[0]!.detail).toMatch(/before full detail appeared \(50\.8 s\)/);
  });

  it('shortens GPU names', () => {
    expect(shortGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 4070');
  });
});
