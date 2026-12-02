/** Where a model comes from. Files never leave the browser; URLs are fetched directly. */
export type SceneSource =
  | { kind: 'file'; file: File }
  | {
      kind: 'url';
      url: string;
      name: string;
      sizeBytes?: number;
      /**
       * Set for gallery samples pre-converted to `.frag` at build time: the facts measured
       * then, since the original IFC header is not downloaded.
       */
      prebuilt?: { schema: string; conversionMs: number; sourceBytes: number };
    };

export type FormatId = 'ifc';

/**
 * Loading phases, in order. Every phase is driven by a real signal (byte progress, the IFC
 * importer's progress callback, the fragments model resolving, the first frame with triangles
 * on screen), never by a timer.
 */
export type LoadPhase =
  | 'idle'
  | 'reading' // bytes arriving (fetch progress) or local file being read
  | 'converting' // IFC → Fragments in a worker (IfcImporter progress)
  | 'loading-fragments' // fragments worker parsing the model and building tiles
  | 'framing' // bounds known; placing the camera
  | 'first-light' // waiting for the first frame with triangles on screen
  | 'ready'
  | 'error';

export interface SceneInfo {
  id: string;
  name: string;
  /** Size of the IFC file (for pre-converted samples: of the original IFC). */
  sizeBytes: number | null;
  format: FormatId;
  formatLabel: string;
  sourceKind: SceneSource['kind'];
  /** IFC schema from the file header, e.g. IFC2X3, IFC4, IFC4X3_ADD2. */
  schema: string | null;
  /** Items with geometry in the converted model. */
  elementCount: number | null;
  storeys: number | null;
  /** IFC classes that have geometry (IFCWALL, IFCSLAB…). */
  categories: number | null;
  /** IFC → Fragments conversion time, ms (measured here, or at build time for samples). */
  conversionMs: number | null;
  /** True when the model was converted at build time rather than in this browser. */
  prebuilt: boolean;
}

export interface LoadState {
  phase: LoadPhase;
  /** 0..1 byte progress while `reading`, null when unknown. */
  bytesProgress: number | null;
  /** 0..1 importer progress while `converting`, null before the first report. */
  conversionProgress: number | null;
  bytesLoaded: number;
  bytesTotal: number | null;
  startedAt: number;
  /** ms from start to the first frame with the model on screen. */
  firstLightMs: number | null;
  /** ms from start to `ready`. */
  readyMs: number | null;
  /** Plain words for the person, plus an allow-listed reason code for analytics. */
  error: { title: string; hint?: string; reason: string; sizeLimit?: boolean; detail?: string } | null;
}

export type QualityLevel = 'performance' | 'balanced' | 'quality' | 'ultra';

export type BackgroundId = 'midnight' | 'graphite' | 'void' | 'studio';

export type NavTool = 'orbit' | 'pan' | 'zoom';

export interface MeasurementState {
  /** Distance tool armed: clicks pick points. */
  enabled: boolean;
  /** First point picked, waiting for the second. */
  pending: boolean;
  /** Finished measurements, metres. */
  lengths: number[];
}

export interface FrameStatsSnapshot {
  /** Frames actually rendered in the last second (on-demand: 0 when idle). */
  fps: number;
  /** Average interval between consecutive rendered frames while rendering continuously, ms. */
  frameIntervalMs: number | null;
  /** p95 of rendered-frame intervals over the recent window, ms. */
  frameIntervalP95Ms: number | null;
  /** CPU time spent inside renderer.render(), avg ms. */
  cpuRenderMs: number;
  /** Triangles drawn in the last frame. */
  triangles: number;
  drawCalls: number;
  drawingBuffer: { width: number; height: number; pixelRatio: number };
  /** Adaptive resolution multiplier while moving (1 = full resolution). */
  resolutionScale: number;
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
