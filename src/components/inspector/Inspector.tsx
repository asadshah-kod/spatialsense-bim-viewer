import { formatBytes, formatCount, schemaLabel } from '../../engine/loaders/formats';
import { formatMetres } from '../../engine/fragments/DistanceMeasure';
import type { BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { useFrameStats } from '../../hooks/useEngine';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Fold } from '../common/Fold';
import { Icon } from '../common/Icon';
import { phaseLabel } from '../viewer/TopBar';

interface Props {
  engine: BimViewerEngine | null;
  open: boolean;
  info: SceneInfo | null;
  load: LoadState | null;
  /** Finished measurements, metres, oldest first. */
  lengths: number[];
  onCopy: (text: string) => void;
  onDelete: (index: number) => void;
  onClose: () => void;
}

/** Newest measurements shown before "Show all". */
const RECENT = 3;

/**
 * Model info: four headline facts and the visitor's measurements (newest first, each with Copy
 * and Delete on its own row); everything technical is folded under "Show details".
 */
export function Inspector({ engine, open, info, load, lengths, onCopy, onDelete, onClose }: Props) {
  const s = useFrameStats(engine, 500, open);
  const preset = engine?.preset;
  const gpu = engine?.gpu;
  const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
  const newestFirst = lengths.map((m, i) => ({ m, i })).reverse();
  const row = ({ m, i }: { m: number; i: number }) => (
    <li key={i} className="m-row">
      <span>Distance {i + 1}</span>
      <b>{formatMetres(m)}</b>
      <button className="text-btn" onClick={() => onCopy(formatMetres(m))} aria-label={`Copy distance ${i + 1}`}>
        Copy
      </button>
      <button className="text-btn" onClick={() => onDelete(i)} aria-label={`Delete distance ${i + 1}`}>
        Delete
      </button>
    </li>
  );

  return (
    <aside className={`inspector glass${open ? ' open' : ''}`} aria-hidden={!open} aria-label="Model inspector">
      <div className="scroll-body">
        <header>
          <h3>Model</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close inspector">
            <Icon name="close" />
          </button>
        </header>

        <section>
          <h4>File</h4>
          <dl className="kv">
            <dt>Format</dt>
            <dd>{info?.schema ? schemaLabel(info.schema) : (info?.formatLabel ?? '—')}</dd>
            <dt>Size</dt>
            <dd>{formatBytes(info?.sizeBytes)}</dd>
            <dt>Elements</dt>
            <dd>{info?.elementCount != null ? info.elementCount.toLocaleString() : '—'}</dd>
            <dt>Storeys</dt>
            <dd>{info?.storeys ?? '—'}</dd>
          </dl>
        </section>

        {lengths.length > 0 && (
          <section data-testid="measurements">
            <h4>Measurements</h4>
            <ul className="m-list">{newestFirst.slice(0, RECENT).map(row)}</ul>
            {lengths.length > RECENT && (
              <Fold label={`Show all ${lengths.length}`} openLabel="Show fewer">
                <ul className="m-list">{newestFirst.slice(RECENT).map(row)}</ul>
              </Fold>
            )}
          </section>
        )}

        <Fold label="Show details" openLabel="Hide details" className="inspector-more">
          <section>
            <h4>File</h4>
            <dl className="kv">
              <dt>Name</dt>
              <dd>{info?.name ?? '—'}</dd>
              <dt>Source</dt>
              <dd>{info?.sourceKind === 'file' ? 'Local file (never uploaded)' : info?.prebuilt ? 'Gallery sample (converted at build)' : info ? 'URL' : '—'}</dd>
              <dt>IFC schema</dt>
              <dd>{info?.schema ? `${schemaLabel(info.schema)}${schemaLabel(info.schema) !== info.schema ? ` (${info.schema})` : ''}` : '—'}</dd>
              <dt>Categories</dt>
              <dd>{info?.categories ?? '—'}</dd>
            </dl>
          </section>

          <section>
            <h4>Loading</h4>
            <dl className="kv">
              <dt>Status</dt>
              <dd>{phaseLabel(load).text || '—'}</dd>
              <dt>Transferred</dt>
              <dd>
                {load?.bytesLoaded ? formatBytes(load.bytesLoaded) : '—'}
                {load?.bytesTotal && load.bytesLoaded ? ` of ${formatBytes(load.bytesTotal)}` : ''}
              </dd>
              <dt>Conversion</dt>
              <dd>{info?.conversionMs != null ? `${ms(info.conversionMs)}${info.prebuilt ? ' (at build)' : ''}` : '—'}</dd>
              <dt>First frame</dt>
              <dd>{ms(load?.firstLightMs)}</dd>
              <dt>Fully ready</dt>
              <dd>{ms(load?.readyMs)}</dd>
            </dl>
            {load?.bytesProgress != null && load.phase === 'reading' && (
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${load.bytesProgress * 100}%` }} />
              </div>
            )}
          </section>

          <section>
            <h4>Rendering</h4>
            <dl className="kv">
              <dt>Quality</dt>
              <dd>{preset?.label ?? '—'}</dd>
              <dt>Triangles</dt>
              <dd>{s ? s.triangles.toLocaleString() : '—'}</dd>
              <dt>Resolution</dt>
              <dd>{s ? `${s.drawingBuffer.width}×${s.drawingBuffer.height} @ ${s.drawingBuffer.pixelRatio.toFixed(2)}×` : '—'}</dd>
              <dt>Edges</dt>
              <dd>{preset ? (preset.edges ? 'On' : 'Off') : '—'}</dd>
              <dt>Small items</dt>
              <dd>{preset ? `Detail ${preset.detailLevel}%${preset.reduceDetailWhileMoving ? ' · fewer while moving' : ''}` : '—'}</dd>
              <dt>Distant items</dt>
              <dd>{preset ? (preset.fullGeometry ? 'Full geometry' : 'Simplified') : '—'}</dd>
              <dt>Draw calls</dt>
              <dd>{s ? s.drawCalls.toLocaleString() : '—'}</dd>
              <dt>Render mode</dt>
              <dd>{s?.idle ? 'On demand · idle' : 'On demand · active'}</dd>
            </dl>
          </section>

          <section>
            <h4>GPU</h4>
            <dl className="kv">
              <dt>Renderer</dt>
              <dd className="mono">{gpu?.renderer ?? '—'}</dd>
              <dt>API</dt>
              <dd>{gpu ? (gpu.webgl2 ? 'WebGL 2' : 'WebGL') : '—'}</dd>
              <dt>Max texture</dt>
              <dd>{gpu?.maxTextureSize ?? '—'}</dd>
              <dt>Device class</dt>
              <dd>{gpu?.tier ?? '—'}</dd>
              <dt>GPU objects</dt>
              <dd>{s ? `${s.textures} textures · ${s.geometries} geometries` : '—'}</dd>
              <dt>JS heap</dt>
              <dd>{s?.jsHeapMB != null ? `${Math.round(s.jsHeapMB)} MB` : 'not exposed'}</dd>
            </dl>
            <p style={{ color: 'var(--text-3)', fontSize: 12, margin: '10px 0 0' }}>
              Browsers don't report GPU memory directly; texture and geometry counts are what Three.js has allocated. Triangles: {formatCount(s?.triangles)}.
            </p>
          </section>
        </Fold>
      </div>
    </aside>
  );
}
