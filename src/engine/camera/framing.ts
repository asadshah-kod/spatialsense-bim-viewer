/**
 * Pure maths for scene bounds, camera framing and clip planes (no Three.js objects, so it is
 * unit-testable). Vectors are plain [x, y, z] tuples.
 */
export type Vec3 = [number, number, number];

export interface RobustBounds {
  center: Vec3;
  min: Vec3;
  max: Vec3;
  /** Half the diagonal of the robust box. */
  radius: number;
  sampleCount: number;
}

/**
 * Bounds that ignore stray floaters: each axis is trimmed to the [lo, hi] quantiles of the
 * sampled splat centres. Raw min/max bounds of a 3DGS scene are routinely 10–100× too large
 * because of a few far-away splats, which ruins framing and clip planes.
 */
export function robustBounds(points: Float32Array, lo = 0.02, hi = 0.98): RobustBounds | null {
  const n = Math.floor(points.length / 3);
  if (n === 0) return null;
  const min: Vec3 = [0, 0, 0];
  const max: Vec3 = [0, 0, 0];
  const axis = new Float32Array(n);
  for (let a = 0; a < 3; a++) {
    let count = 0;
    for (let i = 0; i < n; i++) {
      const v = points[i * 3 + a]!;
      if (Number.isFinite(v)) axis[count++] = v;
    }
    if (count === 0) return null;
    const sorted = axis.subarray(0, count).sort();
    min[a] = sorted[Math.floor(lo * (count - 1))]!;
    max[a] = sorted[Math.ceil(hi * (count - 1))]!;
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  const radius = Math.max(1e-3, 0.5 * Math.hypot(dx, dy, dz));
  return { center, min, max, radius, sampleCount: n };
}

/**
 * The dense core of a capture, for framing: the interquartile box widened by `k`×IQR per
 * axis (a box-plot fence), clamped to the outer robust box. Captures often have a 40 m core
 * and a 350 m floater tail; framing the tail puts the camera far outside, behind a shell of
 * blurry floaters. Clip planes keep using the outer bounds, so nothing is cut off.
 */
export function coreBounds(points: Float32Array, k = 1.0): RobustBounds | null {
  const outer = robustBounds(points, 0.02, 0.98);
  const quart = robustBounds(points, 0.25, 0.75);
  if (!outer || !quart) return null;
  const min: Vec3 = [0, 0, 0];
  const max: Vec3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    const iqr = quart.max[a]! - quart.min[a]!;
    min[a] = Math.max(outer.min[a]!, quart.min[a]! - k * iqr);
    max[a] = Math.min(outer.max[a]!, quart.max[a]! + k * iqr);
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(1e-3, 0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]));
  return { center, min, max, radius, sampleCount: outer.sampleCount };
}

export interface OrbitPose {
  target: Vec3;
  /** Rotation about world Y, radians. 0 looks down -Z. */
  yaw: number;
  /** Elevation, radians. Positive looks down at the target from above. */
  pitch: number;
  distance: number;
}

/** A pleasing 3/4 view that fits a sphere of `radius` in a vertical FOV of `fovDeg`. */
export function framePose(bounds: Pick<RobustBounds, 'center' | 'radius'>, fovDeg: number, aspect: number): OrbitPose {
  const vHalf = (fovDeg * Math.PI) / 360;
  // fit against whichever of the horizontal/vertical half-FOV is narrower
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const half = Math.min(vHalf, hHalf);
  const distance = (bounds.radius / Math.sin(half)) * 0.92;
  return { target: [...bounds.center], yaw: Math.PI * 0.18, pitch: 0.42, distance };
}

/** Camera position for an orbit pose (Y up). */
export function poseToPosition(p: OrbitPose): Vec3 {
  const cp = Math.cos(p.pitch);
  return [
    p.target[0] + p.distance * cp * Math.sin(p.yaw),
    p.target[1] + p.distance * Math.sin(p.pitch),
    p.target[2] + p.distance * cp * Math.cos(p.yaw),
  ];
}

/**
 * Clip planes fitted to the scene every frame (the SuperSplat approach): far just beyond the
 * scene, near as far forward as the scene allows. Inside the scene the near plane falls back
 * to a small fraction of the orbit distance so the focus point is never clipped.
 */
export function fitClipPlanes(
  cameraPos: Vec3,
  forward: Vec3,
  bounds: Pick<RobustBounds, 'center' | 'radius'>,
  orbitDistance: number,
): { near: number; far: number } {
  // generous margin: robust bounds are trimmed, real content extends a little further
  const r = bounds.radius * 1.6;
  const toCenter: Vec3 = [bounds.center[0] - cameraPos[0], bounds.center[1] - cameraPos[1], bounds.center[2] - cameraPos[2]];
  const along = toCenter[0] * forward[0] + toCenter[1] * forward[1] + toCenter[2] * forward[2];
  const far = Math.max(along + r, orbitDistance * 2, 1e-2);
  const nearFloor = Math.max(far / 20000, 1e-4);
  const nearCap = Math.max(orbitDistance * 0.25, nearFloor);
  const near = Math.min(Math.max(along - r, nearFloor), nearCap, 1.0);
  return { near, far };
}
