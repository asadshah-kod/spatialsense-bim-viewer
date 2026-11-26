import { describe, expect, it } from 'vitest';

import { AdaptiveResolution, classifyGpu, defaultQualityFor, graphicsQualityFor, presetFor, QUALITY_LEVELS, settledGraphicsQuality } from './quality';

describe('quality presets map to real runtime controls', () => {
  const presets = QUALITY_LEVELS.map((q) => presetFor(q, 'high', 1080, 3));

  it('raise resolution and detail with each step', () => {
    for (let i = 1; i < presets.length; i++) {
      expect(presets[i]!.pixelRatioCap).toBeGreaterThanOrEqual(presets[i - 1]!.pixelRatioCap);
      expect(presets[i]!.detailLevel).toBeGreaterThan(presets[i - 1]!.detailLevel);
    }
    expect(presets.map((p) => p.edges)).toEqual([false, true, true, true]);
    expect(presets.map((p) => p.fullGeometry)).toEqual([false, false, true, true]);
    expect(presets.map((p) => p.reduceDetailWhileMoving)).toEqual([true, true, true, false]);
  });

  it('cap the pixel ratio by device pixel ratio and, on phones, a 1080 px short side', () => {
    expect(presetFor('ultra', 'high', 900, 1).pixelRatioCap).toBe(1);
    expect(presetFor('quality', 'high', 1080, 2).pixelRatioCap).toBe(2);
    expect(presetFor('ultra', 'mobile', 1170, 3).pixelRatioCap).toBe(1);
    expect(presetFor('performance', 'high', 900, 0.4).pixelRatioCap).toBe(0.5);
  });

  it('map detail to Fragments graphicsQuality: 0 → default threshold, 100 → keep everything', () => {
    expect(settledGraphicsQuality(0)).toBe(0);
    expect(settledGraphicsQuality(100)).toBeCloseTo(4 / 3);
    expect(settledGraphicsQuality(250)).toBeCloseTo(4 / 3);
  });

  it('drop small items while moving unless the preset keeps full detail', () => {
    const balanced = presetFor('balanced', 'high', 1080, 2);
    const ultra = presetFor('ultra', 'high', 1080, 2);
    expect(graphicsQualityFor(balanced, true)).toBe(-1);
    expect(graphicsQualityFor(balanced, false)).toBeGreaterThan(0);
    expect(graphicsQualityFor(ultra, true)).toBe(graphicsQualityFor(ultra, false));
  });

  it('pick defaults by GPU class', () => {
    expect(classifyGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', false)).toBe('high');
    expect(classifyGpu('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620)', false)).toBe('standard');
    expect(classifyGpu('Google SwiftShader', false)).toBe('mobile');
    expect(classifyGpu('NVIDIA', true)).toBe('mobile');
    expect(defaultQualityFor('high')).toBe('quality');
    expect(defaultQualityFor('standard')).toBe('balanced');
  });
});

describe('adaptive resolution while moving', () => {
  it('steps down on slow frames, recovers on fast ones, and resets', () => {
    const a = new AdaptiveResolution();
    let t = 0;
    for (let i = 0; i < 8; i++) a.push(40, (t += 40));
    expect(a.scale).toBeLessThan(1);
    expect(a.scale).toBeGreaterThanOrEqual(0.7);
    const low = a.scale;
    t += 400;
    for (let i = 0; i < 8; i++) a.push(8, (t += 8));
    expect(a.scale).toBeGreaterThan(low);
    a.reset();
    expect(a.scale).toBe(1);
  });

  it('ignores bogus intervals', () => {
    const a = new AdaptiveResolution();
    expect(a.push(Number.NaN, 0)).toBe(false);
    expect(a.push(1000, 0)).toBe(false);
  });
});
