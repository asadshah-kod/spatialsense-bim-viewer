import { useEffect, useState } from 'react';

import { BACKGROUNDS, type BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { QUALITY_LEVELS } from '../../engine/rendering/quality';
import { useEscape } from '../../hooks/keys';
import { useFrameStats } from '../../hooks/useEngine';
import type { BackgroundId, NavTool, QualityLevel } from '../../types/scene';
import { Fold } from '../common/Fold';
import { Icon } from '../common/Icon';
import { PRO_TOOLS, type ProTool } from '../viewer/GrowthPanels';

const QUALITY_LABEL: Record<QualityLevel, string> = { performance: 'Performance', balanced: 'Balanced', quality: 'Quality', ultra: 'Ultra' };

interface Props {
  engine: BimViewerEngine | null;
  quality: QualityLevel;
  background: BackgroundId;
  onQuality: (q: QualityLevel) => void;
  onBackground: (b: BackgroundId) => void;
  perfOpen: boolean;
  onTogglePerf: () => void;
  proTool: ProTool | null;
  onProTool: (t: ProTool) => void;
  captureEnabled: boolean;
  onCapture: () => void;
  markOn: boolean;
  onToggleMark: () => void;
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
  /** a dock menu opened or closed (cards step aside while one is open) */
  onMenuChange?: (open: boolean) => void;
}

/**
 * Seven tools in three groups: navigation, then the model tools (fit, measure), then save, the
 * SpatialSense tools and View options. Rarely used settings live in View options; rendering
 * quality and the performance overlay start folded under "Advanced".
 */
export function BottomDock({ engine, quality, background, onQuality, onBackground, perfOpen, onTogglePerf, proTool, onProTool, captureEnabled, onCapture, markOn, onToggleMark, tool, interactive, onTool, onFit, onFocus, onReset, measuring, measurementCount, onMeasure, onClearMeasurements, onMenuChange }: Props) {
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
  useEscape(!!menu, () => setMenu(null));
  useEffect(() => onMenuChange?.(!!menu), [menu, onMenuChange]);
  const pick = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };

  return (
    <>
      {menu === 'pro' && (
        <div className="more-pop glass" role="menu" aria-label="SpatialSense tools">
          <div className="scroll-body">
            <h4>In SpatialSense</h4>
            <div className="grid2">
              {PRO_TOOLS.map((t) => (
                <button key={t.id} className="item" role="menuitem" aria-pressed={proTool === t.id} onClick={pick(() => onProTool(t.id))} data-testid={`pro-${t.id}`}>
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
                  style={{ backgroundColor: BACKGROUNDS[id].css }}
                  onClick={() => onBackground(id)}
                />
              ))}
            </div>
            <div className="sep" />
            <button className="item" role="menuitem" disabled={!interactive} onClick={pick(onReset)}>
              <Icon name="home" /> Reset camera <kbd>R</kbd>
            </button>
            <button className="item" role="menuitem" disabled={!interactive} onClick={pick(onFocus)}>
              <Icon name="focus" /> Focus centre <kbd>C</kbd>
            </button>
            {measurementCount > 0 && (
              <button className="item" role="menuitem" onClick={pick(onClearMeasurements)} data-testid="measure-clear">
                <Icon name="close" /> Clear {measurementCount === 1 ? 'measurement' : `all ${measurementCount} measurements`}
              </button>
            )}
            <div className="sep" />
            <button className="item" role="switch" aria-checked={markOn} onClick={onToggleMark} data-testid="mark-toggle">
              <Icon name="camera" /> SpatialSense mark on saved images
              <Icon name="check" className="trail" style={{ visibility: markOn ? 'visible' : 'hidden' }} />
            </button>
            <div className="sep" />
            <Fold label="Advanced">
              <h4>Quality</h4>
              <div className="segmented" role="radiogroup" aria-label="Rendering quality">
                {QUALITY_LEVELS.map((q, i) => (
                  <button key={q} role="radio" aria-checked={quality === q} aria-pressed={quality === q} onClick={() => onQuality(q)} data-tip={`${QUALITY_LABEL[q]}  ${i + 1}`} data-tip-pos="top" data-testid={`quality-${q}`}>
                    {QUALITY_LABEL[q]}
                  </button>
                ))}
              </div>
              <button className="item" role="menuitemcheckbox" aria-checked={perfOpen} onClick={pick(onTogglePerf)} data-testid="perf-toggle">
                <Icon name="gauge" /> Performance overlay <kbd>P</kbd>
              </button>
            </Fold>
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
        <div className="group" aria-label="Model">
          <button className="icon-btn" disabled={!interactive} onClick={onFit} data-tip="Fit model  ⇧F" data-tip-pos="top" aria-label="Fit model">
            <Icon name="fit" />
          </button>
          {/* the count stays in view while measurements exist */}
          <button
            className="icon-btn"
            aria-pressed={measuring}
            disabled={!interactive}
            onClick={onMeasure}
            data-tip={measuring ? 'Stop measuring  Esc' : 'Measure distance  M'}
            data-tip-pos="top"
            aria-label={measurementCount ? `Measure distance (${measurementCount} measured)` : 'Measure distance'}
            data-testid="measure-distance"
          >
            <Icon name="ruler" />
            {measurementCount > 0 && (
              <span className="count" aria-hidden>
                {measurementCount}
              </span>
            )}
          </button>
        </div>
        <div className="group" aria-label="Save and more">
          <button className="icon-btn" disabled={!captureEnabled} onClick={onCapture} data-tip="Save image" data-tip-pos="top" aria-label="Save image" data-testid="capture-button">
            <Icon name="camera" />
          </button>
          <button className="icon-btn" aria-pressed={menu === 'pro' || !!proTool} aria-haspopup="menu" onClick={() => toggle('pro')} data-tip="Share, model tree, 2D, storeys…" data-tip-pos="top" aria-label="SpatialSense tools" data-testid="pro-menu">
            <Icon name="sparkle" />
          </button>
          <button className="icon-btn" aria-pressed={menu === 'more'} aria-haspopup="menu" onClick={() => toggle('more')} data-tip="View options" data-tip-pos="top" aria-label="View options" data-testid="more-menu">
            <Icon name="more" />
          </button>
        </div>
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
