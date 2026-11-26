import { describe, expect, it } from 'vitest';

import { AdaptiveResolution, classifyGpu, defaultQualityFor, presetFor, QUALITY_LEVELS } from './quality';

describe('quality presets', () => {
  it('increase detail monotonically', () => {
    const p = QUALITY_LEVELS.map((l) => presetFor(l, 'high', 900, 2));
    for (let i = 1; i < p.length; i++) {
      expect(p[i]!.splatBudget).toBeGreaterThan(p[i - 1]!.splatBudget);
      expect(p[i]!.pixelRatioCap).toBeGreaterThanOrEqual(p[i - 1]!.pixelRatioCap);
      expect(p[i]!.lodRenderScale).toBeLessThanOrEqual(p[i - 1]!.lodRenderScale);
      expect(p[i]!.maxSh).toBeGreaterThanOrEqual(p[i - 1]!.maxSh);
    }
  });

  it('never exceeds the device pixel ratio', () => {
    expect(presetFor('ultra', 'high', 900, 1).pixelRatioCap).toBe(1);
  });

  it('caps the backbuffer short side (2160 desktop, 1080 mobile)', () => {
    // 1440-px short side at DPR 3 would be 4320 px; cap to 2160 → 1.5×
    expect(presetFor('ultra', 'high', 1440, 3).pixelRatioCap).toBeCloseTo(1.5, 5);
    // phone: 390-px short side at DPR 3 → 1080/390 ≈ 2.77, but Quality caps at 2
    expect(presetFor('quality', 'mobile', 390, 3).pixelRatioCap).toBe(2);
    expect(presetFor('ultra', 'mobile', 390, 3).pixelRatioCap).toBeCloseTo(1080 / 390, 5);
  });

  it('uses smaller budgets on weaker GPUs, below Spark\'s 2.5 M default at Quality', () => {
    const high = presetFor('quality', 'high', 900, 2).splatBudget;
    expect(high).toBeLessThan(2_500_000);
    expect(presetFor('quality', 'standard', 900, 2).splatBudget).toBeLessThan(high);
    expect(presetFor('quality', 'mobile', 390, 3).splatBudget).toBeLessThan(presetFor('quality', 'standard', 900, 2).splatBudget);
  });

  it('defaults to Quality on strong GPUs and Balanced elsewhere', () => {
    expect(defaultQualityFor('high')).toBe('quality');
    expect(defaultQualityFor('standard')).toBe('balanced');
    expect(defaultQualityFor('mobile')).toBe('balanced');
  });
});

describe('GPU classification', () => {
  it('recognises common GPUs', () => {
    expect(classifyGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', false)).toBe('high');
    expect(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)', false)).toBe('high');
    expect(classifyGpu('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)', false)).toBe('standard');
    expect(classifyGpu('Google SwiftShader', false)).toBe('mobile');
    expect(classifyGpu('Apple GPU', true)).toBe('mobile');
  });
});

describe('adaptive resolution', () => {
  it('trims splat budget first, then resolution, and recovers when fast', () => {
    const a = new AdaptiveResolution();
    let t = 0;
    for (let i = 0; i < 12; i++) a.push(40, (t += 40));
    expect(a.scale).toBeLessThan(1);
    expect(a.budget).toBe(1); // resolution is the first lever: softer beats splats popping
    for (let i = 0; i < 200; i++) a.push(60, (t += 60));
    expect(a.scale).toBeCloseTo(0.7, 5);
    expect(a.budget).toBeCloseTo(0.6, 5); // last resort, with a high floor
    for (let i = 0; i < 1500; i++) a.push(8, (t += 8));
    expect(a.scale).toBe(1);
    expect(a.budget).toBe(1);
  });

  it('ignores idle gaps and garbage samples', () => {
    const a = new AdaptiveResolution();
    for (let i = 0; i < 50; i++) a.push(i % 2 ? 900 : Number.NaN, i * 1000);
    expect(a.scale).toBe(1);
  });
});
