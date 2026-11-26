import { useEffect, useMemo, useState } from 'react';

import type { Sample } from '../../content/samples';
import type { SplatStudioEngine } from '../../engine/spark/SplatStudioEngine';
import { track } from '../../growth/events';
import { buildHealthReport, type HealthInputs } from '../../growth/healthReport';
import { spatialSenseUrl } from '../../growth/links';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Icon, type IconName } from '../common/Icon';

/** Scene Health Report: measured facts + qualitative advice → SpatialSense Processing. */
export function SceneReport({
  engine,
  info,
  load,
  motion,
  onClose,
}: {
  engine: SplatStudioEngine;
  info: SceneInfo;
  load: LoadState;
  motion: HealthInputs['motion'];
  onClose: () => void;
}) {
  const report = useMemo(
    () => buildHealthReport({ info, load, motion, gpu: engine.gpu, hiddenFloaterFraction: engine.hiddenFloaterFraction, upgradedFromPreview: engine.upgradedFromPreview }),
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
        <p>Want to get more out of your 3D captures?</p>
        <a
          className="btn primary"
          href={spatialSenseUrl('health_report')}
          target="_blank"
          rel="noopener"
          onClick={() => track('upgrade_cta_clicked', { cta_id: 'explore_processing', placement: 'health_report' })}
          data-testid="report-cta"
        >
          Explore SpatialSense Processing <Icon name="arrowRight" />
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

export type ProTool = 'share' | 'compare' | 'bim' | 'measure';
export const PRO_TOOLS: { id: ProTool; icon: IconName; label: string; title: string; body: string }[] = [
  { id: 'share', icon: 'share', label: 'Share', title: 'Share this scene with your team', body: 'In SpatialSense, send a link stakeholders can open on any device, with access control and comments.' },
  { id: 'compare', icon: 'compare', label: 'Compare', title: 'Compare site conditions over time', body: 'SpatialSense lines up captures from different visits so you can see exactly what changed.' },
  { id: 'bim', icon: 'building', label: 'BIM', title: 'Overlay your BIM and CAD', body: 'Check what was built against what was designed by overlaying IFC models on the capture.' },
  { id: 'measure', icon: 'ruler', label: 'Measure', title: 'Measure and track progress', body: 'Measure distances and areas on captures and track progress against the programme.' },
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
          href={spatialSenseUrl('pro_tool', undefined, { tool })}
          target="_blank"
          rel="noopener"
          onClick={() => track('upgrade_cta_clicked', { cta_id: `pro_${tool}`, placement: 'pro_tool' })}
        >
          Try it in SpatialSense <Icon name="arrowRight" />
        </a>
        <button className="btn sm" onClick={onClose}>
          Not now
        </button>
      </div>
    </div>
  );
}

/** PNG export of the current view, with a tasteful optional attribution mark. */
export async function exportCapture(engine: SplatStudioEngine, sceneName: string, watermark: boolean): Promise<void> {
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
