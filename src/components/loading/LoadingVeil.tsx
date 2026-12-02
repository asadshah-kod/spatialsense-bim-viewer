import { useEffect, useState } from 'react';

import { useEscape } from '../../hooks/keys';
import { formatBytes, schemaLabel } from '../../engine/loaders/formats';
import { SIZE_LIMIT_SIGNUP_URL, trackSizeLimitSignup } from '../../growth/links';
import type { LoadPhase, LoadState, SceneInfo } from '../../types/scene';
import { Icon } from '../common/Icon';

interface Props {
  info: SceneInfo | null;
  load: LoadState | null;
  /** Poster of this scene (gallery samples, or a thumbnail captured earlier this session). */
  preview: string | null;
  /** Human title (gallery title); falls back to the file name. */
  title?: string;
  /** Error recovery: pick another file. */
  onRetry: () => void;
  /** Error recovery: open a gallery sample. */
  onSample: () => void;
  /** Stop loading and return to where the file was opened (the /view page or the gallery). */
  onCancel: () => void;
  /** Stop loading (or leave the error) and go back one page. */
  onLeave: () => void;
}

export type Stage = { id: string; label: string; phases: LoadPhase[] };

export function stagesFor(info: SceneInfo | null): Stage[] {
  const local = info?.sourceKind === 'file';
  return [
    { id: 'read', label: local ? 'Reading the file' : 'Downloading', phases: ['reading'] },
    // gallery samples were converted at build time, so there is no conversion step to show
    ...(info?.prebuilt ? [] : [{ id: 'convert', label: 'Converting the IFC', phases: ['converting'] } satisfies Stage]),
    { id: 'load', label: 'Preparing the model', phases: ['loading-fragments'] },
    { id: 'frame', label: 'Placing the camera', phases: ['framing'] },
    { id: 'light', label: 'Drawing the first frame', phases: ['first-light'] },
  ];
}

const ORDER: LoadPhase[] = ['idle', 'reading', 'converting', 'loading-fragments', 'framing', 'first-light', 'ready'];

/** The named step in progress, as "Step 2 of 5 · Converting the IFC · 42%" (percent where known). */
export function stepStatus(stages: Stage[], phase: LoadPhase, progress: number | null): string {
  const i = stages.findIndex((st) => st.phases.includes(phase));
  if (i < 0) return '';
  return `Step ${i + 1} of ${stages.length} · ${stages[i]!.label}${progress != null ? ` · ${Math.round(progress * 100)}%` : ''}`;
}

/**
 * Loading as a reveal ("show the thing, not the machinery"): the model's own poster, heavily
 * blurred, fills the screen; a centred title and a single hairline of progress sit on top.
 * When the first frame is on screen the veil dissolves while the live model comes into
 * focus underneath (see `.viewer-stage.focus-in`).
 */
export function LoadingVeil({ info, load, preview, title, onRetry, onSample, onCancel, onLeave }: Props) {
  const phase = load?.phase ?? 'idle';
  const visible = phase !== 'idle' && phase !== 'ready';
  const [details, setDetails] = useState(false);
  // Esc leaves an error card, like Back
  useEscape(phase === 'error', onLeave);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!visible || phase === 'error' || !details) return;
    const id = window.setInterval(() => setNow(performance.now()), 200);
    return () => window.clearInterval(id);
  }, [visible, phase, details]);

  const idx = ORDER.indexOf(phase);
  const progress =
    phase === 'reading' && load?.bytesProgress != null ? load.bytesProgress : phase === 'converting' && load?.conversionProgress != null ? load.conversionProgress : null;
  const stages = stagesFor(info);
  const stageState = (st: Stage) => (idx > ORDER.indexOf(st.phases[st.phases.length - 1]!) ? 'done' : idx >= ORDER.indexOf(st.phases[0]!) ? 'active' : '');
  const name = title ?? info?.name ?? 'Opening model';
  const meta = [info?.schema ? schemaLabel(info.schema) : info?.formatLabel, info?.sizeBytes ? formatBytes(info.sizeBytes) : null, info?.sourceKind === 'file' ? 'stays on your device' : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={`veil2${visible ? '' : ' gone'}${preview ? ' has-poster' : ''}`} data-testid="loading-veil" aria-hidden={!visible}>
      <div className="veil2-bg">{preview && <img src={preview} alt="" style={{ viewTransitionName: 'scene-media' }} />}</div>

      {phase === 'error' && load?.error ? (
        // a limit is not a failure: neutral status, not an alert. The kicker keeps the visitor's file name.
        <div className="veil2-center error-card" role={load.error.sizeLimit ? 'status' : 'alert'} data-testid="error-card">
          <p className="veil2-kicker">{[name, info?.sizeBytes ? formatBytes(info.sizeBytes) : null].filter(Boolean).join(' · ') || 'Couldn’t open this model'}</p>
          <h2 className="veil2-title">{load.error.title}</h2>
          {load.error.hint && <p className="veil2-hint">{load.error.hint}</p>}
          {/* recovery, the primary last */}
          <div className="veil2-actions">
            <button className="btn" onClick={onLeave} data-testid="error-back">
              Back
            </button>
            {load.error.sizeLimit ? (
              <>
                <button className="btn" onClick={onRetry} data-testid="error-retry">
                  Try another file
                </button>
                <a className="btn primary" href={SIZE_LIMIT_SIGNUP_URL} target="_blank" rel="noopener" onClick={trackSizeLimitSignup} data-testid="size-limit-signup">
                  Sign up for SpatialSense
                </a>
              </>
            ) : (
              <>
                <button className="btn" onClick={onSample} data-testid="error-sample">
                  Open a sample
                </button>
                <button className="btn primary" onClick={onRetry} data-testid="error-retry">
                  Try another file
                </button>
              </>
            )}
          </div>
          {!load.error.sizeLimit && (
            <>
              <button className="veil2-more" onClick={() => setDetails((v) => !v)} aria-expanded={details}>
                {details ? 'Hide details' : 'Show details'}
              </button>
              {details && (
                <p className="veil2-status" data-testid="error-details">
                  {load.error.detail ? `${load.error.detail} ` : ''}Error code: {load.error.reason}
                </p>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="veil2-center" role="status" aria-live="polite">
          {meta && <p className="veil2-kicker">{meta}</p>}
          <h2 className="veil2-title">{name}</h2>
          {/* one segment per step: done steps full, the active one by its percent (or a sweep) */}
          <div className="veil2-line" aria-hidden>
            {stages.map((st) => {
              const state = stageState(st);
              return (
                <span key={st.id} className={`seg ${state}${state === 'active' && progress == null ? ' indeterminate' : ''}`}>
                  <i style={state === 'active' && progress != null ? { transform: `scaleX(${Math.max(0.02, progress)})` } : undefined} />
                </span>
              );
            })}
          </div>
          <p className="veil2-status" data-testid="load-step">{stepStatus(stages, phase, progress)}</p>
          {visible && (
            <div className="veil2-actions">
              <button className="btn" onClick={onCancel} data-testid="load-cancel">
                Cancel
              </button>
              <button className="btn" onClick={onLeave} data-testid="load-back">
                Back
              </button>
            </div>
          )}
          <button className="veil2-more" onClick={() => setDetails((v) => !v)} aria-expanded={details}>
            {details ? 'Hide details' : 'Show details'}
          </button>
          {details && (
            <ul className="stages veil2-stages">
              {stages.map((st) => {
                const state = stageState(st);
                return (
                  <li key={st.id} className={`stage ${state}`}>
                    <span className="mark">{state === 'done' && <Icon name="check" />}</span>
                    <span>{st.label}</span>
                    <span className="val">{stageValue(st.id, state, load)}</span>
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

/** Real numbers for the active stage: bytes read, importer percent. */
function stageValue(id: string, state: string, load: LoadState | null): string {
  if (state !== 'active' || !load) return '';
  if (id === 'read' && load.bytesLoaded) return formatBytes(load.bytesLoaded);
  if (id === 'convert' && load.conversionProgress != null) return `${Math.round(load.conversionProgress * 100)}%`;
  return '';
}
