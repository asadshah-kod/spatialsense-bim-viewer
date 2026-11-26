import { schemaLabel } from '../engine/loaders/formats';
import type { FrameStatsSnapshot, GpuInfo, LoadState, SceneInfo } from '../types/scene';

/**
 * Scene report: only facts the viewer measured, plus advice derived from them that leads to
 * SpatialSense truthfully. No predicted speed-ups, no invented scores.
 */
export interface HealthFact {
  label: string;
  value: string;
}

export interface HealthRecommendation {
  id: 'server-conversion' | 'reality-overlay' | 'issues-progress';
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
}

/** Conversion this long, or a file this big (a 42 MB IFC took 7 s to convert in Chrome here), is worth converting once. */
const SLOW_CONVERSION_MS = 10_000;
const LARGE_IFC_BYTES = 25 * 1048576;

const fmtCount = (n: number) => n.toLocaleString('en-US');
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
const fmtMB = (b: number) => `${(b / 1048576).toFixed(b < 10 * 1048576 ? 1 : 0)} MB`;

/** Short GPU name for display: "Apple M3" from an ANGLE renderer string. */
export function shortGpu(renderer: string): string {
  const m = /ANGLE \([^,]+, (?:ANGLE Metal Renderer: )?([^,]+?)(?: Direct3D| \(0x|,|\))/.exec(renderer);
  return (m?.[1] ?? renderer).replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function buildHealthReport({ info, load, motion, gpu }: HealthInputs): HealthReport {
  const facts: HealthFact[] = [];
  if (info.sizeBytes) facts.push({ label: 'File size', value: fmtMB(info.sizeBytes) });
  if (info.schema) facts.push({ label: 'IFC schema', value: schemaLabel(info.schema) });
  if (info.elementCount != null) facts.push({ label: 'Elements', value: fmtCount(info.elementCount) });
  if (info.storeys != null) facts.push({ label: 'Storeys', value: fmtCount(info.storeys) });
  if (info.categories != null) facts.push({ label: 'Categories', value: fmtCount(info.categories) });
  if (info.conversionMs != null) {
    facts.push({ label: info.prebuilt ? 'Conversion (at build)' : 'Conversion in your browser', value: fmtMs(info.conversionMs) });
  }
  if (load.firstLightMs != null) facts.push({ label: 'First frame on screen', value: fmtMs(load.firstLightMs) });
  if (motion) facts.push({ label: 'While moving', value: `${Math.round(motion.fps)} fps at ${motion.width}×${motion.height} on ${shortGpu(gpu.renderer)}` });

  const recommendations: HealthRecommendation[] = [];
  const slow = !info.prebuilt && info.conversionMs != null && info.conversionMs >= SLOW_CONVERSION_MS;
  if (slow || (info.sizeBytes ?? 0) >= LARGE_IFC_BYTES) {
    recommendations.push({
      id: 'server-conversion',
      title: 'Convert once, open instantly',
      detail: slow
        ? `Your browser spent ${fmtMs(info.conversionMs!)} converting this IFC, and does it again every time it opens. SpatialSense converts large IFCs once on the server and streams them to everyone on the project.`
        : 'Large IFCs take time and memory to convert in a browser on every open. SpatialSense converts them once on the server and streams them to everyone on the project.',
    });
  }
  recommendations.push({
    id: 'reality-overlay',
    title: 'Compare the design with the site',
    detail: 'SpatialSense overlays IFC models on drone and laser captures of the site, so you can check what was built against what was designed.',
  });
  recommendations.push({
    id: 'issues-progress',
    title: 'Track issues and progress on the model',
    detail: 'In SpatialSense your team raises issues and tracks progress against the programme, with the model and site captures in one place.',
  });
  return { facts, recommendations };
}

/** Snapshot helper: turn live stats into the motion fact, only if the visitor actually moved. */
export function motionFromStats(s: FrameStatsSnapshot | null): HealthInputs['motion'] {
  if (!s || s.frameIntervalMs == null || s.frameIntervalMs <= 0) return null;
  return { fps: Math.min(1000 / s.frameIntervalMs, 240), width: s.drawingBuffer.width, height: s.drawingBuffer.height };
}
