import { describe, expect, it } from 'vitest';

import { angleDelta, damp, dampFactor, decay } from './damping';
import { coreBounds, fitClipPlanes, framePose, framePoseForBox, framePoseTurntable, framingBox, type OrbitPose, poseToPosition, robustBounds, strayMarkers, type Vec3 } from './framing';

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

  /** Angular position of a world point in a pose's view, as fractions of the half-FOV (|v| ≤ 1 = on screen). */
  function onScreen(pose: OrbitPose, p: Vec3, fovDeg: number, aspect: number): { x: number; y: number } {
    const cam = poseToPosition(pose);
    const back: Vec3 = [cam[0] - pose.target[0], cam[1] - pose.target[1], cam[2] - pose.target[2]].map((v) => v / pose.distance) as Vec3;
    const right: Vec3 = [Math.cos(pose.yaw), 0, -Math.sin(pose.yaw)];
    const up: Vec3 = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
    const d: Vec3 = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const depth = -dot(d, back);
    const tanV = Math.tan((fovDeg * Math.PI) / 360);
    return { x: dot(d, right) / depth / (tanV * aspect), y: dot(d, up) / depth / tanV };
  }
  const corners = (min: Vec3, max: Vec3): Vec3[] =>
    Array.from({ length: 8 }, (_, i) => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]] as Vec3);
  const box = (min: Vec3, max: Vec3) => ({ min, max, center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] as Vec3 });

  it('fits every corner of a BIM model box on screen, snugly', () => {
    for (const [min, max] of [
      [[-5, 0, -5], [5, 12, 5]], // tower
      [[-27, -0.5, -48], [45, 0.1, 0.6]], // road
      [[0, 0, 0], [3, 3, 40]], // long along Z
    ] as [Vec3, Vec3][]) {
      for (const aspect of [16 / 10, 0.6]) {
        const pose = framePoseForBox(box(min, max), 50, aspect);
        const pts = corners(min, max).map((c) => onScreen(pose, c, 50, aspect));
        const extent = Math.max(...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
        expect(extent).toBeLessThanOrEqual(1);
        expect(extent).toBeGreaterThan(0.85); // within the 8% margin: fills the view
      }
    }
  });

  it('turns the long side across the screen and looks down on flat models', () => {
    const road = framePoseForBox(box([-40, 0, -5], [40, 0.4, 5]), 50, 1.6);
    const tower = framePoseForBox(box([-5, 0, -5], [5, 40, 5]), 50, 1.6);
    const house = framePoseForBox(box([-5, 0, -4], [5, 6, 4]), 50, 1.6);
    expect(road.pitch).toBeGreaterThan(house.pitch);
    expect(tower.pitch).toBeLessThan(house.pitch);
    const alongZ = framePoseForBox(box([-5, 0, -40], [5, 0.4, 40]), 50, 1.6);
    expect(Math.abs(Math.cos(road.yaw))).toBeGreaterThan(Math.abs(Math.sin(road.yaw))); // X runs across
    expect(Math.abs(Math.sin(alongZ.yaw))).toBeGreaterThan(Math.abs(Math.cos(alongZ.yaw))); // Z runs across
    // the sphere fit would stand much further back from a long, flat model
    const sphere = framePose({ center: [0, 0.2, 0], radius: Math.hypot(80, 0.4, 10) / 2 }, 50, 1.6);
    expect(road.distance).toBeLessThan(sphere.distance * 0.8);
  });

  it('frames the building, not a marker placed far away from it', () => {
    // buildingSMART Simple-Scene architecture: a flat proxy 35 m from the house
    const house = [
      { min: [-3.5, 0.3, -5] as Vec3, max: [1.7, 0.6, 0.8] as Vec3, marker: false },
      { min: [-4.2, 3.4, -5.5] as Vec3, max: [2.4, 6.3, 1.1] as Vec3, marker: false },
      { min: [-3.3, 0, -4.9] as Vec3, max: [1.6, 0.3, 0.5] as Vec3, marker: true }, // under the house: kept
    ];
    const far = { min: [-36.8, -0.7, 16.7] as Vec3, max: [-34.3, -0.7, 19.2] as Vec3, marker: true };
    const b = framingBox([...house, far])!;
    expect(b.min).toEqual([-4.2, 0, -5.5]);
    expect(b.max).toEqual([2.4, 6.3, 1.1]);
    // nor the site plane around it
    const site = { min: [-80, -1, -60] as Vec3, max: [80, 0, 60] as Vec3, marker: true };
    expect(framingBox([...house, site])!.max).toEqual([2.4, 6.3, 1.1]);
    // a model made only of markers is framed whole
    expect(framingBox([far])!.min).toEqual(far.min);
    expect(framingBox([])).toBeNull();
  });

  it('finds the markers that stand apart from the model, not the ones under it', () => {
    const items = [
      { min: [-3.5, 0.3, -5] as Vec3, max: [1.7, 0.6, 0.8] as Vec3, marker: false }, // slab
      { min: [-4.2, 3.4, -5.5] as Vec3, max: [2.4, 6.3, 1.1] as Vec3, marker: false }, // roof
      { min: [-3.3, 0, -4.9] as Vec3, max: [1.6, 0.2999, 0.5] as Vec3, marker: true }, // base plate just under the floor
      { min: [-6.7, 0.6, 2.8] as Vec3, max: [-5.7, 1.6, 3.8] as Vec3, marker: true }, // cube beside it
      { min: [-36.8, -0.7, 16.7] as Vec3, max: [-34.3, -0.7, 19.2] as Vec3, marker: true }, // far proxy
    ];
    expect(strayMarkers(items)).toEqual([3, 4]);
    expect(strayMarkers(items.filter((i) => i.marker))).toEqual([]); // nothing to stand apart from
  });

  it('keeps a turning model on screen at every angle, filling the view at its widest', () => {
    const min: Vec3 = [-4.2, 0, -5.5];
    const max: Vec3 = [2.4, 6.3, 1.1];
    const house = box(min, max);
    const pose = framePoseTurntable(house, 50, 1.6);
    let fill = 0;
    for (let k = 0; k < 36; k++) {
      const turned = { ...pose, yaw: (k / 36) * Math.PI * 2 };
      const pts = corners(min, max).map((c) => onScreen(turned, c, 50, 1.6));
      const extent = Math.max(...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
      expect(extent).toBeLessThanOrEqual(1.0005);
      fill = Math.max(fill, extent);
    }
    expect(fill).toBeGreaterThan(0.9);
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
