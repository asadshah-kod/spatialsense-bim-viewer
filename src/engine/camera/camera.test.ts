import { describe, expect, it } from 'vitest';

import { angleDelta, damp, dampFactor, decay } from './damping';
import { coreBounds, fitClipPlanes, framePose, poseToPosition, robustBounds } from './framing';

describe('frame-rate-independent damping', () => {
  const run = (hz: number, seconds: number) => {
    let v = 0;
    const dt = 1 / hz;
    for (let t = 0; t < seconds - 1e-9; t += dt) v = damp(v, 1, 0.95, dt);
    return v;
  };

  it('lands at the same value at 30, 60, 120 and 240 Hz', () => {
    // 0.2 s is a whole number of frames at each rate
    const results = [30, 60, 120, 240].map((hz) => run(hz, 0.2));
    for (const r of results) expect(Math.abs(r - results[0]!)).toBeLessThan(1e-9);
  });

  it('matches the closed form 1 - d^(t·1000)', () => {
    expect(dampFactor(0.95, 0.016)).toBeCloseTo(1 - Math.pow(0.95, 16), 12);
    expect(dampFactor(0.95, 0)).toBe(0);
  });

  it('decays inertia by half-life, independent of step size', () => {
    let a = 1;
    for (let i = 0; i < 10; i++) a = decay(a, 100, 0.011);
    let b = 1;
    for (let i = 0; i < 2; i++) b = decay(b, 100, 0.055);
    expect(a).toBeCloseTo(b, 10);
    expect(decay(1, 100, 0.1)).toBeCloseTo(0.5, 10);
  });

  it('wraps angles the short way', () => {
    expect(angleDelta(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2, 10);
    expect(angleDelta(-3, 3)).toBeCloseTo(6 - Math.PI * 2, 10);
  });
});

describe('robust bounds', () => {
  it('ignores far-away floaters', () => {
    const n = 10_000;
    const pts = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pts[i * 3] = Math.random() * 2 - 1;
      pts[i * 3 + 1] = Math.random() * 2 - 1;
      pts[i * 3 + 2] = Math.random() * 2 - 1;
    }
    // 1% floaters 1 km away
    for (let i = 0; i < n / 100; i++) pts[i * 3] = 1000;
    const b = robustBounds(pts)!;
    expect(b.radius).toBeLessThan(2);
    expect(Math.abs(b.center[0])).toBeLessThan(0.2);
  });

  it('core bounds hug the dense centre of a long-tailed capture', () => {
    const pts: number[] = [];
    for (let i = 0; i < 8000; i++) pts.push(Math.random() * 40 - 20, Math.random() * 40 - 20, Math.random() * 40 - 20);
    // a sparse 20% tail out to 300 m
    for (let i = 0; i < 2000; i++) pts.push((Math.random() - 0.5) * 600, (Math.random() - 0.5) * 600, (Math.random() - 0.5) * 600);
    const arr = new Float32Array(pts);
    const outer = robustBounds(arr)!;
    const core = coreBounds(arr)!;
    expect(core.radius).toBeLessThan(outer.radius * 0.5);
    expect(core.radius).toBeGreaterThan(25);
  });

  it('returns null for empty input', () => {
    expect(robustBounds(new Float32Array())).toBeNull();
  });
});

describe('framing and clip planes', () => {
  const bounds = { center: [10, 0, -5] as [number, number, number], radius: 4 };

  it('frames the (trimmed) bounding sphere to fill the view, 8% tight', () => {
    const pose = framePose(bounds, 50, 16 / 9);
    const pos = poseToPosition(pose);
    const dist = Math.hypot(pos[0] - 10, pos[1], pos[2] + 5);
    expect(dist).toBeCloseTo(pose.distance, 6);
    // robust bounds already drop the outer 2% per axis, so framing is deliberately a bit tight
    expect(bounds.radius / dist).toBeCloseTo(Math.sin((25 * Math.PI) / 180) / 0.92, 6);
  });

  it('accounts for narrow (portrait) viewports', () => {
    const wide = framePose(bounds, 50, 2);
    const tall = framePose(bounds, 50, 0.5);
    expect(tall.distance).toBeGreaterThan(wide.distance);
  });

  it('puts far just past the scene and near in front of the content', () => {
    const cam: [number, number, number] = [10, 0, 45];
    const fwd: [number, number, number] = [0, 0, -1];
    const { near, far } = fitClipPlanes(cam, fwd, bounds, 50);
    expect(far).toBeGreaterThan(50 + bounds.radius);
    expect(far).toBeLessThan(200);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThanOrEqual(1);
  });

  it('keeps the orbit centre in front of the near plane when inside the scene', () => {
    const { near, far } = fitClipPlanes([10, 0, -5], [0, 0, -1], { center: [10, 0, -5], radius: 500 }, 0.2);
    expect(near).toBeLessThan(0.2);
    expect(far).toBeGreaterThan(500);
  });

  it('scales to kilometre-scale sites without collapsing precision', () => {
    const { near, far } = fitClipPlanes([0, 300, 3000], [0, -0.1, -1], { center: [0, 0, 0], radius: 1500 }, 3000);
    expect(far / near).toBeLessThan(50_000);
    expect(far).toBeGreaterThan(4000);
  });
});
