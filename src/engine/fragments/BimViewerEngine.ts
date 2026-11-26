import { type FragmentsModel, FragmentsModels, LodMode } from '@thatopen/fragments';
import * as THREE from 'three';

import type {
  BackgroundId,
  FrameStatsSnapshot,
  GpuInfo,
  LoadState,
  MeasurementState,
  NavTool,
  QualityLevel,
  SceneInfo,
  SceneSource,
} from '../../types/scene';
import { OrbitRig } from '../camera/OrbitRig';
import { fitClipPlanes, framePoseForBox, framePoseTurntable, framingBox, type ItemBox, type OrbitPose, type RobustBounds, strayMarkers } from '../camera/framing';
import { describeLoadError, fetchWithProgress, readFileWithProgress, resolveFormat, sourceName, sourceSize } from '../loaders/sceneSource';
import { FrameStats } from '../rendering/FrameStats';
import { AdaptiveResolution, classifyGpu, defaultQualityFor, graphicsQualityFor, presetFor, type QualityPreset } from '../rendering/quality';
import { DistanceMeasure } from './DistanceMeasure';
import { FragmentsEdges } from './edges';
import { Emitter } from './emitter';
import type { IfcConvertRequest, IfcConvertResponse } from './ifcConvert.worker';
import { addFragmentsLights, aimHeadlight } from './lighting';

const FOV = 50;
/** Model ids are unique per page, not per engine: the hero and the viewer can coexist briefly. */
let modelSeq = 0;
/** Served from public/engine/ (copied from node_modules by scripts/copy-assets.mjs). */
const ENGINE_ASSETS = '/engine/';
/** Camera still for this long → full-detail refresh of the fragments tiles. */
const MOTION_SETTLE_MS = 250;
/** Fragments re-checks the view every ~100 ms forever; freeze a model after this many no-op updates. */
const IDLE_UPDATES_BEFORE_FREEZE = 3;
/** If the first frame never draws triangles (everything culled), stop waiting after this. */
const FIRST_LIGHT_TIMEOUT_MS = 8000;
/** Above this many elements, frame on the model box instead of fetching every element's box. */
const MAX_FRAMING_ITEMS = 100_000;
/** IFC classes that are often markers or placeholders placed away from the model (see framingBox). */
const MARKER_CLASSES = /^IFC(BUILDINGELEMENTPROXY|SPACE|ANNOTATION|GRID|VIRTUALELEMENT|SITE|OPENINGELEMENT)$/i;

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
  view: { tool: NavTool; background: BackgroundId };
  measurement: MeasurementState;
}

const idleLoad = (): LoadState => ({
  phase: 'idle',
  bytesProgress: null,
  conversionProgress: null,
  bytesLoaded: 0,
  bytesTotal: null,
  startedAt: 0,
  firstLightMs: null,
  readyMs: null,
  error: null,
});

/**
 * Owns the WebGL renderer, the That Open Fragments runtime, the camera rig and the render
 * loop. React talks to it via methods and coarse events; per-frame state never goes through
 * React.
 *
 * Render loop: on demand. A frame is drawn only when something changed: camera input or
 * damping, the fragments worker delivering new tiles, loading in progress, or a setting
 * change. At rest the loop stops scheduling requestAnimationFrame entirely, and converged
 * models are frozen so Fragments' periodic view checks don't wake it.
 */
export class BimViewerEngine extends Emitter<EngineEvents> {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly fragments: FragmentsModels;
  readonly rig: OrbitRig;
  readonly gpu: GpuInfo;
  readonly measurement: DistanceMeasure;

  info: SceneInfo | null = null;
  load: LoadState = idleLoad();
  quality: QualityLevel;
  preset: QualityPreset;
  background: BackgroundId = 'midnight';
  measureState: MeasurementState = { enabled: false, pending: false, lengths: [] };

  private model: FragmentsModel | null = null;
  /** LoD mode last applied to the current model (Fragments' default is DEFAULT). */
  private lodMode: LodMode = LodMode.DEFAULT;
  private converter: { worker: Worker; reject: (err: Error) => void } | null = null;
  private abort: AbortController | null = null;
  private readonly edges: FragmentsEdges;
  private readonly headlight: THREE.DirectionalLight;
  private bounds: RobustBounds | null = null;
  private frame: RobustBounds | null = null;
  private homePose: OrbitPose | null = null;
  private loadToken = 0;
  private rafId = 0;
  private lastTick = 0;
  private lastRenderAt = 0;
  private dirty = true;
  private keepAliveUntil = 0;
  private wasMoving = false;
  /** Camera moved within MOTION_SETTLE_MS (drives reduced detail and edge hiding). */
  private inMotion = false;
  private lastMotionAt = 0;
  private hidden = false;
  private disposed = false;
  private wantThumbnail = false;
  private thumbnailAt = 0;
  private firstLightDeadline = 0;
  private updating = false;
  private updateAgain = false;
  private lastUpdateAt = 0;
  private idleUpdates = 0;
  private drawnTiles = -1;
  private readonly drawnGroups = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry['groups']>();
  /** Model calls still running in the fragments worker; a model is released only after they settle. */
  private readonly inflight = new Set<Promise<unknown>>();
  private readonly stats = new FrameStats();
  private readonly adaptive = new AdaptiveResolution();
  private readonly resizeObserver: ResizeObserver;
  private readonly onVisibility = () => {
    this.hidden = document.visibilityState === 'hidden';
    if (!this.hidden) this.requestRender();
  };

  private readonly showcase: boolean;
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

    // MSAA on: BIM is hard-edged geometry and thin lines, where aliasing shows most
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(BACKGROUNDS[this.background].color, 1);

    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    this.camera = new THREE.PerspectiveCamera(FOV, w / h, 0.05, 1000);
    this.gpu = readGpuInfo(this.renderer);
    this.quality = defaultQualityFor(this.gpu.tier);
    this.preset = this.computePreset(this.quality);

    this.headlight = addFragmentsLights(this.scene);
    this.fragments = new FragmentsModels(`${ENGINE_ASSETS}fragments-worker.mjs`);
    this.edges = new FragmentsEdges(this.fragments, { solid: true, xray: false });
    this.edges.setVisible(this.preset.edges);
    this.edges.setHideWhileMoving(true);

    this.showcase = opts.mode === 'showcase';
    this.rig = new OrbitRig(this.camera, this.canvas, this.showcase ? { wheel: false, keyboard: false } : {});
    if (this.showcase) this.rig.autoOrbit = 0.06;
    this.rig.onInput = () => this.requestRender();
    this.rig.onFocusRequest = (ndc) => {
      // a measuring click pair is not a focus request
      if (!this.measurement.active) void this.focusAt(ndc);
    };

    this.measurement = new DistanceMeasure({
      scene: this.scene,
      camera: this.camera,
      canvas: this.canvas,
      overlay: host,
      model: () => this.model,
      call: (p) => this.call(p),
      requestRender: () => this.requestRender(),
      onChange: (state) => {
        this.measureState = state;
        this.emit('measurement', state);
      },
    });

    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.requestRender();
  }

  // ─────────────────────────────── public API ───────────────────────────────

  /** Load an IFC file (converted here) or a pre-converted `.frag` sample. Supersedes any load in flight. */
  async loadScene(src: SceneSource): Promise<void> {
    const token = ++this.loadToken;
    const stale = () => token !== this.loadToken || this.disposed;
    this.unloadCurrent();
    const prebuilt = src.kind === 'url' ? (src.prebuilt ?? null) : null;
    this.load = { ...idleLoad(), phase: 'reading', startedAt: performance.now(), bytesTotal: src.kind === 'file' ? src.file.size : null };
    this.info = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: sourceName(src),
      sizeBytes: prebuilt?.sourceBytes ?? sourceSize(src),
      format: 'ifc',
      formatLabel: 'IFC',
      sourceKind: src.kind,
      schema: null,
      elementCount: null,
      storeys: null,
      categories: null,
      conversionMs: prebuilt?.conversionMs ?? null,
      prebuilt: !!prebuilt,
    };
    this.emitLoad();

    try {
      const { schema } = await resolveFormat(src);
      if (stale()) return;
      this.info = { ...this.info, schema };
      this.emitLoad();

      // reading: real byte progress from the file stream or the network
      const onBytes = (loaded: number, total: number | null) => {
        if (stale()) return;
        const t = total ?? this.load.bytesTotal;
        this.load = { ...this.load, bytesLoaded: loaded, bytesTotal: t, bytesProgress: t ? Math.min(1, loaded / t) : null };
        this.emitLoad();
      };
      let bytes: Uint8Array;
      if (src.kind === 'file') {
        bytes = await readFileWithProgress(src.file, (n) => onBytes(n, src.file.size), stale);
      } else {
        this.abort = new AbortController();
        bytes = await fetchWithProgress(src.url, this.abort.signal, onBytes);
      }
      if (stale()) return;

      // converting: IFC → Fragments off the main thread (pre-converted samples skip this)
      if (!prebuilt) {
        this.setPhase('converting');
        const t0 = performance.now();
        bytes = await this.convert(bytes, stale);
        if (stale()) return;
        this.info = { ...this.info, conversionMs: performance.now() - t0 };
      }

      // loading-fragments: the fragments worker parses the model and plans its tiles
      this.setPhase('loading-fragments');
      const modelId = `model-${++modelSeq}`;
      const model = await this.call(this.fragments.load(bytes, { modelId, camera: this.camera }));
      if (stale()) {
        this.releaseModel(modelId);
        return;
      }
      this.model = model;
      model.onViewUpdated.add(this.onViewUpdated);
      const facts = await this.readFacts(model, stale);
      if (stale() || !facts) return;

      this.setPhase('framing');
      await this.updateBounds(model, facts);
      if (stale()) return;
      this.frameInitial();
      await this.applyModelQuality();
      if (stale()) return;
      this.scene.add(model.object);
      this.updateClipPlanes();
      await this.fragments.update(true);
      if (stale()) return;

      this.firstLightDeadline = performance.now() + FIRST_LIGHT_TIMEOUT_MS;
      this.setPhase('first-light');
      this.requestRender();
    } catch (err) {
      if (stale() || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.load = { ...this.load, phase: 'error', error: describeLoadError(err) };
      this.unloadCurrent(false);
      this.emitLoad();
    }
  }

  /** Remove the model and release its GPU and worker memory. */
  closeScene(): void {
    this.loadToken++;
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
    this.edges.setVisible(this.preset.edges);
    void this.applyModelQuality();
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

  /** Keep the current viewing direction, but centre and fit the model. */
  fitScene(animateMs = 700): void {
    if (!this.frame) return;
    const cur = this.rig.getGoal();
    this.rig.setPose(this.homeFor(this.frame, { yaw: cur.yaw, pitch: cur.pitch }), animateMs);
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
    void this.focusAt(new THREE.Vector2(0, 0));
  }

  /** Focus the model surface under a point in normalised device coordinates (double-click). */
  async focusAt(ndc: THREE.Vector2): Promise<void> {
    const model = this.model;
    if (!model) return;
    const rect = this.canvas.getBoundingClientRect();
    const mouse = new THREE.Vector2(rect.left + ((ndc.x + 1) / 2) * rect.width, rect.top + ((1 - ndc.y) / 2) * rect.height);
    const hit = await this.call(model.raycast({ camera: this.camera, dom: this.canvas, mouse })).catch(() => null);
    if (this.disposed || model !== this.model) return;
    if (hit) {
      const dist = Math.max(this.rig.minDistance * 4, Math.min(this.rig.getGoal().distance, hit.distance * 0.6));
      this.rig.focusOn([hit.point.x, hit.point.y, hit.point.z], dist);
      this.emit('focus', { hit: true });
      return;
    }
    // fallback: the point on the plane through the current orbit centre
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const t = new THREE.Vector3(...this.rig.getGoal().target);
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
      triangles: this.renderer.info.render.triangles,
      drawCalls: this.renderer.info.render.calls,
      drawingBuffer: { width: size.x, height: size.y, pixelRatio: this.renderer.getPixelRatio() },
      resolutionScale: this.adaptive.scale,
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
    this.measurement.dispose();
    this.canvas.remove(); // gone from the page immediately
    this.clearHandlers();
    this.unloadCurrent(true, false);
    this.edges.dispose();
    // terminates the fragments worker and frees every model's geometry and materials, once
    // calls already sent to it have answered (the worker logs an error for a missing model)
    void this.settled().then(() => this.fragments.dispose().catch(() => {}));
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ─────────────────────────────── loading ───────────────────────────────

  /** IFC bytes → Fragments bytes in a module worker (web-ifc WASM served from this app). */
  private convert(bytes: Uint8Array, stale: () => boolean): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./ifcConvert.worker.ts', import.meta.url), { type: 'module', name: 'ifc-convert' });
      const done = () => {
        worker.terminate();
        if (this.converter?.worker === worker) this.converter = null;
      };
      this.converter = { worker, reject };
      worker.onerror = (e) => {
        done();
        reject(new Error(e.message || 'The IFC converter stopped unexpectedly'));
      };
      worker.onmessage = (e: MessageEvent<IfcConvertResponse>) => {
        const msg = e.data;
        if (stale()) {
          done();
          reject(new DOMException('superseded', 'AbortError'));
          return;
        }
        if (msg.type === 'progress') {
          const p = Math.min(1, Math.max(0, msg.progress));
          // the importer reports often; only re-render the veil when the whole percent changes
          if (Math.round(p * 100) !== Math.round((this.load.conversionProgress ?? -1) * 100)) {
            this.load = { ...this.load, conversionProgress: p };
            this.emitLoad();
          }
        } else if (msg.type === 'error') {
          done();
          reject(new Error(msg.message));
        } else {
          done();
          resolve(msg.frag);
        }
      };
      const request: IfcConvertRequest = { buffer: bytes.buffer as ArrayBuffer, wasmPath: new URL(ENGINE_ASSETS, location.href).href };
      worker.postMessage(request, [request.buffer]);
    });
  }

  private cancelConversion(): void {
    const c = this.converter;
    if (!c) return;
    this.converter = null;
    c.worker.terminate();
    c.reject(new DOMException('superseded', 'AbortError'));
  }

  /** Measured facts from the converted model: items with geometry, their IFC classes, storeys. */
  private async readFacts(model: FragmentsModel, stale: () => boolean): Promise<{ ids: number[]; byCategory: Record<string, number[]> } | null> {
    const ids = await this.call(model.getItemsIdsWithGeometry());
    if (ids.length === 0) throw new Error('The converted model has no renderable geometry.');
    if (stale()) return null;
    const withGeometry = new Set(ids);
    const byCategory = await this.call(model.getItemsOfCategories([/.*/]));
    let categories = 0;
    for (const items of Object.values(byCategory)) if (items.some((id) => withGeometry.has(id))) categories++;
    const storeys = Object.entries(byCategory).find(([name]) => name.toUpperCase() === 'IFCBUILDINGSTOREY')?.[1].length ?? 0;
    this.info = this.info && { ...this.info, elementCount: ids.length, categories, storeys };
    return { ids, byCategory };
  }

  /** Track a call into the fragments worker for the current model. */
  private call<T>(p: Promise<T>): Promise<T> {
    this.inflight.add(p);
    const done = () => this.inflight.delete(p);
    p.then(done, done);
    return p;
  }

  /** Resolves when every tracked call has answered (bounded, so a stuck worker never blocks teardown). */
  private settled(): Promise<void> {
    if (!this.inflight.size) return Promise.resolve();
    const all = Promise.allSettled([...this.inflight]).then(() => undefined);
    return Promise.race([all, new Promise<void>((r) => setTimeout(r, 3000))]);
  }

  private releaseModel(modelId: string): void {
    void this.settled().then(() => this.fragments.disposeModel(modelId).catch(() => {}));
  }

  /** `releaseModel` false on teardown: fragments.dispose() frees every model, and a second dispose fails. */
  private unloadCurrent(resetLoad = true, releaseModel = true): void {
    this.abort?.abort();
    this.abort = null;
    this.cancelConversion();
    this.measurement.clear();
    const model = this.model;
    if (model) {
      this.model = null;
      model.onViewUpdated.remove(this.onViewUpdated);
      this.scene.remove(model.object);
      if (releaseModel) this.releaseModel(model.modelId);
    }
    this.lodMode = LodMode.DEFAULT;
    this.bounds = null;
    this.frame = null;
    this.homePose = null;
    this.wantThumbnail = false;
    this.drawnTiles = -1;
    this.idleUpdates = 0;
    if (resetLoad) this.stats.reset();
    this.requestRender();
  }

  /**
   * Two boxes: `bounds`, the whole model (clip planes, zoom limits), and `frame`, what the
   * camera frames (the model without far-off markers; see framingBox).
   */
  private async updateBounds(model: FragmentsModel, facts: { ids: number[]; byCategory: Record<string, number[]> }): Promise<void> {
    model.object.updateMatrixWorld(true);
    const box = model.box;
    this.bounds = box.isEmpty() ? null : toBounds(box.min.toArray(), box.max.toArray(), facts.ids.length);
    this.frame = this.bounds;
    if (this.bounds && facts.ids.length <= MAX_FRAMING_ITEMS) {
      const markers = new Set<number>();
      for (const [name, items] of Object.entries(facts.byCategory)) if (MARKER_CLASSES.test(name)) for (const id of items) markers.add(id);
      const boxes = await this.call(model.getBoxes(facts.ids)).catch(() => null);
      if (boxes?.length === facts.ids.length) {
        let items: ItemBox[] = boxes.map((b, i) => ({ min: b.min.toArray(), max: b.max.toArray(), marker: markers.has(facts.ids[i]!) }));
        if (this.showcase) {
          // the hero shows the model itself: markers standing apart from it are hidden, by id
          const stray = strayMarkers(items);
          if (stray.length) {
            await this.call(model.setVisible(stray.map((k) => facts.ids[k]!), false)).catch(() => {});
            const hidden = new Set(stray);
            items = items.filter((_, k) => !hidden.has(k));
          }
        }
        const f = framingBox(items);
        if (f) this.frame = toBounds(f.min, f.max, facts.ids.length);
      }
    }
    this.bounds ??= toBounds([-5, -5, -5], [5, 5, 5], 0);
    this.frame ??= this.bounds;
    this.rig.minDistance = Math.max(0.05, this.frame.radius * 0.002);
    this.rig.maxDistance = this.bounds.radius * 30;
  }

  /** The opening view. The hero turns, so it fits every turntable angle; the viewer fits the box. */
  private homeFor(frame: RobustBounds, angles?: { yaw: number; pitch: number }): OrbitPose {
    if (!this.showcase) return framePoseForBox(frame, FOV, this.camera.aspect, angles);
    // showcase hero: fit the model into the free band between the text and the actions at
    // every angle it turns through, so it fills the band and can never overlap them
    // the band is a horizontal strip of the view: same width, `band` of the height
    const band = Math.max(0.2, this.band[1] - this.band[0]);
    const bandFov = (2 * Math.atan(Math.tan((FOV * Math.PI) / 360) * band) * 180) / Math.PI;
    return framePoseTurntable(frame, bandFov, this.camera.aspect / band, angles?.yaw, angles?.pitch);
  }

  private frameInitial(): void {
    if (!this.frame) return;
    const pose = this.homeFor(this.frame);
    this.homePose = pose;
    // start a little further out and glide in once the model is on screen
    this.rig.setPose({ ...pose, distance: pose.distance * 1.45, yaw: pose.yaw - 0.35 }, 0);
    this.rig.update(0);
  }

  private onFirstLight(now: number): void {
    this.load = { ...this.load, firstLightMs: now - this.load.startedAt, readyMs: now - this.load.startedAt, phase: 'ready' };
    if (this.homePose) this.rig.setPose(this.homePose, 1400);
    this.wantThumbnail = true;
    this.thumbnailAt = now + 1600;
    this.emitLoad();
  }

  /** Detail and LoD for the current preset. No reload. */
  private async applyModelQuality(): Promise<void> {
    const model = this.model;
    if (!model) return;
    this.applyGraphicsQuality();
    const lodMode = this.preset.fullGeometry ? LodMode.ALL_GEOMETRY : LodMode.DEFAULT;
    if (this.lodMode !== lodMode) {
      this.lodMode = lodMode;
      await this.call(model.setLodMode(lodMode)).catch(() => {});
    }
    this.refreshTiles(true);
  }

  /** How small an item may get before the worker culls it: lower while the camera moves. */
  private applyGraphicsQuality(): void {
    const gq = graphicsQualityFor(this.preset, this.inMotion);
    this.fragments.settings.graphicsQuality = gq;
    if (this.model) this.model.graphicsQuality = gq;
  }

  // ─────────────────────────────── fragments updates ───────────────────────────────

  /** Ask the fragments worker to re-cull and re-tile for the current camera (coalesced). */
  private refreshTiles(force = false): void {
    if (!this.model) return;
    this.thaw();
    if (this.updating) {
      this.updateAgain = true;
      return;
    }
    this.updating = true;
    this.lastUpdateAt = performance.now();
    this.fragments
      .update(force)
      .catch(() => {})
      .finally(() => {
        this.updating = false;
        if (this.disposed) return;
        this.requestRender();
        if (this.updateAgain) {
          this.updateAgain = false;
          this.refreshTiles(force);
        }
      });
  }

  /** Each frame the camera moved: keep tiles in step at the worker's own rate. */
  private pumpTiles(now: number): void {
    if (!this.model) return;
    if (this.fragments.models.requests.arePending) this.fragments.models.update();
    if (now - this.lastUpdateAt >= this.fragments.settings.maxUpdateRate) this.refreshTiles();
  }

  /**
   * Fragments calls this after every view update, including the periodic ones it schedules
   * itself. Render only when tiles actually changed; after a few no-op updates with the camera
   * still, freeze the model so the page goes fully idle (thawed on the next camera move).
   */
  private readonly onViewUpdated = (model: FragmentsModel): void => {
    if (model !== this.model) return;
    const busy = this.inMotion || this.fragments.models.requests.arePending;
    if (this.tilesChanged(model) || busy) {
      this.idleUpdates = 0;
      return;
    }
    if (++this.idleUpdates >= IDLE_UPDATES_BEFORE_FREEZE) model.frozen = true;
  };

  private thaw(): void {
    this.idleUpdates = 0;
    if (this.model) this.model.frozen = false;
  }

  /** Fragments replaces geometry.groups on every tile update; a new array means new content to draw. */
  private tilesChanged(model: FragmentsModel): boolean {
    let changed = model.tiles.size !== this.drawnTiles;
    this.drawnTiles = model.tiles.size;
    for (const { geometry } of model.tiles.values()) {
      if (this.drawnGroups.get(geometry) === geometry.groups) continue;
      this.drawnGroups.set(geometry, geometry.groups);
      changed = true;
    }
    if (changed) this.requestRender();
    return changed;
  }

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
    if (moving) {
      this.keepAliveUntil = Math.max(this.keepAliveUntil, now + 120);
      this.lastMotionAt = now;
    }
    this.trackMotion(moving, now);
    const phase = this.load.phase;
    const loading = phase === 'framing' || phase === 'first-light';
    const shouldRender = this.dirty || moving || loading || now < this.keepAliveUntil;
    if (shouldRender) {
      this.dirty = false;
      if (moving) this.pumpTiles(now);
      this.flushSize();
      this.updateClipPlanes();
      aimHeadlight(this.headlight, this.camera);
      this.measurement.update();
      const continuous = now - this.lastRenderAt < 60;
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      const cpu = performance.now() - t0;
      const interval = this.stats.record(now, cpu, continuous);
      if (moving && this.preset.adaptiveResolution && interval != null && this.adaptive.push(interval, now)) this.applyPixelRatio();
      this.lastRenderAt = now;
      this.afterRender(now);
    }
    this.wasMoving = moving;
    if (moving || loading || this.dirty || this.inMotion || now < this.keepAliveUntil) this.schedule();
    else this.lastTick = 0;
  };

  /**
   * Motion state with a short settle: while moving, small items drop out and edges hide; once
   * the camera has been still for MOTION_SETTLE_MS, full detail comes back in one refresh.
   */
  private trackMotion(moving: boolean, now: number): void {
    const inMotion = moving || now - this.lastMotionAt < MOTION_SETTLE_MS;
    if (moving && !this.wasMoving) this.thaw();
    if (inMotion === this.inMotion) return;
    this.inMotion = inMotion;
    if (this.edges.setMoving(inMotion)) this.requestRender();
    if (!inMotion && this.adaptive.scale < 1) {
      // a still image is always rendered at full resolution
      this.adaptive.reset();
      this.applyPixelRatio();
    }
    this.applyGraphicsQuality();
    if (!inMotion) this.refreshTiles(true);
  }

  private afterRender(now: number): void {
    if (this.load.phase === 'first-light') {
      if (this.renderer.info.render.triangles > 0 || now > this.firstLightDeadline) this.onFirstLight(now);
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

  private updateClipPlanes(): void {
    const cam = this.camera;
    if (!this.bounds) return;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const { near, far } = fitClipPlanes([cam.position.x, cam.position.y, cam.position.z], [fwd.x, fwd.y, fwd.z], this.bounds, this.rig.getPose().distance);
    if (Math.abs(near - cam.near) > cam.near * 0.02 || Math.abs(far - cam.far) > cam.far * 0.02) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  /**
   * Showcase only: keep the model inside this vertical band of the canvas (fractions 0–1).
   * Re-frames immediately unless the visitor has already turned it themselves.
   */
  setFrameBand(top: number, bottom: number): void {
    const t = Math.min(0.9, Math.max(0, top));
    const b = Math.min(1, Math.max(t + 0.1, bottom));
    if (Math.abs(t - this.band[0]) < 0.004 && Math.abs(b - this.band[1]) < 0.004) return;
    this.band = [t, b];
    this.resize();
    if (this.frame && this.homePose && !this.rig.hasInteracted) {
      const prev = this.rig.getPose();
      const pose = this.homeFor(this.frame);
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

  private computePreset(level: QualityLevel): QualityPreset {
    const shortSide = Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0);
    return presetFor(level, this.gpu.tier, shortSide, window.devicePixelRatio || 1);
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
    this.emit('view', { tool: this.rig.tool, background: this.background });
  }
}

function readGpuInfo(renderer: THREE.WebGLRenderer): GpuInfo {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererStr = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
  const mobile = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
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

function toBounds(min: number[], max: number[], sampleCount: number): RobustBounds {
  const lo: [number, number, number] = [min[0]!, min[1]!, min[2]!];
  const hi: [number, number, number] = [max[0]!, max[1]!, max[2]!];
  return {
    min: lo,
    max: hi,
    center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    radius: Math.max(1e-3, 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])),
    sampleCount,
  };
}
