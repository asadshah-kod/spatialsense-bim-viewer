import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Sample } from '../../content/samples';
import { SplatStudioEngine } from '../../engine/spark/SplatStudioEngine';

/** Breathing room between the subject and the text above / actions below, px. */
const BAND_GAP = 20;

/**
 * The free band between the hero's subline and its actions, as fractions of the stage height.
 * The live scene and its placeholder are both fitted inside it, so neither can cover the text.
 */
function measureBand(stage: HTMLElement): [number, number] | null {
  const hero = stage.parentElement;
  const above = hero?.querySelector<HTMLElement>('.hero3-sub') ?? hero?.querySelector<HTMLElement>('h1');
  const below = hero?.querySelector<HTMLElement>('.hero3-ctas');
  if (!hero || !above || !below) return null;
  const h = stage.offsetHeight;
  if (h < 50) return null;
  // layout offsets, not client rects: they ignore the intro transform on the headline
  const top = (offsetWithin(above, hero) + above.offsetHeight + BAND_GAP) / h;
  const bottom = (offsetWithin(below, hero) - BAND_GAP) / h;
  return bottom - top > 0.12 ? [top, bottom] : null;
}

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

/** Load the full scene in the hero only when it's small; otherwise stream its preview. */
const HERO_MAX_BYTES = 20 * 1024 * 1024;

/**
 * The hero subject: a live, slowly turning splat (drag to look around) over a real poster
 * render of the same scene. Wheel and keys stay with the page; paused off-screen. Phones,
 * reduced motion and data-saver get the poster only.
 */
export function HeroScene({ sample, onLive, onModeKnown }: { sample: Sample; onLive?: (live: boolean) => void; onModeKnown?: (liveEnabled: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SplatStudioEngine | null>(null);
  const [live, setLive] = useState(false);
  const [band, setBand] = useState<[number, number] | null>(null);
  const source = sample.preview ?? ((sample.source.sizeBytes ?? Infinity) <= HERO_MAX_BYTES ? sample.source : null);
  const [enabled] = useState(() => {
    const coarse = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    return !coarse && !reduce && !saveData && !!source;
  });

  useEffect(() => onModeKnown?.(enabled), [enabled, onModeKnown]);

  useEffect(() => {
    if (!enabled || !host.current || !source) return;
    const engine = new SplatStudioEngine(host.current, { mode: 'showcase' });
    engineRef.current = engine;
    const b = measureBand(host.current);
    if (b) engine.setFrameBand(b[0], b[1]);
    engine.setQuality('quality');
    const off = engine.on('load', ({ load }) => {
      const isLive = load.phase === 'refining' || load.phase === 'ready';
      setLive(isLive);
      onLive?.(isLive);
    });
    void engine.loadScene(source, { upright: sample.upright ?? true });
    const io = new IntersectionObserver(([e]) => engine.setPaused(!e!.isIntersecting), { threshold: 0.01 });
    io.observe(host.current);
    if (import.meta.env.DEV) (window as unknown as { __heroEngine?: SplatStudioEngine }).__heroEngine = engine;
    return () => {
      io.disconnect();
      off();
      engineRef.current = null;
      engine.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, sample.id]);

  // keep the band in sync with the real layout (font load, resize, text wrapping)
  useLayoutEffect(() => {
    const stage = host.current;
    if (!stage) return;
    const update = () => {
      const b = measureBand(stage);
      if (!b) return;
      setBand((prev) => (prev && Math.abs(prev[0] - b[0]) < 0.004 && Math.abs(prev[1] - b[1]) < 0.004 ? prev : b));
      engineRef.current?.setFrameBand(b[0], b[1]);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    const sub = stage.parentElement?.querySelector('.hero3-top');
    if (sub) ro.observe(sub);
    void document.fonts?.ready.then(update);
    return () => ro.disconnect();
  }, []);

  const posterStyle = band ? ({ '--band-top': `${band[0] * 100}%`, '--band-h': `${(band[1] - band[0]) * 100}%` } as React.CSSProperties) : undefined;

  return (
    <>
      <div ref={host} className={`hero3-stage${live ? ' live' : ''}`} aria-label={`Interactive 3D scene: ${sample.title}. Drag to look around.`} data-testid="hero-scene" />
      <img className={`hero3-poster${live ? ' gone' : ''}${band ? ' banded' : ''}${enabled ? '' : ' still'}`} style={posterStyle} src={sample.poster} alt="" aria-hidden="true" {...{ fetchpriority: 'high' }} />
    </>
  );
}
