import { useEffect, useRef } from 'react';

import { formatCount } from '../../engine/loaders/formats';
import type { BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { useFrameStats } from '../../hooks/useEngine';
import type { LoadState } from '../../types/scene';
import { Fold } from '../common/Fold';

/** Discreet rendering-lab overlay: five headline rows, the rest under "Show all". Polls at 4 Hz; its own state only. */
export function PerfOverlay({ engine, load }: { engine: BimViewerEngine | null; load: LoadState | null }) {
  const s = useFrameStats(engine, 250);
  const history = useRef<number[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!s) return;
    history.current.push(s.idle ? 0 : (s.frameIntervalMs ?? 0));
    if (history.current.length > 80) history.current.shift();
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const w = (c.width = c.clientWidth * 2);
    const h = (c.height = c.clientHeight * 2);
    ctx.clearRect(0, 0, w, h);
    const max = 50;
    // 16.7 ms guide
    ctx.strokeStyle = 'rgba(120,170,255,0.25)';
    ctx.setLineDash([4, 4]);
    const gy = h - (16.7 / max) * h;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
    ctx.setLineDash([]);
    const bw = w / 80;
    history.current.forEach((v, i) => {
      const bh = Math.min(h, (v / max) * h);
      ctx.fillStyle = v > 33 ? '#ff6b7d' : v > 20 ? '#ffc65c' : '#5ee0ff';
      ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 1), bh);
    });
  }, [s]);

  const ms = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)} ms`);
  return (
    <div className="perf glass" data-testid="perf-overlay">
      <div className="big">
        <b>{s?.idle ? 0 : (s?.fps ?? 0)}</b>
        <small>{s?.idle ? 'fps · idle (render on demand)' : 'fps rendered'}</small>
      </div>
      <canvas ref={canvas} className="spark" aria-hidden />
      <div className="row"><span>frame interval</span><span>{s?.idle ? '—' : ms(s?.frameIntervalMs)}</span></div>
      <div className="row"><span>p95 interval</span><span>{ms(s?.frameIntervalP95Ms)}</span></div>
      <div className="row"><span>triangles</span><span>{s ? `${formatCount(s.triangles)} (${s.triangles.toLocaleString()})` : '—'}</span></div>
      <div className="row"><span>draw calls</span><span>{s ? s.drawCalls.toLocaleString() : '—'}</span></div>
      <div className="row"><span>first frame</span><span>{load?.firstLightMs != null ? `${(load.firstLightMs / 1000).toFixed(2)} s` : '—'}</span></div>
      <Fold label="Show all" openLabel="Show fewer">
        <div className="row"><span>cpu submit</span><span>{ms(s?.cpuRenderMs)}</span></div>
        <div className="row"><span>resolution</span><span>{s ? `${s.drawingBuffer.width}×${s.drawingBuffer.height}` : '—'}</span></div>
        <div className="row"><span>pixel ratio</span><span>{s ? `${s.drawingBuffer.pixelRatio.toFixed(2)}× · ${Math.round(s.resolutionScale * 100)}%` : "—"}</span></div>
        <div className="row"><span>fully ready</span><span>{load?.readyMs != null ? `${(load.readyMs / 1000).toFixed(2)} s` : '—'}</span></div>
        <div className="row"><span>frames drawn</span><span>{s?.totalFramesRendered ?? 0}</span></div>
        <div className="row"><span>gpu objects</span><span>{s ? `${s.textures} tex · ${s.geometries} geo` : '—'}</span></div>
        <div className="row"><span>js heap</span><span>{s?.jsHeapMB != null ? `${Math.round(s.jsHeapMB)} MB` : 'n/a'}</span></div>
        <div className="gpu">{engine?.gpu.renderer}</div>
      </Fold>
    </div>
  );
}
