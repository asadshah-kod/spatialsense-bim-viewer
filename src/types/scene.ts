/** Where a scene comes from. Files never leave the browser; URLs are fetched directly by Spark. */
export type SceneSource =
  | { kind: 'file'; file: File }
  | {
      kind: 'url';
      url: string;
      name: string;
      sizeBytes?: number;
      /**
       * Load only the first N bytes (HTTP Range). Valid for importance-sorted .splat files,
       * whose leading records are the most significant splats: a fast, honest preview.
       */
      rangeBytes?: number;
    };

export type FormatId = 'rad' | 'splat' | 'ply' | 'spz' | 'ksplat' | 'sog';

/**
 * Loading phases, in order. Every phase is driven by a real signal from the browser or Spark
 * (byte progress, the `initialized` promise, the first frame with splats on screen),
 * never by a timer.
 */
export type LoadPhase =
  | 'idle'
  | 'reading' // bytes arriving (fetch progress) or local file being read
  | 'decoding' // bytes complete, Spark decoding / building LoD in its worker
  | 'framing' // decoded; computing bounds and placing the camera
  | 'first-light' // waiting for the first frame with splats on screen
  | 'refining' // visible and interactive; paged LoD still streaming detail
  | 'ready'
  | 'error';

export interface SceneInfo {
  id: string;
  name: string;
  sizeBytes: number | null;
  format: FormatId;
  formatLabel: string;
  sourceKind: SceneSource['kind'];
  /** Total splats in the file, when Spark exposes it (not for paged LoD before streaming). */
  totalSplats: number | null;
  /** Spherical-harmonics degree present in the data (0 = view-independent colour). */
  shDegree: number | null;
  /** How the scene is being rendered. */
  lodMode: 'paged' | 'built-in-browser' | 'none';
}

export interface LoadState {
  phase: LoadPhase;
  /** 0..1 byte progress while `reading`, null when unknown. */
  bytesProgress: number | null;
  bytesLoaded: number;
  bytesTotal: number | null;
  startedAt: number;
  /** ms from start to first splats on screen. */
  firstLightMs: number | null;
  /** ms from start to `ready`. */
  readyMs: number | null;
  error: { title: string; detail: string; hint?: string } | null;
}

export type QualityLevel = 'performance' | 'balanced' | 'quality' | 'ultra';

export type BackgroundId = 'midnight' | 'graphite' | 'void' | 'studio';

export type NavTool = 'orbit' | 'pan' | 'zoom';

export interface FrameStatsSnapshot {
  /** Frames actually rendered in the last second (on-demand: 0 when idle). */
  fps: number;
  /** Average interval between consecutive rendered frames while rendering continuously, ms. */
  frameIntervalMs: number | null;
  /** p95 of rendered-frame intervals over the recent window, ms. */
  frameIntervalP95Ms: number | null;
  /** CPU time spent inside renderer.render(), avg ms. */
  cpuRenderMs: number;
  /** Splats Spark is drawing right now. */
  activeSplats: number;
  drawingBuffer: { width: number; height: number; pixelRatio: number };
  resolutionScale: number;
  /** Adaptive splat-budget multiplier while moving (1 = full budget). */
  budgetScale: number;
  splatBudget: number;
  idle: boolean;
  textures: number;
  geometries: number;
  jsHeapMB: number | null;
  totalFramesRendered: number;
}

export interface GpuInfo {
  renderer: string;
  vendor: string;
  webgl2: boolean;
  maxTextureSize: number;
  tier: 'high' | 'standard' | 'mobile';
}
