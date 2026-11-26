import * as THREE from 'three';

import type { NavTool } from '../../types/scene';
import { angleDelta, clamp, damp, decay, easeOutCubic } from './damping';
import { type OrbitPose, poseToPosition, type Vec3 } from './framing';

/** Shared smoothing constant (fraction of remaining motion kept per ms). 0.95 matches SuperSplat's feel. */
const DAMPING = 0.95;
const ROTATE_RAD_PER_PX = 0.0052;
const INERTIA_HALF_LIFE_MS = 110;
const PITCH_LIMIT = 1.53; // ~88°
const WHEEL_ZOOM = 0.0011;
const PINCH_ZOOM = 0.009;

const FLY_KEYS: Record<string, Vec3> = {
  KeyW: [0, 0, -1], ArrowUp: [0, 0, -1],
  KeyS: [0, 0, 1], ArrowDown: [0, 0, 1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0], KeyQ: [0, -1, 0],
};

interface Tween { from: OrbitPose; to: OrbitPose; start: number; duration: number }

type DragMode = NavTool | null;

/**
 * A damped orbit camera with inertia. Input only moves the *goal* pose; `update(dt)` eases the
 * current pose toward it with frame-rate-independent damping and applies it to the camera.
 * Runs entirely outside React.
 */
export class OrbitRig {
  tool: NavTool = 'orbit';
  minDistance = 0.01;
  maxDistance = 1e5;
  /** Called whenever input arrives, so the engine can wake its on-demand loop. */
  onInput: () => void = () => {};
  /** Called on double-click/double-tap with canvas-relative NDC. */
  onFocusRequest: (ndc: THREE.Vector2) => void = () => {};

  private current: OrbitPose = { target: [0, 0, 0], yaw: 0, pitch: 0.3, distance: 5 };
  private goal: OrbitPose = { target: [0, 0, 0], yaw: 0, pitch: 0.3, distance: 5 };
  private velocity = { yaw: 0, pitch: 0, panX: 0, panY: 0 };
  private tween: Tween | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragMode: DragMode = null;
  private lastMove = { t: 0, dx: 0, dy: 0 };
  private pinch: { dist: number; mid: { x: number; y: number } } | null = null;
  private keys = new Set<string>();
  private boost = false;
  private readonly disposers: Array<() => void> = [];
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpR = new THREE.Vector3();
  private readonly tmpU = new THREE.Vector3();
  private lastTap = 0;

  /** Slow auto-orbit (rad/s) until the user first interacts; 0 = off. */
  autoOrbit = 0;
  private interacted = false;
  /** True once the user has dragged, scrolled or used keys. */
  get hasInteracted(): boolean {
    return this.interacted;
  }

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly el: HTMLElement,
    opts: { wheel?: boolean; keyboard?: boolean } = {},
  ) {
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    el.style.touchAction = 'none';
    on('pointerdown', (e) => this.onPointerDown(e));
    on('pointermove', (e) => this.onPointerMove(e));
    on('pointerup', (e) => this.onPointerUp(e));
    on('pointercancel', (e) => this.onPointerUp(e));
    // showcase mode leaves the wheel to the page so scrolling past the hero keeps working
    if (opts.wheel !== false) on('wheel', (e) => this.onWheel(e), { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    on('dblclick', (e) => this.onFocusRequest(this.ndc(e.clientX, e.clientY)));
    const kd = (e: KeyboardEvent) => this.onKey(e, true);
    const ku = (e: KeyboardEvent) => this.onKey(e, false);
    const blur = () => this.keys.clear();
    if (opts.keyboard === false) return;
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    this.disposers.push(() => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
    });
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
    this.disposers.length = 0;
  }

  getPose(): OrbitPose {
    return clonePose(this.current);
  }

  getGoal(): OrbitPose {
    return clonePose(this.goal);
  }

  /** Jump (no animation) or glide to a pose. */
  setPose(pose: OrbitPose, animateMs = 0): void {
    this.velocity = { yaw: 0, pitch: 0, panX: 0, panY: 0 };
    const p = this.clampPose(clonePose(pose));
    if (animateMs <= 0) {
      this.tween = null;
      this.current = clonePose(p);
      this.goal = clonePose(p);
    } else {
      // unwrap yaw so the glide takes the short way round
      p.yaw = this.goal.yaw + angleDelta(this.goal.yaw, p.yaw);
      this.tween = { from: clonePose(this.goal), to: p, start: performance.now(), duration: animateMs };
    }
    this.onInput();
  }

  /** Glide the orbit centre to a point, optionally moving closer. */
  focusOn(point: Vec3, distance?: number): void {
    const to = clonePose(this.goal);
    to.target = [...point];
    if (distance != null) to.distance = distance;
    this.setPose(to, 520);
  }

  /** Step the camera by a fixed amount (dock buttons). */
  nudge(dYaw: number, dPitch: number, zoomFactor: number): void {
    const to = clonePose(this.tween ? this.tween.to : this.goal);
    to.yaw += dYaw;
    to.pitch += dPitch;
    to.distance *= zoomFactor;
    this.setPose(to, 420);
  }

  /** Advance smoothing; returns true while anything is still moving. */
  update(dtSeconds: number): boolean {
    const dt = Math.min(dtSeconds, 0.1);
    let moving = false;

    if (this.autoOrbit && !this.interacted && !this.tween) {
      this.goal.yaw += this.autoOrbit * dt;
      moving = true;
    }

    if (this.tween) {
      const t = (performance.now() - this.tween.start) / this.tween.duration;
      const e = easeOutCubic(t);
      const { from, to } = this.tween;
      this.goal = {
        target: [lerp(from.target[0], to.target[0], e), lerp(from.target[1], to.target[1], e), lerp(from.target[2], to.target[2], e)],
        yaw: lerp(from.yaw, to.yaw, e),
        pitch: lerp(from.pitch, to.pitch, e),
        distance: Math.exp(lerp(Math.log(from.distance), Math.log(to.distance), e)),
      };
      if (t >= 1) this.tween = null;
      moving = true;
    }

    // inertia after release
    const v = this.velocity;
    if (Math.abs(v.yaw) + Math.abs(v.pitch) > 1e-4) {
      this.goal.yaw += v.yaw * dt;
      this.goal.pitch = clamp(this.goal.pitch + v.pitch * dt, -PITCH_LIMIT, PITCH_LIMIT);
      v.yaw = decay(v.yaw, INERTIA_HALF_LIFE_MS, dt);
      v.pitch = decay(v.pitch, INERTIA_HALF_LIFE_MS, dt);
      moving = true;
    } else {
      v.yaw = v.pitch = 0;
    }
    if (Math.abs(v.panX) + Math.abs(v.panY) > 1e-3) {
      this.panByPixels(v.panX * dt, v.panY * dt);
      v.panX = decay(v.panX, INERTIA_HALF_LIFE_MS, dt);
      v.panY = decay(v.panY, INERTIA_HALF_LIFE_MS, dt);
      moving = true;
    } else {
      v.panX = v.panY = 0;
    }

    if (this.keys.size > 0) {
      this.flyStep(dt);
      moving = true;
    }

    // damped follow of goal
    const c = this.current;
    const g = this.goal;
    c.yaw = damp(c.yaw, g.yaw, DAMPING, dt);
    c.pitch = damp(c.pitch, g.pitch, DAMPING, dt);
    c.distance = Math.exp(damp(Math.log(c.distance), Math.log(g.distance), DAMPING, dt));
    for (let i = 0; i < 3; i++) c.target[i] = damp(c.target[i]!, g.target[i]!, DAMPING, dt);

    const diff =
      Math.abs(c.yaw - g.yaw) + Math.abs(c.pitch - g.pitch) + Math.abs(Math.log(c.distance / g.distance)) +
      (Math.abs(c.target[0] - g.target[0]) + Math.abs(c.target[1] - g.target[1]) + Math.abs(c.target[2] - g.target[2])) / c.distance;
    if (diff > 1e-5) moving = true;
    else if (!moving) {
      // snap the last fraction so we stop exactly and the loop can go idle
      this.current = clonePose(g);
    }

    this.apply();
    return moving || this.pointers.size > 0;
  }

  // ───────────────────────────── input ─────────────────────────────

  private onPointerDown(e: PointerEvent): void {
    this.interacted = true;
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.tween = null;
    this.velocity = { yaw: 0, pitch: 0, panX: 0, panY: 0 };
    if (e.pointerType === 'touch') {
      const now = performance.now();
      if (this.pointers.size === 1 && now - this.lastTap < 300) this.onFocusRequest(this.ndc(e.clientX, e.clientY));
      this.lastTap = now;
    }
    if (this.pointers.size === 2) {
      this.pinch = this.pinchState();
      this.dragMode = null;
    } else {
      this.dragMode =
        e.button === 2 || e.shiftKey ? 'pan' : e.button === 1 || e.altKey ? 'zoom' : this.tool;
    }
    this.lastMove = { t: performance.now(), dx: 0, dy: 0 };
    this.onInput();
  }

  private onPointerMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (this.pointers.size >= 2 && this.pinch) {
      const next = this.pinchState();
      if (next.dist > 0 && this.pinch.dist > 0) this.zoomBy(this.pinch.dist / next.dist);
      this.panByPixels(next.mid.x - this.pinch.mid.x, next.mid.y - this.pinch.mid.y);
      this.pinch = next;
      this.onInput();
      return;
    }
    this.applyDrag(this.dragMode, dx, dy);
    const now = performance.now();
    this.lastMove = { t: now, dx: dx / Math.max(1, now - this.lastMove.t), dy: dy / Math.max(1, now - this.lastMove.t) };
    this.lastMove.t = now;
    this.onInput();
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    this.el.releasePointerCapture?.(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) {
      // throw: carry the last pointer velocity (px/ms) into inertia if the release was recent
      if (performance.now() - this.lastMove.t < 60) {
        const pxPerS = { x: this.lastMove.dx * 1000, y: this.lastMove.dy * 1000 };
        if (this.dragMode === 'orbit') {
          this.velocity.yaw = -pxPerS.x * ROTATE_RAD_PER_PX * 0.5;
          this.velocity.pitch = pxPerS.y * ROTATE_RAD_PER_PX * 0.5;
        } else if (this.dragMode === 'pan') {
          this.velocity.panX = pxPerS.x * 0.5;
          this.velocity.panY = pxPerS.y * 0.5;
        }
      }
      this.dragMode = null;
    }
    this.onInput();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.tween = null;
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dy = clamp(e.deltaY * scale, -400, 400);
    // macOS trackpad pinch arrives as wheel + synthetic ctrlKey: finer, proportional zoom
    const factor = Math.exp(dy * (e.ctrlKey ? PINCH_ZOOM : WHEEL_ZOOM));
    this.zoomTowardCursor(factor, this.ndc(e.clientX, e.clientY));
    this.onInput();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    this.boost = e.shiftKey;
    if (!(e.code in FLY_KEYS)) return;
    if (down) {
      if (e.metaKey || e.ctrlKey) return;
      this.keys.add(e.code);
      e.preventDefault();
      this.tween = null;
      this.onInput();
    } else {
      this.keys.delete(e.code);
    }
  }

  // ───────────────────────────── motion ─────────────────────────────

  private applyDrag(mode: DragMode, dx: number, dy: number): void {
    if (mode === 'orbit') {
      this.goal.yaw -= dx * ROTATE_RAD_PER_PX;
      this.goal.pitch = clamp(this.goal.pitch + dy * ROTATE_RAD_PER_PX, -PITCH_LIMIT, PITCH_LIMIT);
    } else if (mode === 'pan') {
      this.panByPixels(dx, dy);
    } else if (mode === 'zoom') {
      this.zoomBy(Math.exp(dy * 0.006));
    }
  }

  private zoomBy(factor: number): void {
    this.goal.distance = clamp(this.goal.distance * factor, this.minDistance, this.maxDistance);
  }

  /** Dolly while sliding the orbit centre toward the point under the cursor. */
  private zoomTowardCursor(factor: number, ndc: THREE.Vector2): void {
    const before = this.goal.distance;
    this.zoomBy(factor);
    const applied = this.goal.distance / before;
    if (Math.abs(applied - 1) < 1e-6) return;
    // point under the cursor on the plane through the goal target, facing the camera
    const halfH = Math.tan((this.camera.fov * Math.PI) / 360) * before;
    const halfW = halfH * this.camera.aspect;
    this.basis(this.goal);
    const shift = 1 - applied;
    for (let i = 0; i < 3; i++) {
      const offset = this.tmpR.getComponent(i) * ndc.x * halfW + this.tmpU.getComponent(i) * ndc.y * halfH;
      this.goal.target[i] = this.goal.target[i]! + offset * shift;
    }
  }

  private panByPixels(dx: number, dy: number): void {
    const h = Math.max(1, this.el.clientHeight);
    const worldPerPx = (2 * this.goal.distance * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    this.basis(this.goal);
    for (let i = 0; i < 3; i++) {
      this.goal.target[i] = this.goal.target[i]! - this.tmpR.getComponent(i) * dx * worldPerPx + this.tmpU.getComponent(i) * dy * worldPerPx;
    }
  }

  private flyStep(dt: number): void {
    const speed = Math.max(0.05, this.goal.distance) * (this.boost ? 2.6 : 0.9) * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.goal.yaw), 0, -Math.cos(this.goal.yaw));
    const right = new THREE.Vector3(Math.cos(this.goal.yaw), 0, -Math.sin(this.goal.yaw));
    const move = new THREE.Vector3();
    for (const code of this.keys) {
      const k = FLY_KEYS[code];
      if (!k) continue;
      move.addScaledVector(right, k[0]).addScaledVector(fwd, -k[2]);
      move.y += k[1];
    }
    if (move.lengthSq() < 1e-9) return;
    move.normalize().multiplyScalar(speed);
    for (let i = 0; i < 3; i++) this.goal.target[i] = this.goal.target[i]! + move.getComponent(i);
  }

  /** Camera right/up vectors for a pose (into tmpR / tmpU). */
  private basis(p: OrbitPose): void {
    const pos = poseToPosition(p);
    this.tmpV.set(p.target[0] - pos[0], p.target[1] - pos[1], p.target[2] - pos[2]).normalize();
    this.tmpR.crossVectors(this.tmpV, new THREE.Vector3(0, 1, 0)).normalize();
    this.tmpU.crossVectors(this.tmpR, this.tmpV).normalize();
  }

  private apply(): void {
    const pos = poseToPosition(this.current);
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(this.current.target[0], this.current.target[1], this.current.target[2]);
    this.camera.updateMatrixWorld();
  }

  private clampPose(p: OrbitPose): OrbitPose {
    p.pitch = clamp(p.pitch, -PITCH_LIMIT, PITCH_LIMIT);
    p.distance = clamp(p.distance, this.minDistance, this.maxDistance);
    return p;
  }

  private pinchState() {
    const pts = [...this.pointers.values()];
    const a = pts[0]!;
    const b = pts[1] ?? a;
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const r = this.el.getBoundingClientRect();
    return new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clonePose(p: OrbitPose): OrbitPose {
  return { target: [p.target[0], p.target[1], p.target[2]], yaw: p.yaw, pitch: p.pitch, distance: p.distance };
}
