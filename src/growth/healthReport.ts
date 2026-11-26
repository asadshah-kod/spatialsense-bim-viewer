import type { FrameStatsSnapshot, GpuInfo, LoadState, SceneInfo } from '../types/scene';

/**
 * Scene Health Report: only facts the viewer measured, plus qualitative recommendations
 * derived from them. No predicted speed-ups, no invented scores.
 */
export interface HealthFact {
  label: string;
  value: string;
}

export interface HealthRecommendation {
  id: 'convert-rad' | 'keep-sh' | 'floaters' | 'large-browser-lod';
  title: string;
  detail: string;
}

export interface HealthReport {
  facts: HealthFact[];
  recommendations: HealthRecommendation[];
}

export interface HealthInputs {
  info: SceneInfo;
  load: LoadState;
  /** Frame stats captured during the visitor's last continuous interaction, if any. */
  motion: { fps: number; width: number; height: number } | null;
  gpu: Pick<GpuInfo, 'renderer'>;
  /** Estimated share of splats hidden by the floater filter (from the sample), if active. */
  hiddenFloaterFraction: number | null;
  /** True when a fast preview was shown first and later replaced by the full scene. */
  upgradedFromPreview?: boolean;
}

const fmtCount = (n: number) => n.toLocaleString('en-US');
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
const fmtMB = (b: number) => `${(b / 1048576).toFixed(b < 10 * 1048576 ? 1 : 0)} MB`;

/** Short GPU name for display: "Apple M3" from an ANGLE renderer string. */
export function shortGpu(renderer: string): string {
  const m = /ANGLE \([^,]+, (?:ANGLE Metal Renderer: )?([^,]+?)(?: Direct3D| \(0x|,|\))/.exec(renderer);
  return (m?.[1] ?? renderer).replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function buildHealthReport({ info, load, motion, gpu, hiddenFloaterFraction, upgradedFromPreview = false }: HealthInputs): HealthReport {
  const facts: HealthFact[] = [];
  if (info.totalSplats) facts.push({ label: 'Splats', value: fmtCount(info.totalSplats) });
  if (info.sizeBytes) facts.push({ label: 'File size', value: fmtMB(info.sizeBytes) });
  facts.push({ label: 'Format', value: info.formatLabel });
  if (info.shDegree != null) {
    facts.push({ label: 'Colour', value: info.shDegree === 0 ? 'Base colour only' : `View-dependent (SH degree ${info.shDegree})` });
  }
  facts.push({
    label: 'Detail levels',
    value: info.lodMode === 'paged' ? 'Streamed (RAD)' : info.lodMode === 'built-in-browser' ? 'Built in your browser' : 'Single level',
  });
  if (load.firstLightMs != null) facts.push({ label: upgradedFromPreview ? 'Preview on screen' : 'First splats on screen', value: fmtMs(load.firstLightMs) });
  if (upgradedFromPreview && load.readyMs != null) facts.push({ label: 'Full detail ready', value: fmtMs(load.readyMs) });
  if (motion) facts.push({ label: 'While moving', value: `${Math.round(motion.fps)} fps at ${motion.width}×${motion.height} on ${shortGpu(gpu.renderer)}` });
  if (hiddenFloaterFraction != null && hiddenFloaterFraction > 0.001) {
    facts.push({ label: 'Floaters hidden', value: `≈${(hiddenFloaterFraction * 100).toFixed(1)}% of splats (estimated from a sample)` });
  }

  const recommendations: HealthRecommendation[] = [];
  if (info.lodMode === 'built-in-browser') {
    recommendations.push({
      id: info.totalSplats && info.totalSplats > 3e6 ? 'large-browser-lod' : 'convert-rad',
      title: 'Convert to RAD for instant streaming',
      detail: upgradedFromPreview
        ? `Your browser had to download the whole file and build its detail levels before full detail appeared${load.readyMs ? ` (${fmtMs(load.readyMs)})` : ''}. A pre-built level-of-detail RAD file streams the coarse scene first and refines as you look around.`
        : `Your browser built the detail levels for this scene${load.firstLightMs ? ` before it appeared (${fmtMs(load.firstLightMs)})` : ''}. A pre-built level-of-detail RAD file shows the coarse scene first and refines as you look around.`,
    });
  }
  if (info.format === 'splat') {
    recommendations.push({
      id: 'keep-sh',
      title: 'Keep view-dependent colour',
      detail: 'The .splat format stores base colour only, so reflections and highlights on glass, steel and water are lost. Exporting from the source PLY (or SPZ) keeps them.',
    });
  }
  if (hiddenFloaterFraction != null && hiddenFloaterFraction > 0.02) {
    recommendations.push({
      id: 'floaters',
      title: 'Clean up floaters at the source',
      detail: 'This capture has a noticeable shell of large stray splats (sky, haze). Hiding them in the viewer helps; removing them during processing makes the scene cleaner and lighter everywhere.',
    });
  }
  return { facts, recommendations };
}

/** Snapshot helper: turn live stats into the motion fact, only if the visitor actually moved. */
export function motionFromStats(s: FrameStatsSnapshot | null): HealthInputs['motion'] {
  if (!s || s.frameIntervalMs == null || s.frameIntervalMs <= 0) return null;
  return { fps: Math.min(1000 / s.frameIntervalMs, 240), width: s.drawingBuffer.width, height: s.drawingBuffer.height };
}
