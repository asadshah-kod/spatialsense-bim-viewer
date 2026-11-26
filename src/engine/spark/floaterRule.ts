import { coreBounds, type Vec3 } from '../camera/framing';

export interface FloaterRule {
  center: Vec3;
  halfExtents: Vec3;
  /** Splats larger than this (|scale|) AND outside the box are floaters. */
  minSize: number;
  /** Fraction of the sample the rule hides. */
  hiddenFraction: number;
}

/** Value at quantile q (0..1), copy-sorted. */
export function quantile(values: Float32Array, q: number): number {
  if (!values.length) return 0;
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
}

/**
 * Pure floater rule: outside the (widened) dense-core box AND larger than the `sizeQuantile`
 * of all sampled splats. Position alone cuts tall thin structure (crane booms, towers); size
 * alone would cut big legitimate splats in the core (ground, walls). Both together target the
 * large translucent splats that form sky/haze shells.
 */
export function computeFloaterRule(
  centers: Float32Array,
  sizes: Float32Array,
  boxScale = 1.35,
  sizeQuantile = 0.9,
): FloaterRule | null {
  const core = coreBounds(centers);
  if (!core || sizes.length < 1000) return null;
  const margin = core.radius * 0.1;
  const halfExtents: Vec3 = [0, 1, 2].map((a) => ((core.max[a]! - core.min[a]!) / 2) * boxScale + margin) as Vec3;
  const minSize = quantile(sizes, sizeQuantile);
  let hidden = 0;
  for (let i = 0; i < sizes.length; i++) if (isFloater(centers, sizes, i, core.center, halfExtents, minSize)) hidden++;
  return { center: core.center, halfExtents, minSize, hiddenFraction: hidden / sizes.length };
}

export function isFloater(centers: Float32Array, sizes: Float32Array, i: number, c: Vec3, h: Vec3, minSize: number): boolean {
  const out =
    Math.abs(centers[i * 3]! - c[0]) > h[0] || Math.abs(centers[i * 3 + 1]! - c[1]) > h[1] || Math.abs(centers[i * 3 + 2]! - c[2]) > h[2];
  return out && sizes[i]! > minSize;
}
