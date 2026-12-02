import { useEffect, useRef } from 'react';

/**
 * The home hero's subject: a slowly turning sphere drawn on a 2D canvas, ported from the
 * SpatialSense Splat Viewer's hero field (same size, place, palette, intro, idle motion, pointer
 * parallax, shading, reduced-motion and visibility handling). Where the Splat Viewer draws soft
 * splat dots, this one draws BIM pieces: small wireframe boxes (element bounding boxes) and edge
 * segments (beams and columns) laid on the sphere, each over a faint glow, so the soft feel stays.
 */

/** Breathing room between the subject and the text above / actions below, px. */
const BAND_GAP = 20;
/** Intro: pieces gather from a scattered cloud onto the sphere over this long. */
const INTRO_MS = 2200;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Light direction for the shading (unit vector). */
const LIGHT = (() => {
  const v = [-0.45, 0.55, 0.7];
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((x) => x / l) as [number, number, number];
})();
/** Brand blue, blue, cyan, violet, pale blue, amber (the Splat Viewer's palette). */
const PALETTE: [number, number, number][] = [
  [48, 100, 255],
  [75, 120, 255],
  [90, 200, 255],
  [139, 92, 255],
  [190, 210, 255],
  [255, 179, 90],
];
/** Opacity is drawn in this many steps, so edges batch into one path per colour and step. */
const ALPHA_STEPS = 6;
/** Camera distance for the perspective (sphere radius 1). */
const CAMERA = 3.2;

/** Top of `el` relative to `root`, by layout (transforms excluded). */
export function offsetWithin(el: HTMLElement, root: HTMLElement): number {
  let y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== root) {
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return y;
}

/** The free band between the subline and the buttons, in px from the hero's top. */
function freeBand(hero: HTMLElement): [number, number] {
  const above = hero.querySelector<HTMLElement>('.hero3-sub') ?? hero.querySelector<HTMLElement>('h1');
  const below = hero.querySelector<HTMLElement>('.hero3-ctas');
  const h = hero.offsetHeight;
  if (!above || !below) return [h * 0.35, h * 0.85];
  const top = offsetWithin(above, hero) + above.offsetHeight + BAND_GAP;
  const bottom = offsetWithin(below, hero) - BAND_GAP;
  return bottom - top > 80 ? [top, bottom] : [h * 0.35, h * 0.85];
}

/** A soft round glow in one palette colour, drawn behind each piece. */
function glowSprite([r, g, b]: [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.25, `rgba(${r},${g},${b},0.78)`);
  grad.addColorStop(0.5, `rgba(${r},${g},${b},0.32)`);
  grad.addColorStop(0.75, `rgba(${r},${g},${b},0.07)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return c;
}

type Vec = [number, number, number];

interface Piece {
  /** Resting position on the sphere. */
  x: number;
  y: number;
  z: number;
  /** Start of the intro, out in a scattered cloud. */
  sx: number;
  sy: number;
  sz: number;
  /** Surface frame at the resting position: east, north, outward normal. */
  east: Vec;
  north: Vec;
  normal: Vec;
  kind: 'box' | 'beam' | 'column';
  /** Half-extents along east / north / normal, in sphere radii. */
  a: number;
  b: number;
  c: number;
  size: number;
  color: number;
  delay: number;
  phase: number;
}

/** Pieces on a Fibonacci sphere, coloured in smooth patches like the Splat Viewer's dots. */
function makePieces(count: number): Piece[] {
  const out: Piece[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const yy = 1 - (i / (count - 1)) * 2;
    const ring = Math.sqrt(1 - yy * yy);
    const theta = golden * i + (Math.random() - 0.5) * 0.25;
    const r = 0.93 + Math.random() * 0.07;
    const x = Math.cos(theta) * ring * r;
    const z = Math.sin(theta) * ring * r;
    const y = yy * r;
    const v = Math.sin(3.1 * x + 1.3) * Math.sin(2.7 * y + 0.4) + Math.sin(4.3 * z - 0.7) * 0.6;
    let color = v > 0.55 ? 2 : v > 0.1 ? 1 : v > -0.45 ? 0 : 3;
    if (Math.random() < 0.06) color = 5;
    else if (Math.random() < 0.08) color = 4;
    const az = Math.random() * Math.PI * 2;
    const pol = Math.acos(Math.random() * 2 - 1);
    const spread = 1.8 + Math.random() * 1.6;
    // surface frame: east follows the latitude lines, north the meridians, like a building grid
    const len = Math.hypot(x, y, z) || 1;
    const normal: Vec = [x / len, y / len, z / len];
    let east: Vec = [-normal[2], 0, normal[0]];
    const el = Math.hypot(east[0], east[2]);
    east = el < 1e-4 ? [1, 0, 0] : [east[0] / el, 0, east[2] / el];
    const north: Vec = [
      normal[1] * east[2] - normal[2] * east[1],
      normal[2] * east[0] - normal[0] * east[2],
      normal[0] * east[1] - normal[1] * east[0],
    ];
    const size = 0.022 + Math.random() * 0.026;
    const roll = Math.random();
    const kind: Piece['kind'] = roll < 0.64 ? 'box' : roll < 0.84 ? 'beam' : 'column';
    // element-like proportions: slabs and walls are flat, beams and columns are long
    const flat = Math.random() < 0.5;
    out.push({
      x,
      y,
      z,
      sx: Math.sin(pol) * Math.cos(az) * spread,
      sy: Math.cos(pol) * spread,
      sz: Math.sin(pol) * Math.sin(az) * spread,
      east,
      north,
      normal,
      kind,
      a: kind === 'box' ? size * (flat ? 1.3 : 0.7) : kind === 'beam' ? size * 2.4 : size * 0.15,
      b: kind === 'box' ? size * (flat ? 0.7 : 1.2) : kind === 'beam' ? size * 0.15 : size * 2.2,
      c: kind === 'box' ? size * (flat ? 0.35 : 0.6) : 0,
      size,
      color,
      delay: Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
    });
  }
  return out;
}

/** Box edges as pairs of corner indexes (corner bit 1 = +east, 2 = +north, 4 = +normal). */
const BOX_EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

export function HeroField({ onReady }: { onReady?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useEffect(() => {
    const canvas = ref.current;
    const hero = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !hero || !ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lowEnd = window.innerWidth < 760 || (navigator.hardwareConcurrency ?? 8) <= 4;
    let pieces = makePieces(lowEnd ? 300 : 480);
    const sprites = PALETTE.map(glowSprite);
    const rgb = PALETTE.map(([r, g, b]) => `${r},${g},${b}`);

    let dpr = 1;
    let width = 0;
    let height = 0;
    let cx = 0;
    let cy = 0;
    let radius = 100;
    const layout = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = hero.clientWidth;
      height = hero.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const [top, bottom] = freeBand(hero);
      cx = width / 2;
      cy = (top + bottom) / 2;
      radius = Math.max(60, Math.min((bottom - top) * 0.5, width * 0.38));
    };
    layout();

    // pointer parallax: the sphere leans a little toward the pointer
    let px = 0;
    let py = 0;
    let lx = 0;
    let ly = 0;
    const onPointer = (e: PointerEvent) => {
      const r = hero.getBoundingClientRect();
      if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY) || !r.width || !r.height) return;
      px = ((e.clientX - r.left) / r.width - 0.5) * 2;
      py = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };

    const start = performance.now();
    let last = start;
    let yawBase = 0.6;
    let frames = 0;
    let slowFrames = 0;
    let thinned = lowEnd;
    // one path per (colour, opacity step), reused every frame
    const paths: Path2D[] = new Array(PALETTE.length * ALPHA_STEPS);
    const corner: [number, number][] = Array.from({ length: 8 }, () => [0, 0]);

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const intro = reduce ? 1 : Math.min(1, (now - start) / INTRO_MS);
      yawBase += dt * 0.12;
      lx += (px - lx) * Math.min(1, dt * 2.5);
      ly += (py - ly) * Math.min(1, dt * 2.5);
      const yaw = yawBase + lx * 0.35;
      const pitch = -0.32 + ly * 0.18;
      const cyw = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const t = now / 1000;
      const rot = (v: Vec | [number, number, number]): Vec => {
        const x1 = v[0] * cyw + v[2] * syw;
        const z1 = -v[0] * syw + v[2] * cyw;
        return [x1, v[1] * cp - z1 * sp, v[1] * sp + z1 * cp];
      };
      const project = (x: number, y: number, z: number, out: [number, number]) => {
        const k = CAMERA / (CAMERA - z);
        out[0] = (cx + x * radius * k) * dpr;
        out[1] = (cy - y * radius * k) * dpr;
      };

      for (let i = 0; i < paths.length; i++) paths[i] = new Path2D();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'lighter';

      for (const p of pieces) {
        const g = reduce ? 1 : easeOut(Math.max(0, Math.min(1, (intro - p.delay) / (1 - p.delay))));
        const breathe = 1 + Math.sin(t * 0.8 + p.phase) * 0.012;
        const [x, y, z] = rot([p.sx + (p.x * breathe - p.sx) * g, p.sy + (p.y * breathe - p.sy) * g, p.sz + (p.z * breathe - p.sz) * g]);
        const len = Math.hypot(x, y, z) || 1;
        const facing = z / len;
        const lit = Math.max(0, (x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2]) / len);
        const rim = (1 - Math.abs(facing)) ** 3 * 0.5;
        const back = facing >= 0 ? 1 : 0.22;
        const alpha = Math.min(1, (0.25 + lit * 0.75 + rim) * back * (0.15 + 0.85 * g));
        if (alpha < 0.02) continue;
        const grow = 1 + (1 - g) * 1.8;
        const k = CAMERA / (CAMERA - z);

        // the soft glow of the Splat Viewer's dots (same size), under the piece's edges
        const glow = (p.size * 1.2 + 0.05) * radius * k * grow * dpr;
        ctx.globalAlpha = alpha * 0.3;
        ctx.drawImage(sprites[p.color]!, (cx + x * radius * k) * dpr - glow, (cy - y * radius * k) * dpr - glow, glow * 2, glow * 2);

        const e = rot(p.east);
        const n = rot(p.north);
        const o = rot(p.normal);
        const a = p.a * grow;
        const b = p.b * grow;
        const c = p.c * grow;
        // edges skip most of the rim boost (pieces crowd at the limb) and fade further on the
        // far side, so the near face reads first and the sphere stays calm
        const edgeAlpha = Math.max(0, alpha - rim * back * 0.7) * (facing >= 0 ? 1 : 0.55);
        const path = paths[p.color * ALPHA_STEPS + Math.min(ALPHA_STEPS - 1, Math.round(edgeAlpha * (ALPHA_STEPS - 1)))]!;
        if (p.kind === 'box') {
          for (let q = 0; q < 8; q++) {
            const se = q & 1 ? a : -a;
            const sn = q & 2 ? b : -b;
            const so = q & 4 ? c : -c;
            project(x + e[0] * se + n[0] * sn + o[0] * so, y + e[1] * se + n[1] * sn + o[1] * so, z + e[2] * se + n[2] * sn + o[2] * so, corner[q]!);
          }
          for (let q = 0; q < BOX_EDGES.length; q += 2) {
            const p0 = corner[BOX_EDGES[q]!]!;
            const p1 = corner[BOX_EDGES[q + 1]!]!;
            path.moveTo(p0[0], p0[1]);
            path.lineTo(p1[0], p1[1]);
          }
        } else {
          // a beam runs east-west, a column north-south: one line with short end ticks
          const [d, w] = p.kind === 'beam' ? [e, n] : [n, e];
          const l = Math.max(a, b);
          const tick = p.size * 0.35 * grow;
          project(x - d[0] * l, y - d[1] * l, z - d[2] * l, corner[0]!);
          project(x + d[0] * l, y + d[1] * l, z + d[2] * l, corner[1]!);
          path.moveTo(corner[0]![0], corner[0]![1]);
          path.lineTo(corner[1]![0], corner[1]![1]);
          for (const s of [-1, 1]) {
            project(x + d[0] * l * s - w[0] * tick, y + d[1] * l * s - w[1] * tick, z + d[2] * l * s - w[2] * tick, corner[2]!);
            project(x + d[0] * l * s + w[0] * tick, y + d[1] * l * s + w[1] * tick, z + d[2] * l * s + w[2] * tick, corner[3]!);
            path.moveTo(corner[2]![0], corner[2]![1]);
            path.lineTo(corner[3]![0], corner[3]![1]);
          }
        }
      }

      // edges: a wide, faint pass for the glow, then a fine bright one
      ctx.lineCap = 'round';
      for (let i = 0; i < paths.length; i++) {
        const step = (i % ALPHA_STEPS) / (ALPHA_STEPS - 1);
        if (step <= 0) continue;
        const color = rgb[Math.floor(i / ALPHA_STEPS)]!;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 4 * dpr;
        ctx.strokeStyle = `rgba(${color},${(step * 0.08).toFixed(3)})`;
        ctx.stroke(paths[i]!);
        ctx.lineWidth = 1 * dpr;
        ctx.strokeStyle = `rgba(${color},${(step * 0.32).toFixed(3)})`;
        ctx.stroke(paths[i]!);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      frames++;
      if (frames === 2) readyRef.current?.();
      // a slow device gets half the pieces rather than a stuttering hero
      if (!thinned && frames > 20 && dt > 0.028 && ++slowFrames > 30) {
        thinned = true;
        pieces = pieces.filter((_, i) => i % 2 === 0);
      }
    };

    // runs only while the hero is on screen, the tab is visible and motion is allowed
    let raf = 0;
    let onScreen = true;
    let paused = false;
    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const update = () => {
      const run = onScreen && document.visibilityState === 'visible' && !reduce;
      if (run && paused) {
        paused = false;
        last = performance.now();
        raf = requestAnimationFrame(loop);
      } else if (!run && !paused) {
        paused = true;
        cancelAnimationFrame(raf);
      }
    };
    if (reduce) {
      // reduced motion: one still frame (two, so onReady fires), redrawn only on resize
      paused = true;
      draw(start);
      draw(start);
    } else {
      raf = requestAnimationFrame(loop);
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = !!entry?.isIntersecting;
        update();
      },
      { threshold: 0.01 },
    );
    io.observe(hero);
    const ro = new ResizeObserver(() => {
      layout();
      if (paused) draw(performance.now());
    });
    ro.observe(hero);
    void document.fonts?.ready.then(() => {
      layout();
      if (paused) draw(performance.now());
    });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pointermove', onPointer, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pointermove', onPointer);
    };
  }, []);

  return <canvas ref={ref} className="hero3-field" aria-hidden="true" data-testid="hero-field" />;
}
