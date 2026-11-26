import { formatBytes, formatCount } from '../../engine/loaders/formats';
import type { SplatStudioEngine } from '../../engine/spark/SplatStudioEngine';
import { useFrameStats } from '../../hooks/useEngine';
import type { LoadState, SceneInfo } from '../../types/scene';
import { Icon } from '../common/Icon';
import { phaseLabel } from '../viewer/TopBar';

interface Props {
  engine: SplatStudioEngine | null;
  open: boolean;
  info: SceneInfo | null;
  load: LoadState | null;
  upright: boolean;
  hideFloaters: boolean;
  onUpright: (v: boolean) => void;
  onHideFloaters: (v: boolean) => void;
  onClose: () => void;
}

const LOD_LABEL: Record<SceneInfo['lodMode'], string> = {
  paged: 'Paged LoD (streamed)',
  'built-in-browser': 'LoD built in browser',
  none: 'Full detail (small scene)',
};

export function Inspector({ engine, open, info, load, upright, hideFloaters, onUpright, onHideFloaters, onClose }: Props) {
  const s = useFrameStats(engine, 500, open);
  const preset = engine?.preset;
  const gpu = engine?.gpu;
  const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);

  return (
    <aside className={`inspector glass${open ? ' open' : ''}`} aria-hidden={!open} aria-label="Scene inspector">
      <header>
        <h3>Scene</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close inspector">
          <Icon name="close" />
        </button>
      </header>

      <section>
        <h4>File</h4>
        <dl className="kv">
          <dt>Name</dt>
          <dd>{info?.name ?? '—'}</dd>
          <dt>Size</dt>
          <dd>{formatBytes(info?.sizeBytes)}</dd>
          <dt>Format</dt>
          <dd>{info?.formatLabel ?? '—'}</dd>
          <dt>Source</dt>
          <dd>{info?.sourceKind === 'file' ? 'Local file (never uploaded)' : info ? 'Streamed URL' : '—'}</dd>
          <dt>Splats</dt>
          <dd>{info?.totalSplats ? info.totalSplats.toLocaleString() : '—'}</dd>
          <dt>Colour</dt>
          <dd>{info?.shDegree == null ? '—' : info.shDegree === 0 ? 'Base colour only (SH 0)' : `Spherical harmonics, degree ${info.shDegree}`}</dd>
          <dt>Detail</dt>
          <dd>{info ? LOD_LABEL[info.lodMode] : '—'}</dd>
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
          <dt>First splats</dt>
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
          <dt>Active splats</dt>
          <dd>{s ? s.activeSplats.toLocaleString() : '—'}</dd>
          <dt>Resolution</dt>
          <dd>{s ? `${s.drawingBuffer.width}×${s.drawingBuffer.height} @ ${s.drawingBuffer.pixelRatio.toFixed(2)}×` : '—'}</dd>
          <dt>Splat budget</dt>
          <dd>{preset ? `${formatCount(preset.splatBudget)} (now ${formatCount(s?.splatBudget)})` : '—'}</dd>
          <dt>Min splat size</dt>
          <dd>{preset ? `${preset.lodRenderScale} px` : '—'}</dd>
          <dt>SH bands</dt>
          <dd>{preset ? `up to ${preset.maxSh}` : '—'}</dd>
          <dt>Render mode</dt>
          <dd>{s?.idle ? 'On demand · idle' : 'On demand · active'}</dd>
        </dl>
      </section>

      <section>
        <h4>View</h4>
        <div className="toggle-row">
          <div>
            Hide floaters
            <small>Hides stray sky/haze splats far outside the scene. Much faster on drone scans.</small>
          </div>
          <button className="switch" role="switch" aria-checked={hideFloaters} onClick={() => onHideFloaters(!hideFloaters)} aria-label="Hide floaters outside the scene" data-testid="toggle-floaters" />
        </div>
        <div className="toggle-row">
          <div>
            Upright (3DGS convention)
            <small>Turn off if the scene appears upside down</small>
          </div>
          <button className="switch" role="switch" aria-checked={upright} onClick={() => onUpright(!upright)} aria-label="Upright orientation" />
        </div>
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
        <p style={{ color: 'var(--text-3)', fontSize: 11.5, margin: '10px 0 0' }}>
          Browsers don't report GPU memory directly; texture and geometry counts are what Three.js has allocated. Active splats: {formatCount(s?.activeSplats)}.
        </p>
      </section>
    </aside>
  );
}
