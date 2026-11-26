import { useEffect, useMemo, useState } from 'react';

import type { Sample } from '../../content/samples';
import type { BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { track } from '../../growth/events';
import { buildHealthReport, type HealthInputs } from '../../growth/healthReport';
import { spatialSenseUrl, SPATIALSENSE_FREE_TRIAL } from '../../growth/links';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Icon, type IconName } from '../common/Icon';

/** Scene report: measured facts + advice that leads to SpatialSense. */
export function SceneReport({
  engine,
  info,
  load,
  motion,
  onClose,
}: {
  engine: BimViewerEngine;
  info: SceneInfo;
  load: LoadState;
  motion: HealthInputs['motion'];
  onClose: () => void;
}) {
  const report = useMemo(
    () => buildHealthReport({ info, load, motion, gpu: engine.gpu }),
    [engine, info, load, motion],
  );
  useEffect(() => {
    track('scene_health_report_viewed', { recommendations: report.recommendations.map((r) => r.id).join(',') || 'none', format: info.format });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <aside className="scene-report glass" aria-label="Scene report" data-testid="scene-report">
      <header>
        <h3>Scene report</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close scene report">
          <Icon name="close" />
        </button>
      </header>
      <dl className="kv">
        {report.facts.map((f) => (
          <div key={f.label} style={{ display: 'contents' }}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      {report.recommendations.length > 0 && (
        <>
          <h4 style={{ margin: '18px 0 0', fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-3)' }}>What would help</h4>
          <ul className="recs">
            {report.recommendations.map((r) => (
              <li key={r.id}>
                <b>{r.title}</b>
                <span>{r.detail}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="report-cta">
        <p>Want to get more out of your BIM models?</p>
        <a
          className="btn primary"
          href={spatialSenseUrl('health_report')}
          target="_blank"
          rel="noopener"
          onClick={() => track('upgrade_cta_clicked', { cta_id: 'explore_processing', placement: 'health_report' })}
          data-testid="report-cta"
        >
          Explore SpatialSense <Icon name="arrowRight" />
        </a>
      </div>
      <p style={{ color: 'var(--text-3)', fontSize: 11.5, margin: '12px 0 0' }}>Measured on this device and this file. Nothing here was sent anywhere.</p>
    </aside>
  );
}

const seenPrompts = new Set<string>();

/** Sample → product bridge: appears after ~20 s of active exploring, once per sample per session. */
export function UseCasePrompt({ sample, active, hidden = false, delayMs = 20000 }: { sample: Sample; active: boolean; hidden?: boolean; delayMs?: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!active || seenPrompts.has(sample.id)) return;
    const id = window.setTimeout(() => {
      seenPrompts.add(sample.id);
      setShow(true);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [active, sample.id, delayMs]);
  if (!show || hidden) return null;
  return (
    <div className="usecase glass" role="complementary" data-testid="usecase-prompt">
      <button className="icon-btn x" style={{ width: 30, height: 30 }} onClick={() => setShow(false)} aria-label="Dismiss">
        <Icon name="close" />
      </button>
      <b>{sample.useCase.headline}</b>
      <p>{sample.useCase.body}</p>
      <a
        className="btn primary"
        href={spatialSenseUrl('sample_prompt', undefined, { sample: sample.id })}
        target="_blank"
        rel="noopener"
        onClick={() => track('upgrade_cta_clicked', { cta_id: 'usecase', placement: 'sample_prompt', sample_id: sample.id })}
      >
        {sample.useCase.cta} <Icon name="arrowRight" />
      </a>
    </div>
  );
}

/**
 * Tools the SpatialSense unified viewer locks for IFC (IFC_DISTANCE_ONLY_XEOKIT_TOOLS): they are
 * shown so visitors know they exist, and open the gate card instead of doing anything here.
 */
export type ProTool = 'explorer' | '2d3d' | 'projection' | 'first-person' | 'spaces' | 'hide' | 'select' | 'marquee' | 'angle' | 'section';
export const PRO_TOOLS: { id: ProTool; icon: IconName; label: string; title: string; body: string }[] = [
  { id: 'explorer', icon: 'library', label: 'Model tree', title: 'Model tree (Explorer)', body: 'Browse the model by storey, class and element in SpatialSense.' },
  { id: '2d3d', icon: 'cube', label: '2D / 3D', title: '2D / 3D', body: 'Switch between a plan view and 3D in SpatialSense.' },
  { id: 'projection', icon: 'fit', label: 'Perspective', title: 'Perspective / Ortho', body: 'Switch between perspective and orthographic views in SpatialSense.' },
  { id: 'first-person', icon: 'mouse', label: 'First-person', title: 'First-person', body: 'Walk through the model at eye level in SpatialSense.' },
  { id: 'spaces', icon: 'building', label: 'IFC Spaces', title: 'IFC Spaces', body: 'Show the rooms and zones (IfcSpace) of the model in SpatialSense.' },
  { id: 'hide', icon: 'minus', label: 'Hide objects', title: 'Hide objects', body: 'Hide elements to see what is behind them in SpatialSense.' },
  { id: 'select', icon: 'focus', label: 'Select', title: 'Select objects', body: 'Select elements and read their IFC properties in SpatialSense.' },
  { id: 'marquee', icon: 'plus', label: 'Marquee select', title: 'Marquee select', body: 'Drag a box to select many elements at once in SpatialSense.' },
  { id: 'angle', icon: 'ruler', label: 'Angle', title: 'Angle measurement', body: 'Measure the angle between three points on the model in SpatialSense.' },
  { id: 'section', icon: 'compare', label: 'Section', title: 'Section / Slice', body: 'Cut sections through the model to see inside it in SpatialSense.' },
];

export function ProToolGate({ tool, onClose }: { tool: ProTool; onClose: () => void }) {
  const t = PRO_TOOLS.find((p) => p.id === tool)!;
  return (
    <div className="pro-gate glass" role="dialog" aria-label={t.title} data-testid="pro-gate">
      <b>{t.title}</b>
      <p>{t.body}</p>
      <div className="row">
        <a
          className="btn primary sm"
          href={spatialSenseUrl('pro_tool', SPATIALSENSE_FREE_TRIAL, { tool })}
          target="_blank"
          rel="noopener"
          onClick={() => track('upgrade_cta_clicked', { cta_id: `pro_${tool}`, placement: 'pro_tool', tool })}
        >
          Sign up for free today <Icon name="arrowRight" />
        </a>
        <button className="btn sm" onClick={onClose}>
          Not now
        </button>
      </div>
    </div>
  );
}

/** PNG export of the current view, with a tasteful optional attribution mark. */
export async function exportCapture(engine: BimViewerEngine, sceneName: string, watermark: boolean): Promise<void> {
  const frame = engine.captureFrame();
  const ctx = frame.getContext('2d')!;
  if (watermark) {
    const logo = await loadImage('/brand/spatialsense-logo.svg');
    const scale = frame.width / 1600;
    const h = Math.round(26 * Math.max(1, scale));
    const w = Math.round(h * 5.75);
    const pad = Math.round(22 * Math.max(1, scale));
    ctx.fillStyle = 'rgba(4,6,11,0.55)';
    const boxW = w + pad * 1.2;
    const boxH = h + pad * 0.9;
    roundRect(ctx, frame.width - boxW - pad, frame.height - boxH - pad, boxW, boxH, boxH / 2);
    ctx.fill();
    ctx.drawImage(logo, frame.width - w - pad * 1.6, frame.height - h - pad * 1.45, w, h);
  }
  const blob = await new Promise<Blob | null>((r) => frame.toBlob(r, 'image/png'));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${sceneName.replace(/\.[a-z0-9]+$/i, '') || 'scene'}-spatialsense.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  track('capture_exported', { watermark });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
