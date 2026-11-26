import { isMobile, PagedSplats, SparkRenderer, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import * as THREE from 'three';

import type {
  BackgroundId,
  FrameStatsSnapshot,
  GpuInfo,
  LoadState,
  NavTool,
  QualityLevel,
  SceneInfo,
  SceneSource,
} from '../../types/scene';
import { OrbitRig } from '../camera/OrbitRig';
import { coreBounds, fitClipPlanes, framePose, type OrbitPose, type RobustBounds, robustBounds } from '../camera/framing';
import type { FormatSpec } from '../loaders/formats';
import { describeLoadError, readFileWithProgress, resolveFormat, sourceName, sourceSize } from '../loaders/sceneSource';
import { FrameStats } from '../rendering/FrameStats';
import { AdaptiveResolution, classifyGpu, defaultQualityFor, presetFor, type QualityPreset } from '../rendering/quality';
import { Emitter } from './emitter';
import { FloaterFilter } from './floaterFilter';
import { sampleMeshCenters, samplesFromDecoded, type SplatSamples, toWorld } from './sampleCenters';

/** Non-LoD files above this many splats get a LoD tree built in Spark's worker at load time. */
const BUILD_LOD_ABOVE = 400_000;
const FOV = 50;

export const BACKGROUNDS: Record<BackgroundId, { label: string; color: number; css: string }> = {
  midnight: { label: 'Night', color: 0x08080a, css: '#08080a' },
  graphite: { label: 'Graphite', color: 0x1c1c20, css: '#1c1c20' },
  void: { label: 'Void', color: 0x000000, css: '#000000' },
  studio: { label: 'Studio', color: 0xe9edf2, css: '#e9edf2' },
};

export interface EngineEvents extends Record<string, unknown> {
  load: { info: SceneInfo | null; load: LoadState };
  quality: { level: QualityLevel; preset: QualityPreset };
  focus: { hit: boolean };
  thumbnail: { sceneId: string; dataUrl: string };
  view: { tool: NavTool; background: BackgroundId; upright: boolean; hideFloaters: boolean };
}

const idleLoad = (): LoadState => ({
  phase: 'idle',
  bytesProgress: null,
  bytesLoaded: 0,
  bytesTotal: null,
  startedAt: 0,
  firstLightMs: null,
  readyMs: null,
  error: null,
});

/** Cross-fade from the progressive preview to the full scene: full fades in, then preview out. */
const HANDOVER_FADE_MS = 400;

/**
 * Owns the WebGL renderer, Spark renderer, camera rig and render loop. React talks to it via
 * methods and coarse events; per-frame state never goes through React.
 *
 * Render loop: on demand. A frame is drawn only when something changed: camera input or
 * damping, Spark asking (onDirty: sort/LoD finished), streaming in progress, or a setting
 * change. At rest the loop stops scheduling requestAnimationFrame entirely.
 */
export class SplatStudioEngine extends Emitter<EngineEvents> {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly spark: SparkRenderer;
  readonly rig: OrbitRig;
  readonly gpu: GpuInfo;

  info: SceneInfo | null = null;
  load: LoadState = idleLoad();
  quality: QualityLevel;
  preset: QualityPreset;
  background: BackgroundId = 'midnight';
  upright = true;
  /** Hide splats outside the scene's core box (floater shells, sky domes): big fill-rate win. */
  hideFloaters = true;
  private floater: FloaterFilter | null = null;
  private floaterReady = false;

  private mesh: SplatMesh | null = null;
  private blobUrl: string | null = null;
  private bounds: RobustBounds | null = null;
  /** Dense core of the scene, used for framing (bounds is the wider box used for clip planes). */
  private core: RobustBounds | null = null;
  private objectSamples: SplatSamples | null = null;
  private homePose: OrbitPose | null = null;
  private loadToken = 0;
  private rafId = 0;
  private lastTick = 0;
  private lastRenderAt = 0;
  private dirty = true;
  private keepAliveUntil = 0;
  private lastActiveSplats = -1;
  private lastSplatChangeAt = 0;
  private wasMoving = false;
  private hidden = false;
  private disposed = false;
  private wantThumbnail = false;
  private readonly stats = new FrameStats();
  private readonly adaptive = new AdaptiveResolution();
  private readonly resizeObserver: ResizeObserver;
  private readonly onVisibility = () => {
    this.hidden = document.visibilityState === 'hidden';
    if (!this.hidden) this.requestRender();
  };

  private showcase = false;
  private handover: { prev: SplatMesh; next: SplatMesh; prevActive: number; fadeFrom: number; deadline: number } | null = null;
  private sizeDirty = true;
  private readonly sizeTmp = new THREE.Vector2();
  /** Showcase only: vertical band [top, bottom] (fractions of the canvas height) the subject must fit in. */
  private band: [number, number] = [0.32, 0.88];
  /** Paused engines schedule no frames (e.g. the landing hero once scrolled off-screen). */
  private paused = false;

  constructor(
    private readonly host: HTMLElement,
    opts: { mode?: 'viewer' | 'showcase' } = {},
  ) {
    super();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'splat-canvas';
    host.appendChild(this.canvas);

    // antialias off: MSAA does not help Gaussian splats and costs a lot (Spark docs, audit §B.7)
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(BACKGROUNDS[this.background].color, 1);

    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    this.camera = new THREE.PerspectiveCamera(FOV, w / h, 0.01, 1000);
    this.gpu = readGpuInfo(this.renderer);
    this.quality = defaultQualityFor(this.gpu.tier);
    this.preset = this.computePreset(this.quality);

    this.spark = new SparkRenderer({
      renderer: this.renderer,
      onDirty: () => this.requestRender(),
      pagedExtSplats: true, // avoids position quantisation in large, georeferenced scenes
      maxStdDev: this.preset.maxStdDev,
      lodSplatCount: this.preset.splatBudget,
      lodSplatScale: 1,
      lodRenderScale: this.preset.lodRenderScale,
    });
    this.scene.add(this.spark);

    const showcase = opts.mode === 'showcase';
    this.showcase = showcase;
    this.rig = new OrbitRig(this.camera, this.canvas, showcase ? { wheel: false, keyboard: false } : {});
    if (showcase) this.rig.autoOrbit = 0.06;
    this.rig.onInput = () => this.requestRender();
    this.rig.onFocusRequest = (ndc) => this.focusAt(ndc);

    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.requestRender();
  }

  // ─────────────────────────────── public API ───────────────────────────────

  /**
   * Load a scene. With `upgradeTo`, `src` is a fast preview: once it is on screen the full
   * scene streams in the background and replaces it in place (camera untouched).
   */
  async loadScene(src: SceneSource, opts: { upgradeTo?: SceneSource; upright?: boolean } = {}): Promise<void> {
    const token = ++this.loadToken;
    this.pendingUpgrade = opts.upgradeTo ?? null;
    if (opts.upright !== undefined && opts.upright !== this.upright) {
      this.upright = opts.upright;
      this.emitView();
    }
    const stale = () => token !== this.loadToken || this.disposed;
    this.unloadCurrent();
    const name = sourceName(src);
    const sizeBytes = sourceSize(src);
    this.load = { ...idleLoad(), phase: 'reading', startedAt: performance.now(), bytesTotal: sizeBytes };
    this.info = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      sizeBytes,
      format: 'splat',
      formatLabel: '…',
      sourceKind: src.kind,
      totalSplats: null,
      shDegree: null,
      lodMode: 'none',
    };
    this.emitLoad();

    let spec: FormatSpec | null = null;
    try {
      const resolved = await resolveFormat(src);
      spec = resolved.spec;
      const countHint = resolved.countHint;
      // Spark 2.0.0's in-browser LoD builders were observed to stall on files with spherical
      // harmonics (an SH2 SPZ never finished). Skip the build for SH files; the watchdog below
      // covers files whose SH degree the header doesn't reveal.
      this.skipLodBuild = this.forceNoLod || (resolved.shHint != null && resolved.shHint > 0);
      if (stale()) return;
      this.info = {
        ...this.info,
        format: spec.id,
        formatLabel: spec.label,
        lodMode: spec.paged ? 'paged' : 'none',
        totalSplats: countHint,
      };
      this.emitLoad();

      const watchdog = this.startLodWatchdog(src, spec, countHint, stale);
      const mesh = await this.createMesh(src, spec, stale);
      if (stale()) {
        mesh?.dispose();
        return;
      }
      if (!mesh) return;
      this.mesh = mesh;
      this.floater = new FloaterFilter();
      this.floater.attach(mesh);
      mesh.quaternion.copy(this.uprightQuat());
      this.scene.add(mesh);
      this.requestRender();

      await mesh.initialized;
      window.clearTimeout(watchdog);
      if (stale()) return;
      this.setPhase('framing');
      this.applySh();

      // scene facts Spark exposes
      if (spec.paged) {
        const meta = await (mesh.paged as PagedSplats | undefined)?.getRadMeta().catch(() => null);
        this.info = { ...this.info, totalSplats: meta?.meta.count ?? null, shDegree: meta?.meta.maxSh ?? null };
        // Paged scenes have no bounds yet: frame from the first LoD chunk Spark streams in
        // (see tapFirstChunk) instead of blocking here on an extra fetch.
      } else {
        this.info = {
          ...this.info,
          // with in-browser LoD, mesh.numSplats is the live LoD selection, not the file total
          totalSplats: countHint ?? (mesh.packedSplats?.lodSplats || mesh.extSplats?.lodSplats ? null : mesh.numSplats || null),
          shDegree: safe(() => mesh.splats?.getNumSh()) ?? null,
          lodMode: mesh.packedSplats?.lodSplats || mesh.extSplats?.lodSplats ? 'built-in-browser' : 'none',
        };
        this.objectSamples = sampleMeshCenters(mesh);
        this.updateBounds();
        this.frameInitial();
      }

      this.setPhase('first-light');
      this.requestRender();
    } catch (err) {
      if (stale() || (err instanceof DOMException && err.name === 'AbortError')) return;
      console.warn('[splat-studio] load failed:', err instanceof Error ? err.message : err);
      this.load = { ...this.load, phase: 'error', error: describeLoadError(err, spec) };
      this.unloadCurrent(false);
      this.emitLoad();
    }
  }

  /** Remove the scene and release its GPU resources. */
  closeScene(): void {
    this.loadToken++;
    this.pendingUpgrade = null;
    this.unloadCurrent();
    this.info = null;
    this.load = idleLoad();
    this.emitLoad();
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.preset = this.computePreset(level);
    this.adaptive.reset();
    this.applyPixelRatio();
    this.spark.maxStdDev = this.preset.maxStdDev;
    this.spark.lodSplatScale = 1;
    this.spark.lodRenderScale = this.preset.lodRenderScale;
    this.applySh();
    this.spark.setDirty?.();
    this.keepAliveUntil = performance.now() + 1200; // let LoD re-select at the new budget
    this.requestRender();
    this.emit('quality', { level, preset: this.preset });
  }

  setBackground(id: BackgroundId): void {
    this.background = id;
    this.renderer.setClearColor(BACKGROUNDS[id].color, 1);
    this.requestRender();
    this.emitView();
  }

  setTool(tool: NavTool): void {
    this.rig.tool = tool;
    this.emitView();
  }

  /** Flip between the 3DGS/COLMAP convention (Y down, default) and Y-up data. */
  setUpright(upright: boolean): void {
    this.upright = upright;
    if (this.mesh) {
      this.mesh.quaternion.copy(this.uprightQuat());
      this.updateBounds();
      this.fitScene();
    }
    this.emitView();
  }

  setHideFloaters(hide: boolean): void {
    this.hideFloaters = hide;
    this.applyCrop();
    this.emitView();
  }

  /** Keep the current viewing direction, but centre and fit the scene. */
  fitScene(animateMs = 700): void {
    if (!this.core) return;
    const fit = framePose(this.core, FOV, this.camera.aspect);
    const cur = this.rig.getGoal();
    this.rig.setPose({ ...fit, yaw: cur.yaw, pitch: cur.pitch }, animateMs);
  }

  /** Back to the opening view. */
  resetView(animateMs = 800): void {
    if (this.homePose) this.rig.setPose(this.homePose, animateMs);
  }

  nudge(dYaw: number, dPitch: number, zoomFactor: number): void {
    this.rig.nudge(dYaw, dPitch, zoomFactor);
  }

  /** Focus the surface under the centre of the screen. */
  focusCenter(): void {
    this.focusAt(new THREE.Vector2(0, 0));
  }

  focusAt(ndc: THREE.Vector2): void {
    const mesh = this.mesh;
    if (!mesh) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits: { distance: number; point: THREE.Vector3; object: THREE.Object3D }[] = [];
    try {
      mesh.raycast(ray, hits);
    } catch {
      /* paged meshes may not support raycasting; fall through to the view plane */
    }
    hits.sort((a, b) => a.distance - b.distance);
    const hit = hits.find((h) => h.distance > this.camera.near);
    if (hit) {
      const p = hit.point;
      const dist = Math.max(this.rig.minDistance * 4, Math.min(this.rig.getGoal().distance, hit.distance * 0.6));
      this.rig.focusOn([p.x, p.y, p.z], dist);
      this.emit('focus', { hit: true });
      return;
    }
    const picked = this.pickSamples(ray.ray);
    if (picked) {
      const d = picked.distanceTo(this.camera.position);
      this.rig.focusOn([picked.x, picked.y, picked.z], Math.max(this.rig.minDistance * 4, Math.min(this.rig.getGoal().distance, d * 0.6)));
      this.emit('focus', { hit: true });
      return;
    }
    // fallback: the point on the plane through the current orbit centre
    const goal = this.rig.getGoal();
    const t = new THREE.Vector3(...goal.target);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), t);
    const p = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, p)) this.rig.focusOn([p.x, p.y, p.z]);
    this.emit('focus', { hit: false });
  }

  /**
   * Render one frame now and copy it to a 2D canvas (the WebGL drawing buffer is only valid
   * within the task that rendered it, so this must not be split across awaits).
   */
  captureFrame(): HTMLCanvasElement {
    this.flushSize();
    this.updateClipPlanes();
    this.renderer.render(this.scene, this.camera);
    const out = document.createElement('canvas');
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    out.getContext('2d')!.drawImage(this.canvas, 0, 0);
    return out;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) this.requestRender();
  }

  requestRender = (): void => {
    this.dirty = true;
    this.schedule();
  };

  getStats(): FrameStatsSnapshot {
    const now = performance.now();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    return {
      fps: this.stats.fps(now),
      frameIntervalMs: this.stats.intervalAvg(),
      frameIntervalP95Ms: this.stats.intervalP95(),
      cpuRenderMs: this.stats.cpuAvg(),
      activeSplats: this.spark.activeSplats ?? 0,
      drawingBuffer: { width: size.x, height: size.y, pixelRatio: this.renderer.getPixelRatio() },
      resolutionScale: this.adaptive.scale,
      budgetScale: this.adaptive.budget,
      splatBudget: this.spark.lodSplatCount ?? this.preset.splatBudget,
      idle: now - this.lastRenderAt > 300,
      textures: this.renderer.info.memory.textures,
      geometries: this.renderer.info.memory.geometries,
      jsHeapMB: mem ? mem.usedJSHeapSize / 1048576 : null,
      totalFramesRendered: this.stats.total,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadToken++;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.rig.dispose();
    this.canvas.remove(); // gone from the page immediately
    this.clearHandlers();
    // Spark may have an async depth readback (a GPU fence wait) in flight. Losing the context
    // under it makes three.js reject that promise with no reason, which Spark doesn't handle.
    // Let any running sort finish (bounded), then free everything.
    const spark = this.spark as unknown as { sorting?: boolean; autoUpdate: boolean; dispose?: () => void };
    spark.autoUpdate = false;
    const started = performance.now();
    const release = () => {
      if (spark.sorting && performance.now() - started < 1500) {
        setTimeout(release, 30);
        return;
      }
      this.unloadCurrent();
      this.scene.remove(this.spark);
      safe(() => spark.dispose?.());
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    };
    release();
  }

  // ─────────────────────────────── loading ───────────────────────────────

  private async createMesh(src: SceneSource, spec: FormatSpec, stale: () => boolean, background = false): Promise<SplatMesh | null> {
    const fileType = spec.sparkType as SplatFileType;
    const onProgress = (e: ProgressEvent) => {
      if (stale()) return;
      const total = e.lengthComputable && e.total > 0 ? e.total : this.load.bytesTotal;
      const progress = total ? Math.min(1, e.loaded / total) : null;
      this.load = { ...this.load, bytesLoaded: e.loaded, bytesTotal: total ?? null, bytesProgress: progress };
      if (!background && progress === 1 && this.load.phase === 'reading') this.load.phase = 'decoding';
      this.emitLoad();
    };

    if (spec.paged) {
      if (src.kind === 'url') {
        // streams: header first, then LoD pages by HTTP range request, coarse → fine
        const paged = new PagedSplats({ rootUrl: src.url, fileType: SplatFileType.RAD });
        this.tapFirstChunk(paged, stale);
        return new SplatMesh({ paged, enableLod: true });
      }
      // local single-file RAD: Spark needs the bytes (chunked RAD can't stream from disk)
      const bytes = await readFileWithProgress(src.file, (n) => onProgress(new ProgressEvent('progress', { loaded: n, total: src.file.size, lengthComputable: true })), stale);
      if (stale()) return null;
      this.setPhase('decoding');
      const paged = new PagedSplats({ fileBytes: bytes, fileType: SplatFileType.RAD });
      this.tapFirstChunk(paged, stale);
      return new SplatMesh({ paged, enableLod: true });
    }

    // Non-LoD formats: Spark fetches (blob or remote URL) with progress, decodes in its worker,
    // and, for large files, builds a LoD tree in the worker too (`lod` + `lodAbove`). Rendering
    // a LoD tree instead of every splat is what removes the main-thread stalls the audit measured.
    if (src.kind === 'url' && src.rangeBytes && spec.id === 'splat') {
      // importance-sorted .splat: the first N records are a faithful coarse preview
      const n = Math.floor(src.rangeBytes / 32) * 32;
      const bytes = await fetchRangeWithProgress(src.url, n, (loaded) => onProgress(new ProgressEvent('progress', { loaded, total: n, lengthComputable: true })), stale);
      if (stale()) return null;
      if (!background) this.setPhase('decoding');
      return new SplatMesh({ fileBytes: bytes, fileType, fileName: sourceName(src), ...lodBuildOptions(this.skipLodBuild) });
    }

    let url: string;
    if (src.kind === 'file') {
      this.blobUrl = URL.createObjectURL(src.file);
      url = this.blobUrl;
    } else {
      url = src.url;
    }
    return new SplatMesh({ url, fileType, fileName: sourceName(src), onProgress, ...lodBuildOptions(this.skipLodBuild) });
  }

  /**
   * Wrap the PagedSplats chunk decoder so the first chunk Spark streams (the root of the LoD
   * tree: coarse splats covering the whole scene) is also sampled for bounds. No extra fetch.
   */
  private tapFirstChunk(paged: PagedSplats, stale: () => boolean): void {
    const orig = paged.fetchDecodeChunk.bind(paged);
    let tapped = false;
    paged.fetchDecodeChunk = async (chunk: number) => {
      const result = await orig(chunk);
      if (!tapped && !stale()) {
        tapped = true;
        const samples = safe(() => samplesFromDecoded(result as never));
        if (samples && samples.sizes.length > 0) {
          this.objectSamples = samples;
          this.updateBounds();
          if (!this.homePose) this.frameInitial();
          this.requestRender();
        }
      }
      return result;
    };
  }

  /**
   * Fallback surface pick against the sampled splat centres (used when Spark's raycast has no
   * data, e.g. scenes whose splats live in a browser-built LoD tree). Finds the smallest
   * angular offset from the ray, then the nearest sample within 1.5× of it, so the pick lands on
   * the front-most content near the cursor. Gives up beyond ~2°.
   */
  private pickSamples(ray: THREE.Ray): THREE.Vector3 | null {
    const pts = this.objectSamples?.centers;
    const mesh = this.mesh;
    if (!pts || !mesh) return null;
    mesh.updateMatrixWorld();
    const n = Math.floor(pts.length / 3);
    const ts = new Float32Array(n);
    const angles = new Float32Array(n);
    const v = new THREE.Vector3();
    let minAngle = Infinity;
    for (let i = 0; i < n; i++) {
      v.set(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!).applyMatrix4(mesh.matrixWorld).sub(ray.origin);
      const t = v.dot(ray.direction);
      ts[i] = t;
      if (t <= this.camera.near) {
        angles[i] = Infinity;
        continue;
      }
      const a = Math.sqrt(Math.max(0, v.lengthSq() - t * t)) / t;
      angles[i] = a;
      if (a < minAngle) minAngle = a;
    }
    if (!(minAngle < 0.035)) return null;
    const limit = Math.max(0.004, minAngle * 1.5);
    let bestT = Infinity;
    for (let i = 0; i < n; i++) if (angles[i]! <= limit && ts[i]! < bestT) bestT = ts[i]!;
    return Number.isFinite(bestT) ? ray.at(bestT, new THREE.Vector3()) : null;
  }

  /** Floater filter on/off (configured from the samples once they exist). See floaterFilter.ts. */
  private applyCrop(): void {
    const f = this.floater;
    if (f && this.objectSamples && !this.floaterReady) this.floaterReady = f.configure(this.objectSamples);
    f?.setEnabled(this.mesh, this.hideFloaters && this.floaterReady);
    this.spark.setDirty?.();
    this.requestRender();
  }

  /** Estimated share of splats the floater filter hides (from the sample), when active. */
  get hiddenFloaterFraction(): number | null {
    return this.floater && this.floaterReady && this.hideFloaters ? this.floater.hiddenFraction : null;
  }

  private pendingUpgrade: SceneSource | null = null;
  /** True while the full scene streams in behind an on-screen preview. */
  upgrading = false;

  /** Stream the full scene behind the preview, then swap meshes in place. */
  private async loadUpgrade(src: SceneSource, token: number): Promise<void> {
    const stale = () => token !== this.loadToken || this.disposed;
    try {
      const { spec, countHint, shHint } = await resolveFormat(src);
      if (stale()) return;
      this.skipLodBuild = shHint != null && shHint > 0;
      this.load = { ...this.load, bytesLoaded: 0, bytesTotal: sourceSize(src), bytesProgress: 0 };
      this.emitLoad();
      const next = await this.createMesh(src, spec, stale, true);
      if (!next || stale()) {
        next?.dispose();
        return;
      }
      next.quaternion.copy(this.uprightQuat());
      const floater = new FloaterFilter();
      floater.attach(next);
      next.visible = false;
      this.scene.add(next);
      await next.initialized;
      if (stale()) {
        this.scene.remove(next);
        next.dispose();
        return;
      }
      const samples = sampleMeshCenters(next);
      // swap: full scene in, preview out (camera stays where the visitor put it)
      const prev = this.mesh;
      this.mesh = next;
      this.floater = floater;
      this.floaterReady = false;
      this.objectSamples = samples ?? this.objectSamples;
      next.visible = true;
      // Hand over without a gap: the full scene reports nothing to draw for a while after it
      // initialises (Spark builds its detail levels in the background; measured ~0.7 s on a
      // 223 MB scene), so removing the preview now would leave the screen empty.
      if (prev) {
        next.opacity = 0;
        this.handover = { prev, next, prevActive: Math.max(1, this.spark.activeSplats ?? 0), fadeFrom: 0, deadline: performance.now() + 20000 };
      }
      this.applySh();
      this.updateBounds();
      this.info = this.info && {
        ...this.info,
        totalSplats: countHint ?? (next.packedSplats?.lodSplats || next.extSplats?.lodSplats ? null : next.numSplats || null),
        shDegree: safe(() => next.splats?.getNumSh()) ?? this.info.shDegree,
        lodMode: next.packedSplats?.lodSplats || next.extSplats?.lodSplats ? 'built-in-browser' : 'none',
        sizeBytes: sourceSize(src),
      };
      this.upgradedFromPreview = true;
      this.keepAliveUntil = performance.now() + 1200;
    } catch (err) {
      if (stale()) return;
      // the preview stays usable; say what happened instead of failing the whole scene
      console.warn('[splat-studio] full-detail load failed; keeping the preview', err);
      this.lodNotice = 'Full detail could not be loaded, so you are seeing the fast preview.';
    } finally {
      // with a handover in flight, "ready" is reported once the full scene is actually on screen
      if (!stale() && !this.handover) this.finishUpgrade();
    }
  }

  /** Set once the on-screen preview has been replaced by the full scene. */
  upgradedFromPreview = false;

  private skipLodBuild = false;
  private forceNoLod = false;

  /**
   * If a browser LoD build runs far past a size-based budget, reload without it and say so,
   * rather than leaving the visitor on a spinner forever.
   */
  private startLodWatchdog(src: SceneSource, spec: FormatSpec, countHint: number | null, stale: () => boolean): number {
    if (spec.paged || this.skipLodBuild) return 0;
    const millions = (countHint ?? 2e6) / 1e6;
    const budgetMs = 30_000 + millions * 4_000; // measured ~2.1 s per million on an M3; generous
    return window.setTimeout(() => {
      if (stale() || this.load.phase !== 'decoding') return;
      console.warn('[splat-studio] detail-level build exceeded', budgetMs, 'ms; reloading without it');
      this.forceNoLod = true;
      void this.loadScene(src).finally(() => {
        this.forceNoLod = false;
      });
      this.lodNotice = 'Building detail levels took too long, so this scene is shown at full detail instead.';
    }, budgetMs);
  }

  /** One-off notice for the UI (e.g. LoD build fallback). */
  lodNotice: string | null = null;

  private finishUpgrade(): void {
    this.upgrading = false;
    this.load = { ...this.load, phase: 'ready', readyMs: performance.now() - this.load.startedAt, bytesProgress: 1 };
    this.emitLoad();
    this.requestRender();
  }

  /** Preview → full: wait until the full scene draws, fade it in over the preview, then drop the preview. */
  private stepHandover(now: number): void {
    const h = this.handover;
    if (!h) return;
    this.keepAliveUntil = Math.max(this.keepAliveUntil, now + 100);
    if (!h.fadeFrom) {
      const drawing = h.next.numSplats > 0 && !this.spark.sorting && (this.spark.activeSplats ?? 0) > h.prevActive;
      if (drawing || now > h.deadline) h.fadeFrom = now;
      return;
    }
    // fade the full scene in over the preview, then the preview out (no brightness step)
    const ease = (x: number) => x * x * (3 - 2 * x);
    const t = (now - h.fadeFrom) / HANDOVER_FADE_MS;
    h.next.opacity = ease(Math.min(1, t));
    h.prev.opacity = 1 - ease(Math.min(1, Math.max(0, t - 1)));
    if (t < 2) return;
    this.endHandover();
    this.finishUpgrade();
  }

  private endHandover(): void {
    const h = this.handover;
    if (!h) return;
    this.handover = null;
    h.next.opacity = 1;
    this.scene.remove(h.prev);
    this.disposeMesh(h.prev);
  }

  private disposeMesh(mesh: SplatMesh): void {
    // Spark 2.0's SplatMesh.dispose() does not free per-mesh edit textures it may allocate
    // (whenever a SplatEdit exists in the scene): release them ourselves, defensively.
    const m = mesh as unknown as { rgbaDisplaceEdits?: Record<string, unknown> | null; splatRgba?: { dispose?: () => void } | null };
    for (const v of Object.values(m.rgbaDisplaceEdits ?? {})) if (v instanceof THREE.Texture) v.dispose();
    m.rgbaDisplaceEdits = null;
    safe(() => m.splatRgba?.dispose?.());
    safe(() => mesh.dispose());
  }

  private unloadCurrent(resetLoad = true): void {
    this.endHandover();
    this.floater = null;
    this.floaterReady = false;
    this.upgrading = false;
    this.upgradedFromPreview = false;
    this.lodNotice = null;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.disposeMesh(this.mesh);
      this.mesh = null;
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.bounds = null;
    this.core = null;
    this.objectSamples = null;
    this.homePose = null;
    this.lastActiveSplats = -1;
    this.wantThumbnail = false;
    if (resetLoad) this.stats.reset();
    this.requestRender();
  }

  private updateBounds(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.updateMatrixWorld(true);
    const world = this.objectSamples ? toWorld(this.objectSamples.centers.slice(), mesh.matrixWorld) : null;
    this.bounds = (world && robustBounds(world)) ?? { center: [0, 0, 0], min: [-2, -2, -2], max: [2, 2, 2], radius: 3, sampleCount: 0 };
    this.core = (world && coreBounds(world)) ?? this.bounds;
    this.applyCrop();
    this.rig.minDistance = this.bounds.radius * 0.002;
    this.rig.maxDistance = this.bounds.radius * 30;
  }

  private frameInitial(): void {
    if (!this.core) return;
    const pose = framePose(this.core, FOV, this.camera.aspect);
    // showcase hero: fit the subject's bounding sphere into the free band between the text and
    // the actions, so it can never overlap them, whatever the turntable angle or window size
    if (this.showcase) pose.distance /= Math.max(0.2, this.band[1] - this.band[0]);
    this.homePose = pose;
    // start a little further out and glide in once the first splats are on screen
    this.rig.setPose({ ...pose, distance: pose.distance * 1.45, yaw: pose.yaw - 0.35 }, 0);
  }

  private onFirstLight(now: number): void {
    const paged = this.info?.lodMode === 'paged';
    const upgrade = this.pendingUpgrade;
    this.load = { ...this.load, firstLightMs: now - this.load.startedAt, phase: paged || upgrade ? 'refining' : 'ready' };
    if (!paged && !upgrade) this.load.readyMs = this.load.firstLightMs;
    if (upgrade) {
      this.pendingUpgrade = null;
      this.upgrading = true;
      void this.loadUpgrade(upgrade, this.loadToken);
    }
    if (this.homePose) this.rig.setPose(this.homePose, 1400);
    this.wantThumbnail = true;
    this.thumbnailAt = now + 1600;
    this.emitLoad();
  }

  private thumbnailAt = 0;

  // ─────────────────────────────── render loop ───────────────────────────────

  private schedule(): void {
    if (this.rafId || this.disposed || this.hidden || this.paused) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed) return;
    const dt = this.lastTick && now - this.lastTick < 250 ? (now - this.lastTick) / 1000 : 1 / 60;
    this.lastTick = now;

    const moving = this.rig.update(dt);
    if (moving) this.keepAliveUntil = Math.max(this.keepAliveUntil, now + 120);
    const phase = this.load.phase;
    const streaming = phase === 'reading' || phase === 'decoding' || phase === 'framing' || phase === 'first-light' || phase === 'refining';
    let shouldRender = this.dirty || moving || streaming || now < this.keepAliveUntil;
    // While a paged scene refines on its own, ~15 fps is enough to keep Spark's LoD/pager
    // driven (it runs per rendered frame) at a quarter of the GPU cost.
    // Spark's onDirty requests are deferred to the next slot too (the dirty flag persists).
    if (shouldRender && phase === 'refining' && !moving && now - this.lastRenderAt < 66) shouldRender = false;

    if (shouldRender) {
      this.dirty = false;
      this.updateResolution(moving, now);
      this.flushSize();
      this.updateClipPlanes();
      const continuous = now - this.lastRenderAt < 60;
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      const cpu = performance.now() - t0;
      const interval = this.stats.record(now, cpu, continuous);
      if (moving && interval != null && this.adaptive.push(interval, now)) this.applyPixelRatio();
      this.lastRenderAt = now;
      this.afterRender(now);
    }
    this.wasMoving = moving;

    if (moving || streaming || this.dirty || now < this.keepAliveUntil) this.schedule();
    else this.lastTick = 0;
  };

  private afterRender(now: number): void {
    const active = this.spark.activeSplats ?? 0;
    if (active !== this.lastActiveSplats) {
      this.lastActiveSplats = active;
      this.lastSplatChangeAt = now;
      // LoD selection runs per rendered frame; keep drawing while the active set is settling
      this.keepAliveUntil = Math.max(this.keepAliveUntil, now + (this.info?.lodMode === 'paged' ? 900 : 300));
    }
    if (this.load.phase === 'first-light' && active > 0) this.onFirstLight(now);
    this.stepHandover(now);
    if (this.load.phase === 'refining' && !this.upgrading && now - this.lastSplatChangeAt > 2500 && this.pagerIdle()) {
      this.load = { ...this.load, phase: 'ready', readyMs: now - this.load.startedAt };
      this.emitLoad();
    }
    if (this.wantThumbnail && now >= this.thumbnailAt && this.info) {
      // the drawing buffer is still valid within the task that rendered it
      this.wantThumbnail = false;
      const id = this.info.id;
      const dataUrl = captureThumbnail(this.canvas);
      if (dataUrl) this.emit('thumbnail', { sceneId: id, dataUrl });
    } else if (this.wantThumbnail) {
      this.keepAliveUntil = Math.max(this.keepAliveUntil, this.thumbnailAt + 50);
    }
  }

  private pagerIdle(): boolean {
    const pager = (this.spark as unknown as { pager?: { fetchers?: unknown[]; newUploads?: unknown[]; readyUploads?: unknown[] } }).pager;
    if (!pager) return true;
    return !pager.fetchers?.length && !pager.newUploads?.length && !pager.readyUploads?.length;
  }

  private updateResolution(moving: boolean, now: number): void {
    // a still image is always rendered at full resolution
    if (!moving && this.wasMoving && (this.adaptive.scale < 1 || this.adaptive.budget < 1)) {
      this.adaptive.reset();
      this.applyPixelRatio();
    }
    void now;
  }

  private updateClipPlanes(): void {
    const cam = this.camera;
    let near = 0.01;
    let far = 1000;
    if (this.bounds) {
      const fwd = cam.getWorldDirection(new THREE.Vector3());
      ({ near, far } = fitClipPlanes([cam.position.x, cam.position.y, cam.position.z], [fwd.x, fwd.y, fwd.z], this.bounds, this.rig.getPose().distance));
    }
    if (Math.abs(near - cam.near) > cam.near * 0.02 || Math.abs(far - cam.far) > cam.far * 0.02) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  /**
   * Showcase only: keep the subject inside this vertical band of the canvas (fractions 0–1).
   * Re-frames immediately unless the visitor has already turned the scene themselves.
   */
  setFrameBand(top: number, bottom: number): void {
    const t = Math.min(0.9, Math.max(0, top));
    const b = Math.min(1, Math.max(t + 0.1, bottom));
    if (Math.abs(t - this.band[0]) < 0.004 && Math.abs(b - this.band[1]) < 0.004) return;
    this.band = [t, b];
    this.resize();
    if (this.core && this.homePose && !this.rig.hasInteracted) {
      const prev = this.rig.getPose();
      const pose = framePose(this.core, FOV, this.camera.aspect);
      pose.distance /= Math.max(0.2, b - t);
      this.homePose = pose;
      this.rig.setPose({ ...prev, distance: pose.distance, target: pose.target }, 0);
    }
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.camera.aspect = w / h;
    // showcase (landing hero): centre the subject on the free band (see setFrameBand)
    if (this.showcase) this.camera.setViewOffset(w, h, 0, -h * ((this.band[0] + this.band[1]) / 2 - 0.5), w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.preset = this.computePreset(this.quality);
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    // adaptive splat budget rides along with adaptive resolution
    const budget = Math.round(this.preset.splatBudget * this.adaptive.budget);
    if (this.spark.lodSplatCount !== budget) this.spark.lodSplatCount = budget;
    // Resizing a WebGL canvas clears it. Applied at the start of the next frame, right before
    // it is drawn: changing it after a draw (or from a ResizeObserver, which runs after rAF)
    // would put a blank canvas on screen for a frame, which looks like a flash.
    this.sizeDirty = true;
    this.requestRender();
  }

  /** Apply any pending canvas size / pixel-ratio change. Only call immediately before a render. */
  private flushSize(): void {
    if (!this.sizeDirty) return;
    this.sizeDirty = false;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const pr = Math.max(0.5, this.preset.pixelRatioCap * this.adaptive.scale);
    const size = this.renderer.getSize(this.sizeTmp);
    if (Math.abs(this.renderer.getPixelRatio() - pr) < 1e-3 && size.x === w && size.y === h) return;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
  }

  private applySh(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    const n = this.preset.maxSh;
    safe(() => {
      (mesh as unknown as { maxSh: number }).maxSh = n;
      mesh.splats?.setMaxSh(n);
      mesh.updateGenerator();
    });
  }

  private computePreset(level: QualityLevel): QualityPreset {
    const shortSide = Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0);
    return presetFor(level, this.gpu.tier, shortSide, window.devicePixelRatio || 1);
  }

  private uprightQuat(): THREE.Quaternion {
    // 3DGS training data (COLMAP/OpenCV) is Y-down: rotate 180° about X, as SpatialSense does
    return this.upright ? new THREE.Quaternion(1, 0, 0, 0) : new THREE.Quaternion();
  }

  private setPhase(phase: LoadState['phase']): void {
    if (this.load.phase === phase) return;
    this.load = { ...this.load, phase };
    this.emitLoad();
  }

  private emitLoad(): void {
    this.emit('load', { info: this.info ? { ...this.info } : null, load: { ...this.load } });
  }

  private emitView(): void {
    this.emit('view', { tool: this.rig.tool, background: this.background, upright: this.upright, hideFloaters: this.hideFloaters });
  }
}

/** In-browser LoD build options; `?lod=off|tiny|quality` overrides for diagnostics. */
function lodBuildOptions(skip = false): { lod: boolean | 'quality'; lodAbove?: number } {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lod') : null;
  if (q === 'off' || (skip && !q)) return { lod: false };
  if (q === 'quality') return { lod: 'quality', lodAbove: BUILD_LOD_ABOVE };
  return { lod: true, lodAbove: BUILD_LOD_ABOVE };
}

/** Fetch bytes [0, n) with an HTTP Range request, streaming progress. */
async function fetchRangeWithProgress(url: string, n: number, onProgress: (loaded: number) => void, stale: () => boolean): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { Range: `bytes=0-${n - 1}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${new URL(url, location.href).pathname}`);
  const out = new Uint8Array(n);
  const reader = res.body!.getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (stale()) {
      await reader.cancel();
      throw new DOMException('superseded', 'AbortError');
    }
    if (done || offset >= n) break;
    const take = Math.min(value.byteLength, n - offset);
    out.set(value.subarray(0, take), offset);
    offset += take;
    onProgress(offset);
    if (offset >= n) {
      await reader.cancel();
      break;
    }
  }
  return out.subarray(0, Math.floor(offset / 32) * 32);
}

function readGpuInfo(renderer: THREE.WebGLRenderer): GpuInfo {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererStr = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
  const mobile = safe(() => isMobile()) ?? false;
  return {
    renderer: rendererStr,
    vendor,
    webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    tier: classifyGpu(rendererStr, mobile),
  };
}

function captureThumbnail(src: HTMLCanvasElement): string | null {
  try {
    const w = 360;
    const h = Math.round((w * src.height) / Math.max(1, src.width));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(src, 0, 0, w, h);
    return c.toDataURL('image/webp', 0.72);
  } catch {
    return null;
  }
}

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
