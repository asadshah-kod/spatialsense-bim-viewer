import { type FragmentsModel, SnappingClass } from '@thatopen/fragments';
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

import type { MeasurementState } from '../../types/scene';

/** The app's accent (--cyan in app.css). */
const COLOR = 0x5ee0ff;
const LINE_WIDTH_PX = 2;
const MARKER_RADIUS_PX = 4.5;
const GHOST_OPACITY = 0.5;
/** A press that moves further than this is an orbit drag, not a pick. */
const CLICK_SLOP_PX = 4;

interface Viewport {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  /** Element the DOM labels are positioned in (same box as the canvas). */
  overlay: HTMLElement;
  model: () => FragmentsModel | null;
  /** Wraps calls into the fragments worker so the engine can wait for them before releasing the model. */
  call: <T>(p: Promise<T>) => Promise<T>;
  requestRender: () => void;
  onChange: (state: MeasurementState) => void;
}

export type MeasurePair = [THREE.Vector3, THREE.Vector3];

interface Measurement {
  a: THREE.Vector3;
  b: THREE.Vector3;
  group: THREE.Group;
  label: HTMLDivElement;
}

/** Metres, as the IFC importer normalises model units to metres. */
export function formatMetres(m: number): string {
  return `${m.toFixed(m < 1 ? 3 : 2)} m`;
}

/**
 * Point-to-point distance (ported from the SpatialSense fragments adapter's LengthMeasure):
 * click two points on the model, each snapped to the nearest vertex, edge or face by the
 * fragments worker. Clicks are told apart from orbit drags by pointer travel. Esc drops a half-
 * finished measurement, then leaves the tool. Labels reuse the viewer's toast pill.
 */
export class DistanceMeasure {
  private enabled = false;
  private first: THREE.Vector3 | null = null;
  private hover: THREE.Vector3 | null = null;
  private readonly items: Measurement[] = [];
  private readonly root = new THREE.Group();
  private readonly draft = new THREE.Group();
  private draftLabel: HTMLDivElement | null = null;
  private down: { x: number; y: number } | null = null;
  /** Bumped whenever an in-flight pick or hover result must be ignored. */
  private seq = 0;
  private hoverBusy = false;
  private pendingHover: { x: number; y: number } | null = null;

  constructor(private readonly vp: Viewport) {
    this.root.name = 'distance-measure';
    this.root.add(this.draft);
    vp.scene.add(this.root);
    vp.canvas.addEventListener('pointerdown', this.onPointerDown, true);
    vp.canvas.addEventListener('pointerup', this.onPointerUp, true);
    vp.canvas.addEventListener('pointermove', this.onPointerMove);
    vp.canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKey);
  }

  get active(): boolean {
    return this.enabled;
  }

  get lengths(): number[] {
    return this.items.map((m) => m.a.distanceTo(m.b));
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.vp.canvas.style.cursor = enabled ? 'crosshair' : '';
    if (!enabled) this.cancelDraft();
    this.emit();
  }

  /** Remove every finished measurement (and any half-finished one). */
  clear(): void {
    this.cancelDraft();
    for (const m of this.items.splice(0)) this.disposeMeasurement(m);
    this.vp.requestRender();
    this.emit();
  }

  /** Finished measurements as their two end points, oldest first (for Undo and for reopening a model). */
  get pairs(): MeasurePair[] {
    return this.items.map((m) => [m.a.clone(), m.b.clone()]);
  }

  /** Remove one finished measurement; returns its end points so it can be put back. */
  remove(index: number): MeasurePair | null {
    const [m] = this.items.splice(index, 1);
    if (!m) return null;
    this.disposeMeasurement(m);
    this.vp.requestRender();
    this.emit();
    return [m.a, m.b];
  }

  /** Put measurements back at `at` (Undo), or after the others (reopening the model this session). */
  restore(pairs: MeasurePair[], at = this.items.length): void {
    if (!pairs.length) return;
    this.items.splice(Math.min(at, this.items.length), 0, ...pairs.map(([a, b]) => this.buildMeasurement(a.clone(), b.clone())));
    this.update();
    this.vp.requestRender();
    this.emit();
  }

  /** Per rendered frame: keep markers a constant pixel size and labels over their segments. */
  update(): void {
    const { camera, canvas } = this.vp;
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    const worldPerPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
    this.root.traverse((o) => {
      if (o instanceof Line2) o.material.resolution.set(w, h);
      else if (o instanceof THREE.Mesh) o.scale.setScalar(MARKER_RADIUS_PX * worldPerPx * camera.position.distanceTo(o.position));
    });
    for (const m of this.items) placeLabel(m.label, m.a, m.b, camera, w, h);
    if (this.draftLabel && this.first && this.hover) placeLabel(this.draftLabel, this.first, this.hover, camera, w, h);
  }

  dispose(): void {
    this.setEnabled(false);
    this.clear();
    const { canvas } = this.vp;
    canvas.removeEventListener('pointerdown', this.onPointerDown, true);
    canvas.removeEventListener('pointerup', this.onPointerUp, true);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKey);
    this.vp.scene.remove(this.root);
  }

  // ─────────────────────────────── input ───────────────────────────────

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.enabled) return;
    if (this.first) this.cancelDraft();
    else this.setEnabled(false);
    this.emit();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.down = this.enabled && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!this.enabled || !d || e.button !== 0) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP_PX) return;
    void this.pick(e.clientX, e.clientY);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || e.buttons !== 0) return;
    this.pendingHover = { x: e.clientX, y: e.clientY };
    void this.flushHover();
  };

  private readonly onPointerLeave = (): void => {
    this.pendingHover = null;
    this.setHover(null);
  };

  // ─────────────────────────────── picking ───────────────────────────────

  /** Snapped hit under a client-space point: vertex, then edge, then face; plain raycast as fallback. */
  private async snap(x: number, y: number): Promise<THREE.Vector3 | null> {
    const model = this.vp.model();
    if (!model) return null;
    const data = { camera: this.vp.camera, dom: this.vp.canvas, mouse: new THREE.Vector2(x, y) };
    try {
      const snapped = await this.vp.call(model.raycastWithSnapping({ ...data, snappingClasses: [SnappingClass.POINT, SnappingClass.LINE, SnappingClass.FACE] }));
      const hit = snapped?.[0] ?? (await this.vp.call(model.raycast(data)));
      return hit?.point ? hit.point.clone() : null;
    } catch {
      // the model was swapped or disposed mid-pick
      return null;
    }
  }

  private async pick(x: number, y: number): Promise<void> {
    const seq = this.seq;
    const p = await this.snap(x, y);
    if (!p || seq !== this.seq || !this.enabled) return;
    if (!this.first) {
      this.first = p;
      this.redrawDraft();
      this.emit();
      return;
    }
    const a = this.first;
    this.cancelDraft();
    if (a.distanceTo(p) < 1e-6) {
      this.emit();
      return;
    }
    this.items.push(this.buildMeasurement(a, p));
    this.update();
    this.vp.requestRender();
    this.emit();
  }

  private async flushHover(): Promise<void> {
    if (this.hoverBusy) return;
    this.hoverBusy = true;
    try {
      while (this.pendingHover) {
        const { x, y } = this.pendingHover;
        this.pendingHover = null;
        const seq = this.seq;
        const p = await this.snap(x, y);
        if (seq === this.seq && this.enabled) this.setHover(p);
      }
    } finally {
      this.hoverBusy = false;
    }
  }

  private setHover(p: THREE.Vector3 | null): void {
    if (!p && !this.hover) return;
    this.hover = p;
    this.redrawDraft();
  }

  // ─────────────────────────────── graphics ───────────────────────────────

  private buildMeasurement(a: THREE.Vector3, b: THREE.Vector3): Measurement {
    const group = new THREE.Group();
    group.add(marker(a, 1), marker(b, 1), segment(a, b, 1));
    this.root.add(group);
    const label = makeLabel(formatMetres(a.distanceTo(b)));
    label.dataset.testid = 'distance-label';
    this.vp.overlay.appendChild(label);
    return { a, b, group, label };
  }

  private redrawDraft(): void {
    disposeChildren(this.draft);
    this.draftLabel?.remove();
    this.draftLabel = null;
    if (this.first) this.draft.add(marker(this.first, 1));
    if (this.hover) {
      this.draft.add(marker(this.hover, GHOST_OPACITY));
      if (this.first) {
        this.draft.add(segment(this.first, this.hover, GHOST_OPACITY));
        this.draftLabel = makeLabel(formatMetres(this.first.distanceTo(this.hover)));
        this.draftLabel.style.opacity = '0.75';
        this.vp.overlay.appendChild(this.draftLabel);
      }
    }
    this.update();
    this.vp.requestRender();
  }

  private cancelDraft(): void {
    this.seq++;
    this.first = null;
    this.hover = null;
    this.pendingHover = null;
    this.redrawDraft();
  }

  private disposeMeasurement(m: Measurement): void {
    this.root.remove(m.group);
    disposeChildren(m.group);
    m.label.remove();
  }

  private emit(): void {
    this.vp.onChange({ enabled: this.enabled, pending: !!this.first, lengths: this.lengths });
  }
}

function marker(p: THREE.Vector3, opacity: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshBasicMaterial({ color: COLOR, depthTest: false, transparent: opacity < 1, opacity }),
  );
  m.position.copy(p);
  m.renderOrder = 1000;
  return m;
}

function segment(a: THREE.Vector3, b: THREE.Vector3, opacity: number): Line2 {
  const geometry = new LineGeometry();
  geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
  const line = new Line2(geometry, new LineMaterial({ color: COLOR, linewidth: LINE_WIDTH_PX, depthTest: false, transparent: opacity < 1, opacity }));
  line.computeLineDistances();
  line.renderOrder = 999;
  return line;
}

/** The viewer's existing toast pill, placed over the segment's midpoint. */
function makeLabel(text: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'toast glass';
  el.setAttribute('role', 'status');
  el.textContent = text;
  el.style.pointerEvents = 'none';
  el.style.zIndex = '3';
  return el;
}

const mid = new THREE.Vector3();
function placeLabel(el: HTMLElement, a: THREE.Vector3, b: THREE.Vector3, camera: THREE.Camera, w: number, h: number): void {
  mid.copy(a).add(b).multiplyScalar(0.5).project(camera);
  const visible = mid.z > -1 && mid.z < 1;
  el.style.visibility = visible ? 'visible' : 'hidden';
  if (!visible) return;
  el.style.left = `${((mid.x + 1) / 2) * w}px`;
  // the pill is centred horizontally by its own transform; lift it by half its height
  el.style.top = `${((1 - mid.y) / 2) * h - 18}px`;
}

function disposeChildren(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    const obj = child as THREE.Mesh | Line2;
    obj.geometry.dispose();
    (obj.material as THREE.Material).dispose();
  }
}
