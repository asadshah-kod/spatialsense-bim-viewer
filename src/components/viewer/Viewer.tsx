import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Sample } from '../../content/samples';
import { BACKGROUNDS, BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { sizeBucket, elementBucket, track } from '../../growth/events';
import { type HealthInputs, motionFromStats } from '../../growth/healthReport';
import { QUALITY_LEVELS } from '../../engine/rendering/quality';
import { EngineContext, useEngineEvent, useFrameStats } from '../../hooks/useEngine';
import type { BackgroundId, NavTool, QualityLevel, SceneSource } from '../../types/scene';
import { Icon } from '../common/Icon';
import { Inspector } from '../inspector/Inspector';
import { LoadingVeil } from '../loading/LoadingVeil';
import { PerfOverlay } from '../performance/PerfOverlay';
import { BottomDock } from '../toolbar/BottomDock';
import { exportCapture, type ProTool, ProToolGate, SceneReport, UseCasePrompt } from './GrowthPanels';
import { TopBar } from './TopBar';

interface Props {
  source: SceneSource;
  sourceKey: string;
  preview: string | null;
  dragging: boolean;
  onBack: () => void;
  /** Loading was cancelled (Cancel, Esc): return to where the file was opened. */
  onCancel: () => void;
  /** Back pressed while loading: go back one page. */
  onLeave: () => void;
  /** The load finished: on screen, or failed. Only successful opens belong in the session library. */
  onSettled?: (outcome: 'ready' | 'error', elementCount: number | null) => void;
  onPickFile: () => void;
  onThumbnail: (key: string, dataUrl: string) => void;
  onSceneFacts: (key: string, elementCount: number | null) => void;
  /** Set when viewing a gallery sample (enables the sample → product prompt). */
  sample?: Sample;
}

let hintShownThisSession = false;

export function Viewer({ source, sourceKey, preview, dragging, onBack, onCancel, onLeave, onSettled, onPickFile, onThumbnail, onSceneFacts, sample }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<BimViewerEngine | null>(null);
  const [perfOpen, setPerfOpen] = useState(() => new URLSearchParams(location.search).has('perf'));
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [proTool, setProTool] = useState<ProTool | null>(null);
  const [watermark, setWatermark] = useState(true);
  const motionRef = useRef<HealthInputs['motion']>(null);
  const posterMode = new URLSearchParams(location.search).get('poster') === '1';
  const [idle, setIdle] = useState(false);
  const [revealing, setRevealing] = useState(false);

  // one engine per viewer session; scenes are swapped inside it
  useLayoutEffect(() => {
    const e = new BimViewerEngine(stageRef.current!);
    setEngine(e);
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __bimViewer?: BimViewerEngine }).__bimViewer = e;
    }
    return () => {
      e.dispose();
      setEngine(null);
    };
  }, []);

  const loadEv = useEngineEvent(engine, 'load', () => (engine ? { info: engine.info, load: engine.load } : null));
  const qualityEv = useEngineEvent(engine, 'quality', () => (engine ? { level: engine.quality, preset: engine.preset } : null));
  const viewEv = useEngineEvent(engine, 'view', () => (engine ? { tool: engine.rig.tool, background: engine.background } : null));
  const measureEv = useEngineEvent(engine, 'measurement', () => engine?.measureState ?? null);
  const info = loadEv?.info ?? null;
  const load = loadEv?.load ?? null;
  const quality: QualityLevel = qualityEv?.level ?? 'balanced';
  const tool: NavTool = viewEv?.tool ?? 'orbit';
  const background: BackgroundId = viewEv?.background ?? 'midnight';
  const phase = load?.phase ?? 'idle';
  const interactive = phase === 'ready';
  const lowStats = useFrameStats(engine, 1000, interactive);
  const measuring = measureEv?.enabled ?? false;

  // Controls step back when you're just looking (Photos/TV-style): fade out after 2.6 s of
  // no input, return instantly on any pointer, touch, wheel or key. Never while a panel is open.
  const panelOpen = reportOpen || inspectorOpen || helpOpen || !!proTool || perfOpen;
  useEffect(() => {
    if (!interactive || panelOpen || posterMode) {
      setIdle(false);
      return;
    }
    const root = rootRef.current;
    if (!root) return;
    let timer = 0;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // keep the chrome while a menu is open or the pointer rests on a control
        if (root.querySelector('.more-pop, .top-menu') || root.querySelector('.dock:hover, .topbar2:hover')) return wake();
        setIdle(true);
      }, 2600);
    };
    const events = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
    wake();
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, wake));
    };
  }, [interactive, panelOpen, posterMode]);

  // The reveal: when the first frame arrives the model comes into focus under the dissolving veil.
  const wasLoading = useRef(true);
  useEffect(() => {
    if (!load) return;
    const loadingNow = !['ready', 'idle', 'error'].includes(load.phase);
    if (wasLoading.current && !loadingNow && load.phase !== 'error' && load.phase !== 'idle') {
      setRevealing(true);
      const id = window.setTimeout(() => setRevealing(false), 1400);
      wasLoading.current = false;
      return () => window.clearTimeout(id);
    }
    if (loadingNow) wasLoading.current = true;
  }, [load?.phase]);

  // remember frame rate during the visitor's last interaction (for the Scene report)
  useEffect(() => {
    if (!engine) return;
    const id = window.setInterval(() => {
      const st = engine.getStats();
      if (!st.idle && st.fps > 5) motionRef.current = motionFromStats(st);
    }, 500);
    return () => window.clearInterval(id);
  }, [engine]);

  // funnel events: privacy-safe properties only (format, buckets, timings; never names)
  const lastPhase = useRef<string>('idle');
  useEffect(() => {
    if (!info || !load || load.phase === lastPhase.current) return;
    const prev = lastPhase.current;
    lastPhase.current = load.phase;
    const base = { format: info.format, size_bucket: sizeBucket(info.sizeBytes), source: sample ? 'sample' : info.sourceKind === 'file' ? 'local' : 'url', sample_id: sample?.id ?? null };
    if (load.phase === 'reading' && prev === 'idle') track('file_load_started', base);
    if (load.phase === 'ready' && prev !== 'ready') {
      track('file_loaded', {
        ...base,
        element_bucket: elementBucket(info.elementCount),
        schema: info.schema,
        first_light_ms: load.firstLightMs != null ? Math.round(load.firstLightMs) : null,
        conversion_ms: info.conversionMs != null && !info.prebuilt ? Math.round(info.conversionMs) : null,
        gpu_tier: engine?.gpu.tier ?? null,
      });
    }
    if (load.phase === 'error') track('file_load_failed', { ...base, reason_code: load.error?.reason ?? 'unknown' });
  }, [info, load, sample, engine]);

  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  useEffect(() => {
    if (phase === 'ready' || phase === 'error') settledRef.current?.(phase, phase === 'ready' ? (engine?.info?.elementCount ?? null) : null);
  }, [phase, engine]);

  // Cancel and Back while loading: stop the conversion worker and drop the partial model now,
  // not only when the viewer unmounts
  const loading = phase !== 'idle' && phase !== 'ready' && phase !== 'error';
  const stopLoad = useCallback(
    (then: () => void) => {
      engine?.closeScene();
      then();
    },
    [engine],
  );

  useEffect(() => {
    document.body.classList.toggle('poster-mode', posterMode);
    return () => document.body.classList.remove('poster-mode');
  }, [posterMode]);

  // load whenever the source changes
  useEffect(() => {
    if (engine) void engine.loadScene(source);
  }, [engine, source]);

  // thumbnails + scene facts back into the session library
  useEffect(() => {
    if (!engine) return;
    const offThumb = engine.on('thumbnail', ({ dataUrl }) => onThumbnail(sourceKey, dataUrl));
    const offFocus = engine.on('focus', ({ hit }) => flash(hit ? 'Focused on surface' : 'No surface there · centred on view'));
    return () => {
      offThumb();
      offFocus();
    };
  }, [engine, sourceKey, onThumbnail]);

  useEffect(() => {
    if (info?.elementCount != null) onSceneFacts(sourceKey, info.elementCount);
  }, [info?.elementCount, sourceKey, onSceneFacts]);

  // first-visit navigation hint
  useEffect(() => {
    if (!interactive || hintShownThisSession) return;
    hintShownThisSession = true;
    setHint(true);
    const id = window.setTimeout(() => setHint(false), 7000);
    return () => window.clearTimeout(id);
  }, [interactive]);

  const toastTimer = useRef(0);
  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement != null);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => flash('Fullscreen is not available here'));
  }, [flash]);

  const setQuality = useCallback(
    (q: QualityLevel) => {
      engine?.setQuality(q);
      flash(`Quality: ${q[0]!.toUpperCase()}${q.slice(1)}`);
    },
    [engine, flash],
  );

  // keyboard shortcuts (fly keys WASD/QE/arrows are handled by the camera rig)
  useEffect(() => {
    if (!engine) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === 'Escape' && loading) return stopLoad(onCancel);
      if (k === 'Escape') {
        setHelpOpen(false);
        setInspectorOpen(false);
        setReportOpen(false);
        setProTool(null);
        return;
      }
      if (k === '?' || k === 'h' || k === 'H') return setHelpOpen((v) => !v);
      if (k === 'F' && e.shiftKey) return toggleFullscreen();
      if (k === 'f') return engine.fitScene();
      if (k === 'r') return engine.resetView();
      if (k === 'c') return engine.focusCenter();
      if (k === 'o') return engine.setTool('orbit');
      if (k === 'g') return engine.setTool('pan');
      if (k === 'z') return engine.setTool('zoom');
      if (k === 'm' && engine.load.phase === 'ready') return engine.measurement.setEnabled(!engine.measurement.active);
      if (k === 'p') return setPerfOpen((v) => !v);
      if (k === 'i') return setInspectorOpen((v) => !v);
      if (k === '+' || k === '=') return engine.nudge(0, 0, 0.7);
      if (k === '-' || k === '_') return engine.nudge(0, 0, 1 / 0.7);
      if (k === 'b') {
        const ids = Object.keys(BACKGROUNDS) as BackgroundId[];
        return engine.setBackground(ids[(ids.indexOf(engine.background) + 1) % ids.length]!);
      }
      if (k === 'Backspace') return onBack();
      const n = Number(k);
      if (n >= 1 && n <= 4) setQuality(QUALITY_LEVELS[n - 1]!);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, loading, onBack, onCancel, stopLoad, setQuality, toggleFullscreen]);

  const isLight = background === 'studio';

  return (
    <EngineContext.Provider value={engine}>
      <div
        ref={rootRef}
        className={`viewer${isLight ? ' light' : ''}${idle ? ' chrome-idle' : ''}`}
        data-tool={tool}
        data-testid="viewer"
        style={{ background: BACKGROUNDS[background].css }}
      >
        <div ref={stageRef} className={`viewer-stage${revealing ? ' focus-in' : ''}`} onPointerDown={() => setHint(false)} />
        <div className="vignette" />

        <LoadingVeil info={info} load={load} preview={preview} title={sample?.title} onRetry={onPickFile} onBack={onBack} onCancel={() => stopLoad(onCancel)} onLeave={() => stopLoad(onLeave)} />

        <TopBar
          title={sample?.title}
          info={info}
          load={load}
          triangles={lowStats?.triangles ?? null}
          fullscreen={fullscreen}
          perfOpen={perfOpen}
          inspectorOpen={inspectorOpen}
          onLibrary={onBack}
          onToggleFullscreen={toggleFullscreen}
          onTogglePerf={() => setPerfOpen((v) => !v)}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onHelp={() => setHelpOpen(true)}
          reportOpen={reportOpen}
          reportAvailable={interactive}
          onToggleReport={() => {
            setReportOpen((v) => !v);
            setInspectorOpen(false);
          }}
          onShare={() => {
            setProTool((t) => (t === 'share' ? null : 'share'));
            setReportOpen(false);
          }}
        />

        <BottomDock
          engine={engine}
          quality={quality}
          background={background}
          inspectorOpen={inspectorOpen}
          onQuality={setQuality}
          onBackground={(b) => engine?.setBackground(b)}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          proTool={proTool}
          onProTool={(t) => setProTool((cur) => (cur === t ? null : t))}
          captureEnabled={interactive}
          watermark={watermark}
          onToggleWatermark={() => setWatermark((v) => !v)}
          tool={tool}
          interactive={interactive}
          onTool={(t) => engine?.setTool(t)}
          onFit={() => engine?.fitScene()}
          onFocus={() => engine?.focusCenter()}
          onReset={() => engine?.resetView()}
          measuring={measuring}
          measurementCount={measureEv?.lengths.length ?? 0}
          onMeasure={() => {
            engine?.measurement.setEnabled(!measuring);
            setHint(false);
          }}
          onClearMeasurements={() => engine?.measurement.clear()}
          onCapture={() => {
            if (!engine || !info) return;
            void exportCapture(engine, info.name, watermark).then(() => flash(watermark ? 'Image saved · with SpatialSense mark' : 'Image saved'));
          }}
        />

        {reportOpen && engine && info && load && (
          <SceneReport engine={engine} info={info} load={load} motion={motionRef.current} onClose={() => setReportOpen(false)} />
        )}
        {proTool && <ProToolGate tool={proTool} onClose={() => setProTool(null)} />}
        {sample && interactive && (
          <div className="scene-credit" data-testid="scene-credit">
            <b>{sample.title}</b> · {sample.credit.author} ·{' '}
            <a href={sample.credit.licenseUrl ?? sample.credit.sourceUrl} target="_blank" rel="noopener noreferrer">
              {sample.credit.license}
            </a>
          </div>
        )}
        {sample && !posterMode && <UseCasePrompt sample={sample} active={interactive && !reportOpen} hidden={reportOpen || inspectorOpen || !!proTool || helpOpen} />}

        <Inspector
          engine={engine}
          open={inspectorOpen}
          info={info}
          load={load}
          onClose={() => setInspectorOpen(false)}
        />

        {perfOpen && <PerfOverlay engine={engine} load={load} />}

        {measuring && (
          <div className="nav-hint glass" role="status" data-testid="measure-hint">
            <span className="item">
              <Icon name="ruler" /> {measureEv?.pending ? 'Click the second point' : 'Click two points on the model'}
            </span>
            <span className="item">Snaps to corners, edges and faces</span>
            <span className="item">Esc to {measureEv?.pending ? 'cancel' : 'stop'}</span>
            <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => engine?.measurement.setEnabled(false)} aria-label="Stop measuring">
              <Icon name="close" />
            </button>
          </div>
        )}

        {hint && !measuring && (
          <div className="nav-hint glass" role="note">
            <span className="item"><Icon name="mouse" /> Drag to orbit</span>
            <span className="item"><Icon name="hand" /> Right-drag to pan</span>
            <span className="item"><Icon name="zoom" /> Scroll or pinch to zoom</span>
            <span className="item"><Icon name="focus" /> Double-click to focus</span>
            <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setHint(false)} aria-label="Dismiss hint">
              <Icon name="close" />
            </button>
          </div>
        )}

        {toast && (
          <div className="toast glass" role="status">
            <Icon name="check" /> {toast}
          </div>
        )}

        {dragging && <div className="drop-overlay">Drop to open a new model</div>}

        {helpOpen && <HelpCard onClose={() => setHelpOpen(false)} />}
      </div>
    </EngineContext.Provider>
  );
}

function HelpCard({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['Orbit', 'Left-drag'],
    ['Pan', 'Right-drag · Shift-drag'],
    ['Zoom', 'Scroll · pinch · Alt-drag'],
    ['Focus surface', 'Double-click · C'],
    ['Fly', 'W A S D · Q E · arrows'],
    ['Fly faster', 'hold Shift'],
    ['Fit model', 'F'],
    ['Reset camera', 'R'],
    ['Tools', 'O orbit · G pan · Z zoom'],
    ['Measure distance', 'M · Esc to stop'],
    ['Quality', '1 – 4'],
    ['Background', 'B'],
    ['Performance overlay', 'P'],
    ['Model info', 'I'],
    ['Fullscreen', 'Shift F'],
    ['Library', 'Backspace'],
    ['Close panels', 'Esc'],
  ];
  return (
    <div className="help-card" onClick={onClose}>
      <div className="glass" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Controls">
        <h3>Controls</h3>
        <div className="help-grid">
          {rows.map(([a, b]) => (
            <div key={a}>
              <span>{a}</span>
              <kbd>{b}</kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
