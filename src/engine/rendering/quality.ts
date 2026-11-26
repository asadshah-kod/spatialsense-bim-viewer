import type { GpuInfo, QualityLevel } from '../../types/scene';

/**
 * Quality presets. Every field maps to a real Spark 2.0 / Three.js control that can change at
 * runtime without reloading the scene:
 *  - pixelRatioCap   → renderer.setPixelRatio (rendering resolution)
 *  - splatBudget     → SparkRenderer.lodSplatCount (max splats drawn by the LoD system)
 *  - lodRenderScale  → SparkRenderer.lodRenderScale (smallest LoD splat size, in pixels)
 *  - maxStdDev       → SparkRenderer.maxStdDev (Gaussian kernel extent)
 *  - maxSh           → SplatSource.setMaxSh (spherical-harmonics bands evaluated)
 *
 * Budgets are absolute and deliberately below Spark's 2.5 M desktop default. Measured on an
 * Apple M3 at 2880×1800 with an 8 M-splat drone scan: Spark's per-sort GPU→CPU depth readback
 * grows with the active splat count, giving ~50 fps at 0.8 M, ~47 at 1.2 M, ~37 at 1.6 M,
 * then collapsing to 10–17 fps at 2.2–3 M. Adaptive budget (below) trims further while moving.
 */
export interface QualityPreset {
  level: QualityLevel;
  label: string;
  hint: string;
  pixelRatioCap: number;
  splatBudget: number;
  lodRenderScale: number;
  maxStdDev: number;
  maxSh: number;
}

export const QUALITY_LEVELS: QualityLevel[] = ['performance', 'balanced', 'quality', 'ultra'];

const BASE: Record<QualityLevel, Omit<QualityPreset, 'level'>> = {
  performance: {
    label: 'Performance',
    hint: 'Lower resolution and detail. Best for older laptops.',
    pixelRatioCap: 1,
    splatBudget: 500_000,
    lodRenderScale: 2,
    maxStdDev: Math.sqrt(5),
    maxSh: 0,
  },
  balanced: {
    label: 'Balanced',
    hint: 'Sharp and smooth on most devices.',
    pixelRatioCap: 1.5,
    splatBudget: 1_000_000,
    lodRenderScale: 1.25,
    maxStdDev: Math.sqrt(8),
    maxSh: 1,
  },
  quality: {
    label: 'Quality',
    hint: 'Full Retina resolution and rich view-dependent colour.',
    pixelRatioCap: 2,
    splatBudget: 1_600_000,
    lodRenderScale: 1,
    maxStdDev: Math.sqrt(8),
    maxSh: 3,
  },
  ultra: {
    label: 'Ultra',
    hint: 'Maximum detail. Large scenes will not stay at 60 fps.',
    pixelRatioCap: 3,
    splatBudget: 3_000_000,
    lodRenderScale: 1,
    maxStdDev: Math.sqrt(9),
    maxSh: 3,
  },
};

const TIER_BUDGET: Record<GpuInfo['tier'], number> = { high: 1, standard: 0.7, mobile: 0.45 };

/** Device-aware preset: smaller splat budgets on weaker GPUs; 1080 px short side on mobile. */
export function presetFor(level: QualityLevel, tier: GpuInfo['tier'], screenShortSidePx: number, dpr: number): QualityPreset {
  const b = BASE[level];
  const shortCap = tier === 'mobile' ? 1080 : 2160;
  const screenCap = screenShortSidePx > 0 ? shortCap / screenShortSidePx : dpr;
  return {
    level,
    ...b,
    pixelRatioCap: Math.max(0.5, Math.min(b.pixelRatioCap, dpr, Math.max(1, screenCap))),
    splatBudget: Math.round(b.splatBudget * TIER_BUDGET[tier]),
  };
}

export function defaultQualityFor(tier: GpuInfo['tier']): QualityLevel {
  return tier === 'high' ? 'quality' : 'balanced';
}

/** Classify the GPU from the WebGL renderer string. Coarse on purpose: it only picks defaults. */
export function classifyGpu(rendererString: string, isMobileDevice: boolean): GpuInfo['tier'] {
  if (isMobileDevice) return 'mobile';
  const r = rendererString.toLowerCase();
  if (/apple m\d|nvidia|geforce|rtx|quadro|radeon rx|radeon pro|arc a\d/.test(r)) return 'high';
  if (/swiftshader|llvmpipe|software/.test(r)) return 'mobile';
  return 'standard';
}

/**
 * Adaptive quality while the camera moves. Two levers, in order:
 *  1. splat budget (`budget`, down to 35%): the dominant cost on WebGL/Spark is the per-sort
 *     depth readback, which scales with splats drawn;
 *  2. resolution (`scale`, down to 70%): fill rate.
 * Recovery reverses the order. The engine resets both the moment the camera stops, so a
 * still image is always full detail and full resolution.
 */
export class AdaptiveResolution {
  scale = 1;
  budget = 1;
  private samples: number[] = [];
  private lastChange = 0;
  constructor(
    private readonly minScale = 0.7,
    private readonly minBudget = 0.6,
    private readonly targetMs = 17.5,
    private readonly windowSize = 8,
  ) {}

  /** Feed one rendered-frame interval (ms) during continuous rendering. Returns true if anything changed. */
  push(intervalMs: number, now: number): boolean {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs > 400) return false;
    this.samples.push(intervalMs);
    if (this.samples.length > this.windowSize) this.samples.shift();
    if (this.samples.length < this.windowSize || now - this.lastChange < 300) return false;
    const avg = this.samples.reduce((s, x) => s + x, 0) / this.samples.length;
    const before = [this.scale, this.budget];
    // Resolution first: a slightly softer image is far less noticeable than splats popping
    // in and out when the budget changes. The budget is the last resort and has a high floor.
    if (avg > this.targetMs * 1.12) {
      if (this.scale > this.minScale) this.scale = Math.max(this.minScale, this.scale * (avg > this.targetMs * 2.5 ? 0.8 : 0.9));
      else if (this.budget > this.minBudget) this.budget = Math.max(this.minBudget, this.budget * 0.8);
    } else if (avg < this.targetMs * 0.8) {
      if (this.budget < 1) this.budget = Math.min(1, this.budget / 0.85);
      else if (this.scale < 1) this.scale = Math.min(1, this.scale / 0.9);
    }
    if (Math.abs(before[0]! - this.scale) < 1e-3 && Math.abs(before[1]! - this.budget) < 1e-3) return false;
    this.lastChange = now;
    this.samples.length = 0;
    return true;
  }

  reset(): void {
    this.scale = 1;
    this.budget = 1;
    this.samples.length = 0;
  }
}
