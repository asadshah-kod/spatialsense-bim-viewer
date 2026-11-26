/**
 * Frame-rate-independent exponential smoothing.
 *
 * `damping` is the fraction of the remaining distance that is *kept* per millisecond, the same
 * convention SuperSplat uses (`1 - damping^(dt*1000)`). Because the blend factor is derived
 * from elapsed time, 2 frames at 30 Hz land exactly where 4 frames at 60 Hz land.
 */
export function dampFactor(damping: number, dtSeconds: number): number {
  if (dtSeconds <= 0) return 0;
  return 1 - Math.pow(damping, dtSeconds * 1000);
}

export function damp(current: number, goal: number, damping: number, dtSeconds: number): number {
  return current + (goal - current) * dampFactor(damping, dtSeconds);
}

/** Exponential decay of a velocity: `halfLifeMs` is the time for the velocity to halve. */
export function decay(velocity: number, halfLifeMs: number, dtSeconds: number): number {
  return velocity * Math.pow(0.5, (dtSeconds * 1000) / halfLifeMs);
}

/** Shortest signed angular difference b - a, in radians, wrapped to (-π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
