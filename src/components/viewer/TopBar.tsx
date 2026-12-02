import { useEffect, useState } from 'react';

import { track } from '../../growth/events';
import { useInstall } from '../../growth/install';
import { emailLinkHref, SPATIALSENSE_FREE_TRIAL, spatialSenseUrl } from '../../growth/links';
import { useEscape } from '../../hooks/keys';
import { modKey } from '../../platform';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Icon } from '../common/Icon';

export function phaseLabel(load: LoadState | null): { text: string; cls: string } {
  switch (load?.phase) {
    case 'reading':
      return { text: load.bytesProgress != null ? `Loading ${Math.round(load.bytesProgress * 100)}%` : 'Connecting…', cls: 'loading' };
    case 'converting':
      return { text: load.conversionProgress != null ? `Converting ${Math.round(load.conversionProgress * 100)}%` : 'Converting IFC…', cls: 'loading' };
    case 'loading-fragments':
      return { text: 'Loading fragments…', cls: 'loading' };
    case 'framing':
      return { text: 'Placing camera…', cls: 'loading' };
    case 'first-light':
      return { text: 'Uploading to GPU…', cls: 'loading' };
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
  triangles: number | null;
  fullscreen: boolean;
  inspectorOpen: boolean;
  onLibrary: () => void;
  onOpenFile: () => void;
  /** Absent where the browser has no element full screen (iPhone Safari). */
  onToggleFullscreen?: () => void;
  onToggleInspector: () => void;
  onHelp: () => void;
  reportOpen: boolean;
  reportAvailable: boolean;
  onToggleReport: () => void;
  sharePressed: boolean;
  onShare: () => void;
  /** The page can be opened by anyone (a gallery sample): offers "Email me this link". Never for local files. */
  linkable: boolean;
}

const TRY_URL = spatialSenseUrl('viewer_topbar', SPATIALSENSE_FREE_TRIAL);
const trackTry = () => track('upgrade_cta_clicked', { cta_id: 'topbar_chip', placement: 'viewer_topbar' });

/**
 * Minimal chrome: back, the model's name, a few actions and the primary one, Share, last.
 * Everything else lives behind "…" (on phones also the report and full screen, so the name fits).
 * The status is a single quiet dot (its words are in the tooltip and for screen readers).
 */
export function TopBar(p: Props) {
  const status = phaseLabel(p.load);
  const [menu, setMenu] = useState(false);
  const install = useInstall();
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.top-menu, .top-more')) setMenu(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);
  useEscape(menu, () => setMenu(false));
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
        <button className="icon-btn wide-only" aria-pressed={p.reportOpen} disabled={!p.reportAvailable} onClick={p.onToggleReport} data-tip="Scene report" data-tip-pos="bottom" aria-label="Scene report" data-testid="report-button">
          <Icon name="report" />
        </button>
        {p.onToggleFullscreen && <button className="icon-btn wide-only" onClick={p.onToggleFullscreen} data-tip={p.fullscreen ? 'Exit full screen  F' : 'Full screen  F'} data-tip-pos="bottom" aria-label="Toggle full screen">
          <Icon name={p.fullscreen ? 'exitFullscreen' : 'fullscreen'} />
        </button>}
        <button className="icon-btn top-more" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} data-tip="More" data-tip-pos="bottom" aria-label="More options" data-testid="top-more">
          <Icon name="more" />
        </button>
        <a className="tb-chip" href={TRY_URL} target="_blank" rel="noopener" onClick={trackTry} data-testid="topbar-chip">
          <img src="/icon.svg" alt="" /> Try SpatialSense
        </a>
        <button className="tb-share" aria-pressed={p.sharePressed} onClick={p.onShare} aria-label="Share" data-testid="topbar-share">
          <Icon name="share" /> <span className="label">Share</span>
        </button>
        {menu && (
          <div className="top-menu glass" role="menu">
            <button className="item" role="menuitem" onClick={pick(p.onOpenFile)}>
              <Icon name="upload" /> Open your file <kbd>{modKey()} O</kbd>
            </button>
            <button className="item" role="menuitem" aria-pressed={p.inspectorOpen} onClick={pick(p.onToggleInspector)}>
              <Icon name="info" /> Model info <kbd>I</kbd>
            </button>
            <button className="item narrow-only" role="menuitem" aria-pressed={p.reportOpen} disabled={!p.reportAvailable} onClick={pick(p.onToggleReport)}>
              <Icon name="report" /> Scene report
            </button>
            {p.onToggleFullscreen && (
              <button className="item narrow-only" role="menuitem" onClick={pick(p.onToggleFullscreen)}>
                <Icon name={p.fullscreen ? 'exitFullscreen' : 'fullscreen'} /> {p.fullscreen ? 'Exit full screen' : 'Full screen'}
              </button>
            )}
            <button className="item" role="menuitem" onClick={pick(p.onHelp)}>
              <Icon name="help" /> Controls <kbd>?</kbd>
            </button>
            {(install || p.linkable) && <div className="sep" />}
            {install && (
              <button className="item" role="menuitem" onClick={pick(install)} data-testid="menu-install">
                <Icon name="download" /> Install app
              </button>
            )}
            {p.linkable && (
              <a
                className="item"
                role="menuitem"
                href={emailLinkHref(location.href)}
                onClick={() => {
                  setMenu(false);
                  track('upgrade_cta_clicked', { cta_id: 'email_link', placement: 'viewer_menu' });
                }}
                data-testid="menu-email-link"
              >
                <Icon name="mail" /> Email me this link
              </a>
            )}
            <a className="item narrow-only" role="menuitem" href={TRY_URL} target="_blank" rel="noopener" onClick={() => (setMenu(false), trackTry())} data-testid="menu-try">
              <img src="/icon.svg" alt="" className="mark" /> Try SpatialSense
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
