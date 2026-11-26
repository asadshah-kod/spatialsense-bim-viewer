import type { GpuInfo, QualityLevel } from '../../types/scene';

/**
 * Quality presets. Every field maps to a real Three.js / That Open Fragments control that
 * changes at runtime without reloading the model:
 *  - pixelRatioCap          → renderer.setPixelRatio (rendering resolution)
 *  - edges                  → feature-edge overlay (FragmentsEdges) on or off
 *  - detailLevel            → model.graphicsQuality while still: how small an item may get on
 *                             screen before the fragments worker culls it (0–100)
 *  - fullGeometry           → model.setLodMode(ALL_GEOMETRY): distant items keep full geometry
 *                             instead of the worker's simplified boxes
 *  - reduceDetailWhileMoving → graphicsQuality −1 while the camera moves (small items drop out)
 *  - adaptiveResolution     → lower pixel ratio while moving when frames run long
 */
export interface QualityPreset {
  level: QualityLevel;
  label: string;
  hint: string;
  pixelRatioCap: number;
  edges: boolean;
  detailLevel: number;
  fullGeometry: boolean;
  reduceDetailWhileMoving: boolean;
  adaptiveResolution: boolean;
}

export const QUALITY_LEVELS: QualityLevel[] = ['performance', 'balanced', 'quality', 'ultra'];

const BASE: Record<QualityLevel, Omit<QualityPreset, 'level'>> = {
  performance: {
    label: 'Performance',
    hint: 'Lower resolution, no edges, small items culled. Best for older laptops.',
    pixelRatioCap: 1,
    edges: false,
    detailLevel: 0,
    fullGeometry: false,
    reduceDetailWhileMoving: true,
    adaptiveResolution: true,
  },
  balanced: {
    label: 'Balanced',
    hint: 'Sharp, with edges, smooth on most devices.',
    pixelRatioCap: 1.5,
    edges: true,
    detailLevel: 25,
    fullGeometry: false,
    reduceDetailWhileMoving: true,
    adaptiveResolution: true,
  },
  quality: {
    label: 'Quality',
    hint: 'Full Retina resolution and full geometry at every distance.',
    pixelRatioCap: 2,
    edges: true,
    detailLevel: 60,
    fullGeometry: true,
    reduceDetailWhileMoving: true,
    adaptiveResolution: true,
  },
  ultra: {
    label: 'Ultra',
    hint: 'Maximum detail, even while moving. Large models will not stay at 60 fps.',
    pixelRatioCap: 3,
    edges: true,
    detailLevel: 100,
    fullGeometry: true,
    reduceDetailWhileMoving: false,
    adaptiveResolution: false,
  },
};

/** Device-aware preset: 1080 px short side on mobile, 2160 px elsewhere. */
export function presetFor(level: QualityLevel, tier: GpuInfo['tier'], screenShortSidePx: number, dpr: number): QualityPreset {
  const b = BASE[level];
  const shortCap = tier === 'mobile' ? 1080 : 2160;
  const screenCap = screenShortSidePx > 0 ? shortCap / screenShortSidePx : dpr;
  return {
    level,
    ...b,
    pixelRatioCap: Math.max(0.5, Math.min(b.pixelRatioCap, dpr, Math.max(1, screenCap))),
  };
}

export function defaultQualityFor(tier: GpuInfo['tier']): QualityLevel {
  return tier === 'high' ? 'quality' : 'balanced';
}

// Fragments scales its cull/LOD thresholds by (2 − 1.5 × graphicsQuality); below 0 drops more.
const MOVING_GRAPHICS_QUALITY = -1;

/** Fragments `graphicsQuality` for a 0–100 detail level (0 → its default, 100 → keep everything). */
export function settledGraphicsQuality(detailLevel: number): number {
  const scale = 2 * (1 - Math.min(100, Math.max(0, detailLevel)) / 100);
  return (2 - scale) / 1.5;
}

export function graphicsQualityFor(preset: Pick<QualityPreset, 'detailLevel' | 'reduceDetailWhileMoving'>, moving: boolean): number {
  const settled = settledGraphicsQuality(preset.detailLevel);
  return moving && preset.reduceDetailWhileMoving ? Math.min(MOVING_GRAPHICS_QUALITY, settled) : settled;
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
 * Adaptive resolution while the camera moves: when frames run long, lower the pixel ratio
 * (down to 70%); recover when there is headroom. The engine resets it the moment the camera
 * stops, so a still image is always full resolution.
 */
export class AdaptiveResolution {
  scale = 1;
  private samples: number[] = [];
  private lastChange = 0;
  constructor(
    private readonly minScale = 0.7,
    private readonly targetMs = 17.5,
    private readonly windowSize = 8,
  ) {}

  /** Feed one rendered-frame interval (ms) during continuous rendering. Returns true if the scale changed. */
  push(intervalMs: number, now: number): boolean {
    if (!Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs > 400) return false;
    this.samples.push(intervalMs);
    if (this.samples.length > this.windowSize) this.samples.shift();
    if (this.samples.length < this.windowSize || now - this.lastChange < 300) return false;
    const avg = this.samples.reduce((s, x) => s + x, 0) / this.samples.length;
    const before = this.scale;
    if (avg > this.targetMs * 1.12 && this.scale > this.minScale) {
      this.scale = Math.max(this.minScale, this.scale * (avg > this.targetMs * 2.5 ? 0.8 : 0.9));
    } else if (avg < this.targetMs * 0.8 && this.scale < 1) {
      this.scale = Math.min(1, this.scale / 0.9);
    }
    if (Math.abs(before - this.scale) < 1e-3) return false;
    this.lastChange = now;
    this.samples.length = 0;
    return true;
  }

  reset(): void {
    this.scale = 1;
    this.samples.length = 0;
  }
}
