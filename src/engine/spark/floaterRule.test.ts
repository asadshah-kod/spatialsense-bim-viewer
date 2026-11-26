import { describe, expect, it } from 'vitest';

import { computeFloaterRule, isFloater } from './floaterRule';

/** A synthetic site: dense ground slab, a tall thin crane of small splats, and a haze shell of big splats. */
function site() {
  const c: number[] = [];
  const s: number[] = [];
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  for (let i = 0; i < 20000; i++) { c.push(rnd(-20, 20), rnd(-1, 2), rnd(-20, 20)); s.push(rnd(0.02, 0.3)); } // ground + structure
  const crane: number[] = [];
  for (let i = 0; i < 400; i++) { crane.push(c.length / 3); c.push(5, rnd(2, 60), 3); s.push(rnd(0.02, 0.1)); } // crane boom: tall, thin, small splats
  const haze: number[] = [];
  for (let i = 0; i < 1500; i++) {
    haze.push(c.length / 3);
    const t = rnd(0, Math.PI * 2);
    c.push(Math.cos(t) * rnd(70, 120), rnd(10, 80), Math.sin(t) * rnd(70, 120)); s.push(rnd(3, 12)); // big haze splats far out
  }
  return { centers: new Float32Array(c), sizes: new Float32Array(s), crane, haze };
}

describe('floater rule', () => {
  it('keeps tall thin structure (crane) but hides the haze shell', () => {
    const { centers, sizes, crane, haze } = site();
    const r = computeFloaterRule(centers, sizes)!;
    const craneHidden = crane.filter((i) => isFloater(centers, sizes, i, r.center, r.halfExtents, r.minSize)).length;
    const hazeHidden = haze.filter((i) => isFloater(centers, sizes, i, r.center, r.halfExtents, r.minSize)).length;
    expect(craneHidden).toBe(0);
    expect(hazeHidden / haze.length).toBeGreaterThan(0.95);
  });

  it('never hides small splats, even far outside the core', () => {
    const { centers, sizes } = site();
    const r = computeFloaterRule(centers, sizes)!;
    for (let i = 0; i < sizes.length; i++) if (sizes[i]! <= r.minSize) expect(isFloater(centers, sizes, i, r.center, r.halfExtents, r.minSize)).toBe(false);
  });

  it('hides only a small share of a typical scene', () => {
    const { centers, sizes } = site();
    expect(computeFloaterRule(centers, sizes)!.hiddenFraction).toBeLessThan(0.1);
  });

  it('declines to act on tiny samples', () => {
    expect(computeFloaterRule(new Float32Array(30), new Float32Array(10))).toBeNull();
  });
});
