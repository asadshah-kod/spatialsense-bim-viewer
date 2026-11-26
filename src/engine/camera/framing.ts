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

/**
 * A 3/4 view of a box (BIM models are boxes, not blobs): the longer horizontal side runs
 * across the screen, flat models (sites, roads, rail) are seen from higher up, and the
 * distance fits the box's eight corners into the view frustum rather than its bounding sphere,
 * which leaves long or flat models tiny.
 */
export function framePoseForBox(
  bounds: Pick<RobustBounds, 'min' | 'max' | 'center'>,
  fovDeg: number,
  aspect: number,
  /** Keep this viewing direction (e.g. "fit" without turning the model) instead of choosing one. */
  angles?: { yaw: number; pitch: number },
  margin = 1.08,
): OrbitPose {
  const ex = bounds.max[0] - bounds.min[0];
  const ey = bounds.max[1] - bounds.min[1];
  const ez = bounds.max[2] - bounds.min[2];
  const horizontal = Math.max(ex, ez, 1e-6);
  const yaw = angles?.yaw ?? (ex >= ez ? Math.PI * 0.18 : Math.PI * 0.32);
  const pitch = angles?.pitch ?? (ey < horizontal * 0.12 ? 0.78 : ey > horizontal * 1.5 ? 0.3 : 0.42);
  // camera basis for this yaw/pitch (Y up): `back` points from the target to the camera
  const cp = Math.cos(pitch);
  const back: Vec3 = [cp * Math.sin(yaw), Math.sin(pitch), cp * Math.cos(yaw)];
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up: Vec3 = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ];
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  let distance = 1e-3;
  for (let i = 0; i < 8; i++) {
    const c: Vec3 = [
      (i & 1 ? bounds.max[0] : bounds.min[0]) - bounds.center[0],
      (i & 2 ? bounds.max[1] : bounds.min[1]) - bounds.center[1],
      (i & 4 ? bounds.max[2] : bounds.min[2]) - bounds.center[2],
    ];
    const x = c[0] * right[0] + c[1] * right[1] + c[2] * right[2];
    const y = c[0] * up[0] + c[1] * up[1] + c[2] * up[2];
    const z = c[0] * back[0] + c[1] * back[1] + c[2] * back[2];
    distance = Math.max(distance, z + Math.abs(x) / tanH, z + Math.abs(y) / tanV);
  }
  return { target: [...bounds.center], yaw, pitch, distance: distance * margin };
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

/** An element's bounds, and whether it is a placeholder/marker class (proxy, space, annotation…). */
export interface ItemBox {
  min: Vec3;
  max: Vec3;
  marker: boolean;
}

/**
 * The box to frame a BIM model on. IFC files often carry small markers far from the building
 * (survey points, north arrows, placeholder proxies); framing their union leaves the building a
 * speck, and a site plane around a building does the same. Frame the regular elements, plus
 * any marker that lies within them, padded by a quarter of their size.
 * Clip planes keep using the full model box, so nothing is ever cut off.
 */
export function framingBox(items: ItemBox[]): Pick<RobustBounds, 'min' | 'max' | 'center' | 'radius'> | null {
  const core = items.filter((i) => !i.marker);
  const base = unionOf(core.length ? core : items);
  if (!base) return null;
  const pad = 0.25 * Math.hypot(base.max[0] - base.min[0], base.max[1] - base.min[1], base.max[2] - base.min[2]);
  // a marker joins the frame only when it lies within the padded core (a site plane around it doesn't)
  const near = (i: ItemBox) => [0, 1, 2].every((a) => i.min[a]! >= base.min[a]! - pad && i.max[a]! <= base.max[a]! + pad);
  const box = unionOf([...core, ...items.filter((i) => i.marker && near(i))]) ?? base;
  const center: Vec3 = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  const radius = Math.max(1e-3, 0.5 * Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]));
  return { ...box, center, radius };
}

function unionOf(items: Pick<ItemBox, 'min' | 'max'>[]): { min: Vec3; max: Vec3 } | null {
  const valid = items.filter((i) => [0, 1, 2].every((a) => Number.isFinite(i.min[a]) && Number.isFinite(i.max[a]) && i.max[a]! >= i.min[a]!));
  if (!valid.length) return null;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const i of valid) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, i.min[a]!);
      max[a] = Math.max(max[a]!, i.max[a]!);
    }
  }
  return { min, max };
}

/**
 * Markers that stand apart from the model: marker-class items whose box does not touch the
 * box of the regular elements (a survey cube beside a house, a north arrow out on the site).
 * The home hero hides them; the viewer shows everything. Returns indexes into `items`.
 */
export function strayMarkers(items: ItemBox[]): number[] {
  const core = unionOf(items.filter((i) => !i.marker));
  if (!core) return [];
  // a little slack: a base slab that sits exactly on the floor level must count as touching
  const eps = 0.02 * Math.hypot(core.max[0] - core.min[0], core.max[1] - core.min[1], core.max[2] - core.min[2]);
  const touches = (i: ItemBox) => [0, 1, 2].every((a) => i.max[a]! >= core.min[a]! - eps && i.min[a]! <= core.max[a]! + eps);
  return items.flatMap((i, k) => (i.marker && !touches(i) ? [k] : []));
}

/**
 * A turntable view of a box: the distance at which its eight corners stay on screen at every
 * angle the model turns through (sampled every 7.5°), at a fixed elevation, so a turning
 * model fills its band at its widest and never spills out of it.
 */
export function framePoseTurntable(
  bounds: Pick<RobustBounds, 'min' | 'max' | 'center'>,
  fovDeg: number,
  aspect: number,
  yaw = Math.PI * 0.18,
  pitch = 0.42,
  margin = 1.04,
): OrbitPose {
  let distance = 0;
  for (let k = 0; k < 48; k++) {
    distance = Math.max(distance, framePoseForBox(bounds, fovDeg, aspect, { yaw: (k / 48) * Math.PI * 2, pitch }, margin).distance);
  }
  return { target: [...bounds.center], yaw, pitch, distance };
}
