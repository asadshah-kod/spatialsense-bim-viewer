import { useEffect, useState } from 'react';

import { BACKGROUNDS, type BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { QUALITY_LEVELS } from '../../engine/rendering/quality';
import { useFrameStats } from '../../hooks/useEngine';
import type { BackgroundId, NavTool, QualityLevel } from '../../types/scene';
import { Icon } from '../common/Icon';
import { PRO_TOOLS, type ProTool } from '../viewer/GrowthPanels';

const QUALITY_LABEL: Record<QualityLevel, string> = { performance: 'Performance', balanced: 'Balanced', quality: 'Quality', ultra: 'Ultra' };

interface Props {
  engine: BimViewerEngine | null;
  quality: QualityLevel;
  background: BackgroundId;
  inspectorOpen: boolean;
  onQuality: (q: QualityLevel) => void;
  onBackground: (b: BackgroundId) => void;
  onToggleInspector: () => void;
  proTool: ProTool | null;
  onProTool: (t: ProTool) => void;
  captureEnabled: boolean;
  watermark: boolean;
  onToggleWatermark: () => void;
  onCapture: () => void;
  tool: NavTool;
  interactive: boolean;
  onTool: (t: NavTool) => void;
  onFit: () => void;
  onFocus: () => void;
  onReset: () => void;
  measuring: boolean;
  measurementCount: number;
  onMeasure: () => void;
  onClearMeasurements: () => void;
}

export function BottomDock({ engine, quality, background, inspectorOpen, onQuality, onBackground, onToggleInspector, proTool, onProTool, captureEnabled, watermark, onToggleWatermark, onCapture, tool, interactive, onTool, onFit, onFocus, onReset, measuring, measurementCount, onMeasure, onClearMeasurements }: Props) {
  const [menu, setMenu] = useState<'pro' | 'more' | null>(null);
  const toggle = (m: 'pro' | 'more') => setMenu((cur) => (cur === m ? null : m));
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.dock, .more-pop')) setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  return (
    <>
      {menu === 'pro' && (
        <div className="more-pop glass" role="menu" aria-label="SpatialSense tools">
          <div className="scroll-body">
            <h4>In SpatialSense</h4>
            <div className="grid2">
              {PRO_TOOLS.map((t) => (
                <button
                  key={t.id}
                  className="item"
                  role="menuitem"
                  aria-pressed={proTool === t.id}
                  onClick={() => {
                    setMenu(null);
                    onProTool(t.id);
                  }}
                  data-testid={`pro-${t.id}`}
                >
                  <Icon name={t.icon} /> {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {menu === 'more' && (
        <div className="more-pop glass" role="menu" aria-label="View options">
          <div className="scroll-body">
            <h4>Measure</h4>
            <button
              className="item"
              role="menuitemcheckbox"
              aria-checked={measuring}
              disabled={!interactive}
              onClick={() => {
                setMenu(null);
                onMeasure();
              }}
              style={{ width: '100%' }}
              data-testid="measure-distance"
            >
              <Icon name="ruler" /> {measuring ? 'Stop measuring' : 'Distance'} <kbd style={{ marginLeft: 'auto' }}>M</kbd>
            </button>
            {measurementCount > 0 && (
              <button
                className="item"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  onClearMeasurements();
                }}
                style={{ width: '100%' }}
                data-testid="measure-clear"
              >
                <Icon name="close" /> Clear {measurementCount === 1 ? 'measurement' : `all ${measurementCount} measurements`}
              </button>
            )}
            <div className="sep" />
            <h4>Background</h4>
            <div className="swatches" role="radiogroup" aria-label="Background">
              {(Object.keys(BACKGROUNDS) as BackgroundId[]).map((id) => (
                <button
                  key={id}
                  className="swatch"
                  role="radio"
                  aria-checked={background === id}
                  aria-pressed={background === id}
                  aria-label={`${BACKGROUNDS[id].label} background`}
                  data-tip={`${BACKGROUNDS[id].label}  B`}
                  data-tip-pos="top"
                  style={{ background: BACKGROUNDS[id].css }}
                  onClick={() => onBackground(id)}
                />
              ))}
            </div>
            <div className="sep" />
            <button
              className="item"
              role="menuitem"
              disabled={!interactive}
              onClick={() => {
                setMenu(null);
                onReset();
              }}
              style={{ width: '100%' }}
            >
              <Icon name="home" /> Reset camera <kbd style={{ marginLeft: 'auto' }}>R</kbd>
            </button>
            <button className="item" role="menuitemcheckbox" aria-checked={watermark} onClick={onToggleWatermark} style={{ width: '100%' }}>
              <Icon name="camera" /> {watermark ? 'Saved images: with SpatialSense mark' : 'Saved images: no mark'}
            </button>
            <button
              className="item"
              role="menuitem"
              aria-pressed={inspectorOpen}
              onClick={() => {
                setMenu(null);
                onToggleInspector();
              }}
              style={{ width: '100%' }}
            >
              <Icon name="cube" /> Model info
            </button>
          </div>
        </div>
      )}
      <div className="dock glass" role="toolbar" aria-label="View controls">
        <div className="group" role="radiogroup" aria-label="Navigation tool">
          <button className="icon-btn" role="radio" aria-checked={tool === 'orbit'} aria-pressed={tool === 'orbit'} onClick={() => onTool('orbit')} data-tip="Orbit  O" data-tip-pos="top" aria-label="Orbit">
            <Icon name="orbit" />
          </button>
          <button className="icon-btn" role="radio" aria-checked={tool === 'pan'} aria-pressed={tool === 'pan'} onClick={() => onTool('pan')} data-tip="Pan  G · or right-drag" data-tip-pos="top" aria-label="Pan">
            <Icon name="pan" />
          </button>
        </div>
        <div className="group" aria-label="Framing">
          <button className="icon-btn" disabled={!interactive} onClick={onFit} data-tip="Fit model  F" data-tip-pos="top" aria-label="Fit model">
            <Icon name="fit" />
          </button>
          <button className="icon-btn" disabled={!interactive} onClick={onFocus} data-tip="Focus centre  C · or double-click" data-tip-pos="top" aria-label="Focus centre">
            <Icon name="focus" />
          </button>
        </div>
        <div className="divider-v" />
        <div className="segmented quality-inline" role="radiogroup" aria-label="Rendering quality">
          {QUALITY_LEVELS.map((q, i) => (
            <button key={q} role="radio" aria-checked={quality === q} aria-pressed={quality === q} onClick={() => onQuality(q)} data-tip={`${QUALITY_LABEL[q]}  ${i + 1}`} data-tip-pos="top" data-testid={`quality-${q}`}>
              {QUALITY_LABEL[q]}
            </button>
          ))}
        </div>
        <div className="divider-v" />
        <button className="icon-btn" disabled={!captureEnabled} onClick={onCapture} data-tip={watermark ? 'Save image (with SpatialSense mark)' : 'Save image'} data-tip-pos="top" aria-label="Save image" data-testid="capture-button">
          <Icon name="camera" />
        </button>
        <button className="icon-btn" aria-pressed={menu === 'pro' || !!proTool} aria-haspopup="menu" onClick={() => toggle('pro')} data-tip="Share, model tree, 2D, storeys…" data-tip-pos="top" aria-label="SpatialSense tools" data-testid="pro-menu">
          <Icon name="sparkle" />
        </button>
        <button className="icon-btn" aria-pressed={menu === 'more'} aria-haspopup="menu" onClick={() => toggle('more')} data-tip="View options" data-tip-pos="top" aria-label="View options" data-testid="more-menu">
          <Icon name="more" />
        </button>
        <FpsReadout engine={engine} />
      </div>
    </>
  );
}

/** Isolated so only this tiny element re-renders at 2 Hz. */
function FpsReadout({ engine }: { engine: BimViewerEngine | null }) {
  const s = useFrameStats(engine, 500);
  const idle = s?.idle ?? true;
  return (
    <div className={`fps-readout${idle ? ' idle' : ''}`} data-tip={idle ? 'Nothing changed, so nothing is rendered' : 'Frames rendered per second'} data-tip-pos="top" data-testid="fps-readout">
      {idle ? (
        <>
          <b>Idle</b> · 0 fps
        </>
      ) : (
        <>
          <b>{s?.fps ?? 0}</b> fps
        </>
      )}
    </div>
  );
}
