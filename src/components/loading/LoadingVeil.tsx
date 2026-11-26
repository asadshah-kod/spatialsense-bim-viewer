import { useEffect, useState } from 'react';

import { formatBytes } from '../../engine/loaders/formats';
import type { LoadPhase, LoadState, SceneInfo } from '../../types/scene';
import { Icon } from '../common/Icon';

interface Props {
  info: SceneInfo | null;
  load: LoadState | null;
  /** Poster of this scene (gallery samples, or a thumbnail captured earlier this session). */
  preview: string | null;
  /** Human title (gallery title); falls back to the file name. */
  title?: string;
  onRetry: () => void;
  onBack: () => void;
}

type Stage = { id: string; label: string; phases: LoadPhase[] };

function stagesFor(info: SceneInfo | null): Stage[] {
  const paged = info?.lodMode === 'paged';
  const local = info?.sourceKind === 'file';
  if (paged) {
    return [
      { id: 'read', label: local ? 'Reading file' : 'Fetching scene header', phases: ['reading', 'decoding'] },
      { id: 'frame', label: 'Placing camera', phases: ['framing'] },
      { id: 'light', label: 'Streaming coarse detail', phases: ['first-light'] },
    ];
  }
  return [
    { id: 'read', label: local ? 'Reading file' : 'Downloading', phases: ['reading'] },
    { id: 'decode', label: 'Decoding splats & building detail levels', phases: ['decoding'] },
    { id: 'frame', label: 'Placing camera', phases: ['framing'] },
    { id: 'light', label: 'Uploading to GPU', phases: ['first-light'] },
  ];
}

const ORDER: LoadPhase[] = ['idle', 'reading', 'decoding', 'framing', 'first-light', 'refining', 'ready'];

/** One calm sentence for the current phase; the technical detail lives behind "Details". */
function humanStatus(load: LoadState | null, info: SceneInfo | null): string {
  switch (load?.phase) {
    case 'reading':
      if (load.bytesProgress != null && load.bytesTotal) return `${info?.sourceKind === 'file' ? 'Opening' : 'Downloading'} · ${Math.round(load.bytesProgress * 100)}%`;
      return info?.sourceKind === 'file' ? 'Opening your file' : 'Connecting';
    case 'decoding':
      return (info?.totalSplats ?? 0) > 2e6 ? 'Preparing a large scene' : 'Preparing the scene';
    case 'framing':
    case 'first-light':
      return 'Almost there';
    default:
      return '';
  }
}

/**
 * Loading as a reveal ("show the thing, not the machinery"): the scene's own poster, heavily
 * blurred, fills the screen; a centred title and a single hairline of progress sit on top.
 * When the first splats are on screen the veil dissolves while the live scene comes into
 * focus underneath (see `.viewer-stage.focus-in`).
 */
export function LoadingVeil({ info, load, preview, title, onRetry, onBack }: Props) {
  const phase = load?.phase ?? 'idle';
  const visible = phase !== 'idle' && phase !== 'refining' && phase !== 'ready';
  const [details, setDetails] = useState(false);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!visible || phase === 'error' || !details) return;
    const id = window.setInterval(() => setNow(performance.now()), 200);
    return () => window.clearInterval(id);
  }, [visible, phase, details]);

  const idx = ORDER.indexOf(phase);
  const progress = phase === 'reading' && load?.bytesProgress != null ? load.bytesProgress : null;
  const name = title ?? info?.name ?? 'Opening scene';
  const meta = [info?.formatLabel && info.formatLabel !== '…' ? info.formatLabel : null, info?.sizeBytes ? formatBytes(info.sizeBytes) : null, info?.sourceKind === 'file' ? 'stays on your device' : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={`veil2${visible ? '' : ' gone'}${preview ? ' has-poster' : ''}`} data-testid="loading-veil" aria-hidden={!visible}>
      <div className="veil2-bg">{preview && <img src={preview} alt="" style={{ viewTransitionName: 'scene-media' }} />}</div>

      {phase === 'error' && load?.error ? (
        <div className="veil2-center error-card" role="alert">
          <p className="veil2-kicker">{meta || 'Couldn’t open this scene'}</p>
          <h2 className="veil2-title">{load.error.title}</h2>
          {load.error.hint && <p className="veil2-hint">{load.error.hint}</p>}
          <div className="veil2-actions">
            <button className="btn primary" onClick={onRetry}>
              Choose another file
            </button>
            <button className="btn" onClick={onBack}>
              Back to gallery
            </button>
          </div>
          {load.error.detail && (
            <details className="veil2-details">
              <summary>Technical details</summary>
              <code>{load.error.detail}</code>
            </details>
          )}
        </div>
      ) : (
        <div className="veil2-center" role="status" aria-live="polite">
          {meta && <p className="veil2-kicker">{meta}</p>}
          <h2 className="veil2-title">{name}</h2>
          <div className={`veil2-line${progress == null ? ' indeterminate' : ''}`} aria-hidden>
            <span style={progress != null ? { transform: `scaleX(${Math.max(0.02, progress)})` } : undefined} />
          </div>
          <p className="veil2-status">{humanStatus(load, info)}</p>
          <button className="veil2-more" onClick={() => setDetails((v) => !v)} aria-expanded={details}>
            {details ? 'Hide details' : 'Details'}
          </button>
          {details && (
            <ul className="stages veil2-stages">
              {stagesFor(info).map((st) => {
                const first = ORDER.indexOf(st.phases[0]!);
                const last = ORDER.indexOf(st.phases[st.phases.length - 1]!);
                const state = idx > last ? 'done' : idx >= first ? 'active' : '';
                return (
                  <li key={st.id} className={`stage ${state}`}>
                    <span className="mark">{state === 'done' && <Icon name="check" />}</span>
                    <span>{st.label}</span>
                    <span className="val">{st.id === 'read' && state === 'active' && load?.bytesLoaded ? formatBytes(load.bytesLoaded) : ''}</span>
                  </li>
                );
              })}
              <li className="stage done" style={{ gridTemplateColumns: '1fr auto' }}>
                <span>Elapsed</span>
                <span className="val">{load?.startedAt ? `${((now - load.startedAt) / 1000).toFixed(1)} s` : ''}</span>
              </li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
