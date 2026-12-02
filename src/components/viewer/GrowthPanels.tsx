import { useEffect, useMemo, useState } from 'react';

import type { Sample } from '../../content/samples';
import type { BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { track } from '../../growth/events';
import { buildHealthReport, type HealthInputs } from '../../growth/healthReport';
import { spatialSenseUrl, SPATIALSENSE_FREE_TRIAL } from '../../growth/links';
import { useEscape } from '../../hooks/keys';
import { saveBlob } from '../../platform';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Fold } from '../common/Fold';
import { Icon, type IconName } from '../common/Icon';

/** Scene report: four headline facts (the rest under "Show details") + advice that leads to SpatialSense. */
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
      <div className="scroll-body">
        <header>
          <h3>Scene report</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close scene report">
            <Icon name="close" />
          </button>
        </header>
        <Facts facts={report.facts.slice(0, 4)} />
        {report.facts.length > 4 && (
          <Fold label="Show details" openLabel="Hide details">
            <Facts facts={report.facts.slice(4)} />
          </Fold>
        )}
        {report.recommendations.length > 0 && (
          <>
            <h4 style={{ margin: '18px 0 0', fontSize: 12, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-3)' }}>What would help</h4>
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
        <p style={{ color: 'var(--text-3)', fontSize: 12, margin: '12px 0 0' }}>Measured on this device and this file. Nothing here was sent anywhere.</p>
      </div>
    </aside>
  );
}

function Facts({ facts }: { facts: { label: string; value: string }[] }) {
  return (
    <dl className="kv">
      {facts.map((f) => (
        <div key={f.label} style={{ display: 'contents' }}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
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
  useEscape(show && !hidden, () => setShow(false));
  if (!show || hidden) return null;
  return (
    <div className="usecase glass" role="complementary" data-testid="usecase-prompt">
      <button className="icon-btn x" onClick={() => setShow(false)} aria-label="Dismiss">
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
 * Share (as in the base Splat Studio), then the BIM tools SpatialSense's own Fragments viewer has
 * beyond what this viewer does (kodifly-platform packages/viewer-fragments-ui: FragmentsToolbar,
 * FragmentsViewModeSwitch, FragmentsStoreysMenu, FragmentsStructurePanel, FragmentsSelectionPill).
 * Shown so visitors know they exist; they open the gate card instead of doing anything here.
 */
export type ProTool = 'share' | 'explorer' | '2d3d' | 'storeys' | 'first-person' | 'select';
export const PRO_TOOLS: { id: ProTool; icon: IconName; label: string; title: string; body: string }[] = [
  { id: 'share', icon: 'share', label: 'Share', title: 'Share this model with your team', body: 'In SpatialSense, send a link stakeholders can open on any device, with access control and comments.' },
  { id: 'explorer', icon: 'library', label: 'Model tree', title: 'Model tree', body: 'Browse, search, show or hide objects and fly to them in SpatialSense.' },
  { id: '2d3d', icon: 'cube', label: '2D / 3D', title: '2D / 3D', body: 'Switch to a 2D orthographic view of the model in SpatialSense.' },
  { id: 'storeys', icon: 'building', label: 'Storeys', title: 'Storeys', body: 'View one storey at a time in 2D in SpatialSense.' },
  { id: 'first-person', icon: 'mouse', label: 'First person', title: 'First person', body: 'Walk through the model, plus Earth and Pivot camera modes, in SpatialSense.' },
  { id: 'select', icon: 'focus', label: 'Select', title: 'Select', body: 'Pick an object, X-ray the rest and find it in the model tree in SpatialSense.' },
];

/** Gate button: Share mirrors the Splat Viewer's gate (SpatialSense home); the BIM tools go to the free trial. */
export function gateCta(tool: ProTool): { label: string; href: string } {
  return tool === 'share'
    ? { label: 'Try it in SpatialSense', href: spatialSenseUrl('pro_tool', undefined, { tool }) }
    : { label: 'Sign up for free today', href: spatialSenseUrl('pro_tool', SPATIALSENSE_FREE_TRIAL, { tool }) };
}

/** The gate card opens next to the control that opened it: under the Share pill, or above the dock. */
export function ProToolGate({ tool, atTop = false, onClose }: { tool: ProTool; atTop?: boolean; onClose: () => void }) {
  const t = PRO_TOOLS.find((p) => p.id === tool)!;
  const cta = gateCta(tool);
  return (
    <div className={`pro-gate glass${atTop ? ' at-top' : ''}`} role="dialog" aria-label={t.title} data-testid="pro-gate">
      <b>{t.title}</b>
      <p>{t.body}</p>
      <div className="row">
        <button className="btn sm" onClick={onClose}>
          Not now
        </button>
        <a
          className="btn primary sm"
          href={cta.href}
          target="_blank"
          rel="noopener"
          onClick={() => track('upgrade_cta_clicked', { cta_id: `pro_${tool}`, placement: 'pro_tool', tool })}
        >
          {cta.label} <Icon name="arrowRight" />
        </a>
      </div>
    </div>
  );
}

/** PNG export of the current view, with a tasteful optional attribution mark. Resolves to the saved file's name. */
export async function exportCapture(engine: BimViewerEngine, sceneName: string, watermark: boolean): Promise<string | null> {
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
  if (!blob) return null;
  const name = saveBlob(blob, `${sceneName.replace(/\.[a-z0-9]+$/i, '') || 'scene'}-spatialsense.png`);
  track('capture_exported', { watermark });
  return name;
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
