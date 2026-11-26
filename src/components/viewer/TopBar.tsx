import { useEffect, useState } from 'react';

import type { LoadState, SceneInfo } from '../../types/scene';
import { Icon } from '../common/Icon';

export function phaseLabel(load: LoadState | null): { text: string; cls: string } {
  switch (load?.phase) {
    case 'reading':
      return { text: load.bytesProgress != null ? `Loading ${Math.round(load.bytesProgress * 100)}%` : 'Connecting…', cls: 'loading' };
    case 'decoding':
      return { text: 'Decoding…', cls: 'loading' };
    case 'framing':
      return { text: 'Placing camera…', cls: 'loading' };
    case 'first-light':
      return { text: 'Uploading to GPU…', cls: 'loading' };
    case 'refining':
      return {
        text: load.bytesProgress != null && load.bytesProgress < 1 && load.bytesLoaded > 0 ? `Loading full detail ${Math.round(load.bytesProgress * 100)}%` : 'Refining detail',
        cls: 'refining',
      };
    case 'ready':
      return { text: 'Ready', cls: 'ready' };
    case 'error':
      return { text: "Couldn't open", cls: 'error' };
    default:
      return { text: '', cls: '' };
  }
}

interface Props {
  info: SceneInfo | null;
  load: LoadState | null;
  /** Gallery title, else the file name. */
  title?: string;
  activeSplats: number | null;
  fullscreen: boolean;
  perfOpen: boolean;
  inspectorOpen: boolean;
  onLibrary: () => void;
  onToggleFullscreen: () => void;
  onTogglePerf: () => void;
  onToggleInspector: () => void;
  onHelp: () => void;
  reportOpen: boolean;
  reportAvailable: boolean;
  onToggleReport: () => void;
}

/**
 * Minimal chrome: back, the scene's name, and two actions. Everything else lives behind "…".
 * The status is a single quiet dot (its words are in the tooltip and for screen readers).
 */
export function TopBar(p: Props) {
  const status = phaseLabel(p.load);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.top-menu, .top-more')) setMenu(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);
  const pick = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  return (
    <div className="topbar2">
      <div className="tb-left">
        <button className="tb-back" onClick={p.onLibrary} aria-label="Back to gallery" data-tip="Gallery  ⌫" data-tip-pos="bottom">
          <Icon name="chevronLeft" />
        </button>
        <div className="tb-title" aria-live="polite">
          <span className="name" title={p.info?.name}>
            {p.title ?? p.info?.name ?? ''}
          </span>
          {status.text && <span className={`tb-dot ${status.cls}`} data-testid="scene-status" data-phase={p.load?.phase} data-tip={status.text} data-tip-pos="bottom" aria-label={status.text} role="status" />}
        </div>
      </div>
      <div className="tb-right">
        <button className="icon-btn" aria-pressed={p.reportOpen} disabled={!p.reportAvailable} onClick={p.onToggleReport} data-tip="Scene report" data-tip-pos="bottom" aria-label="Scene report" data-testid="report-button">
          <Icon name="report" />
        </button>
        <button className="icon-btn" onClick={p.onToggleFullscreen} data-tip={p.fullscreen ? 'Exit fullscreen  ⇧F' : 'Fullscreen  ⇧F'} data-tip-pos="bottom-end" aria-label="Toggle fullscreen">
          <Icon name={p.fullscreen ? 'exitFullscreen' : 'fullscreen'} />
        </button>
        <button className="icon-btn top-more" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} data-tip="More" data-tip-pos="bottom-end" aria-label="More options">
          <Icon name="more" />
        </button>
        {menu && (
          <div className="top-menu glass" role="menu">
            <button className="item" role="menuitem" aria-pressed={p.inspectorOpen} onClick={pick(p.onToggleInspector)}>
              <Icon name="info" /> Scene info <kbd>I</kbd>
            </button>
            <button className="item" role="menuitem" aria-pressed={p.perfOpen} onClick={pick(p.onTogglePerf)}>
              <Icon name="gauge" /> Performance <kbd>P</kbd>
            </button>
            <button className="item" role="menuitem" onClick={pick(p.onHelp)}>
              <Icon name="help" /> Controls <kbd>?</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
