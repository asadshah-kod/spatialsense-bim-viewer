import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Sample } from '../../content/samples';
import { BACKGROUNDS, BimViewerEngine } from '../../engine/fragments/BimViewerEngine';
import { formatMetres, type MeasurePair } from '../../engine/fragments/DistanceMeasure';
import { sizeBucket, elementBucket, sizeLimitProps, track } from '../../growth/events';
import { SPATIALSENSE_FREE_TRIAL, spatialSenseUrl } from '../../growth/links';
import { type HealthInputs, motionFromStats } from '../../growth/healthReport';
import { QUALITY_LEVELS } from '../../engine/rendering/quality';
import { isTyping, useEscape } from '../../hooks/keys';
import { FULLSCREEN_EVENTS, fullscreenElement, fullscreenSupported, isIOS, isMobileDevice, modKey, toggleFullscreen } from '../../platform';
import { EngineContext, useEngineEvent, useFrameStats } from '../../hooks/useEngine';
import type { BackgroundId, MeasurementState, NavTool, QualityLevel, SceneSource } from '../../types/scene';
import { Fold } from '../common/Fold';
import { Icon } from '../common/Icon';
import { Inspector } from '../inspector/Inspector';
import { useConsent } from '../site/ConsentBanner';
import { LoadingVeil } from '../loading/LoadingVeil';
import { PerfOverlay } from '../performance/PerfOverlay';
import { BottomDock } from '../toolbar/BottomDock';
import { brandMarkOn, exportCapture, markPromptSeen, setBrandMarkOn, type ProTool, ProToolGate, promptSeen, SceneReport, UseCasePrompt } from './GrowthPanels';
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
  /** Error recovery: open a gallery sample. */
  onOpenSample: () => void;
  onThumbnail: (key: string, dataUrl: string) => void;
  onSceneFacts: (key: string, elementCount: number | null) => void;
  /** Set when viewing a gallery sample (enables the sample → product prompt). */
  sample?: Sample;
}

let hintShownThisSession = false;
/** Measurements kept when leaving a model, restored when it is opened again this session. */
const keptMeasurements = new Map<string, MeasurePair[]>();

/** `upsell`: the toast's quiet second line after an export (once per session). */
type Toast = { msg: string; action?: { label: string; run: () => void }; upsell?: boolean };

/** After-value prompts: one line, a "Try free" link to the trial (UTM placement = the moment). */
const BRAND_PROMPTS = {
  export: { text: 'Share it with your team in SpatialSense', href: spatialSenseUrl('export', SPATIALSENSE_FREE_TRIAL) },
  measure: { text: 'Keep measurements with the model in SpatialSense', href: spatialSenseUrl('measure', SPATIALSENSE_FREE_TRIAL) },
} as const;
const tryFree = (placement: keyof typeof BRAND_PROMPTS) => track('upgrade_cta_clicked', { cta_id: `${placement}_try_free`, placement });

export function Viewer({ source, sourceKey, preview, dragging, onBack, onCancel, onLeave, onSettled, onPickFile, onOpenSample, onThumbnail, onSceneFacts, sample }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<BimViewerEngine | null>(null);
  const [markOn, setMarkOn] = useState(brandMarkOn);
  const [perfOpen, setPerfOpen] = useState(() => new URLSearchParams(location.search).has('perf'));
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [hint, setHint] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [proTool, setProTool] = useState<ProTool | null>(null);
  /** Where the gate card opened from: it sits next to that control. */
  const [gateFrom, setGateFrom] = useState<'top' | 'dock'>('dock');
  const [measureNudge, setMeasureNudge] = useState(false);
  const motionRef = useRef<HealthInputs['motion']>(null);
  const posterMode = new URLSearchParams(location.search).get('poster') === '1';
  const [idle, setIdle] = useState(false);
  const [revealing, setRevealing] = useState(false);

  const keyRef = useRef(sourceKey);
  keyRef.current = sourceKey;
  // one engine per viewer session; scenes are swapped inside it
  useLayoutEffect(() => {
    const e = new BimViewerEngine(stageRef.current!);
    setEngine(e);
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __bimViewer?: BimViewerEngine }).__bimViewer = e;
    }
    return () => {
      // leaving keeps this model's measurements for the session (restored when it is opened again)
      const pairs = e.measurement.pairs;
      if (pairs.length) keptMeasurements.set(keyRef.current, pairs);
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
  const [dockMenu, setDockMenu] = useState(false);
  const lengths = measureEv?.lengths ?? [];
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  // one prompt at a time: the hint and the sample prompt wait until the cookie banner is answered
  const consentPending = useConsent() === 'pending';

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
    if (load.phase === 'error')
      track('file_load_failed', { ...base, reason_code: load.error?.reason ?? 'unknown', ...(load.error?.sizeLimit ? sizeLimitProps(info.sizeBytes, isMobileDevice()) : {}) });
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
    if (!interactive || consentPending || hintShownThisSession) return;
    hintShownThisSession = true;
    setHint(true);
    const id = window.setTimeout(() => setHint(false), 7000);
    return () => window.clearTimeout(id);
  }, [interactive, consentPending]);

  const toastTimer = useRef(0);
  /** Confirmation toast; with an action (Undo, Copy) it stays 5 s, with the upsell line 7 s. */
  const flash = useCallback((msg: string, action?: Toast['action'], upsell = false) => {
    setToast({ msg, action, upsell });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), upsell ? 7000 : action ? 5000 : 1800);
  }, []);

  /**
   * One prompt at a time: an after-value prompt shows only when no other card, prompt or the cookie
   * banner is up, and only once per session (sessionStorage). When it can't show now, it waits for the next moment.
   */
  const consentRef = useRef(consentPending);
  consentRef.current = consentPending;
  const claimPrompt = useCallback((id: keyof typeof BRAND_PROMPTS): boolean => {
    if (consentRef.current || promptSeen(`brand:${id}`)) return false;
    if (rootRef.current?.querySelector('.pro-gate, .usecase, .help-card, .scene-report, .brand-hint, .more-pop, .top-menu, .error-card')) return false;
    markPromptSeen(`brand:${id}`);
    track('upgrade_prompt_viewed', { placement: id });
    return true;
  }, []);
  const copyText = useCallback(
    (text: string) => {
      if (!navigator.clipboard) return flash("Couldn't copy");
      void navigator.clipboard.writeText(text).then(
        () => flash('Copied'),
        () => flash("Couldn't copy"),
      );
    },
    [flash],
  );

  // a finished measurement shows its value with Copy
  const prevMeasure = useRef<MeasurementState | null>(null);
  useEffect(() => {
    const prev = prevMeasure.current;
    prevMeasure.current = measureEv;
    if (!prev?.pending || !measureEv || measureEv.pending || measureEv.lengths.length !== prev.lengths.length + 1) return;
    const text = formatMetres(measureEv.lengths[measureEv.lengths.length - 1]!);
    flash(`Distance ${text}`, { label: 'Copy', run: () => copyText(text) });
    if (claimPrompt('measure')) setMeasureNudge(true);
  }, [measureEv, flash, copyText, claimPrompt]);
  // the hint belongs to the measuring tool: it leaves with it, and Esc closes it first
  useEffect(() => {
    if (!measuring) setMeasureNudge(false);
  }, [measuring]);
  useEscape(measureNudge, () => setMeasureNudge(false));

  // deleting happens at once, with 5 s to undo (no confirm dialog)
  const deleteMeasurement = useCallback(
    (i: number) => {
      const pair = engine?.measurement.remove(i);
      if (!engine || !pair) return;
      flash(`Deleted distance ${i + 1}`, { label: 'Undo', run: () => (engine.measurement.restore([pair], i), flash('Restored')) });
    },
    [engine, flash],
  );
  const clearMeasurements = useCallback(() => {
    if (!engine) return;
    const pairs = engine.measurement.pairs;
    engine.measurement.clear();
    if (pairs.length) flash(`Cleared ${pairs.length === 1 ? '1 measurement' : `${pairs.length} measurements`}`, { label: 'Undo', run: () => (engine.measurement.restore(pairs, 0), flash('Restored')) });
  }, [engine, flash]);

  // the measurements kept when this model was last open come back with it
  useEffect(() => {
    const kept = phase === 'ready' ? keptMeasurements.get(sourceKey) : undefined;
    if (!engine || !kept) return;
    keptMeasurements.delete(sourceKey);
    engine.measurement.restore(kept);
    flash(`Restored ${kept.length === 1 ? '1 measurement' : `${kept.length} measurements`}`);
  }, [engine, phase, sourceKey, flash]);

  useEffect(() => {
    const onFs = () => setFullscreen(fullscreenElement() != null);
    FULLSCREEN_EVENTS.forEach((ev) => document.addEventListener(ev, onFs));
    return () => FULLSCREEN_EVENTS.forEach((ev) => document.removeEventListener(ev, onFs));
  }, []);

  // iPhone Safari has no element full screen: the button is hidden and F does nothing there
  const canFullscreen = fullscreenSupported();
  const onToggleFullscreen = useCallback(() => {
    void toggleFullscreen(rootRef.current).then((ok) => ok || flash('Full screen is not available here'));
  }, [flash]);

  const setQuality = useCallback(
    (q: QualityLevel) => {
      engine?.setQuality(q);
      flash(`Quality: ${q[0]!.toUpperCase()}${q.slice(1)}`);
    },
    [engine, flash],
  );

  // Esc closes the top-most layer first (see useEscape); with none open it reaches the measuring tool
  useEscape(helpOpen, () => setHelpOpen(false));
  useEscape(inspectorOpen, () => setInspectorOpen(false));
  useEscape(reportOpen, () => setReportOpen(false));
  useEscape(!!proTool, () => setProTool(null));
  useEscape(perfOpen, () => setPerfOpen(false));

  // keyboard shortcuts (fly keys WASD/QE/arrows are handled by the camera rig; Ctrl/⌘+O by the app)
  useEffect(() => {
    if (!engine) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      // nothing covers the load's progress or its error card: only Esc (cancel, or back) works then
      if (loading || phase === 'error') {
        if (k === 'Escape') stopLoad(loading ? onCancel : onLeave);
        return;
      }
      if (k === '?' || k === 'h' || k === 'H') return setHelpOpen((v) => !v);
      if (k === 'f' || k === 'F') return e.shiftKey ? engine.fitScene() : canFullscreen ? onToggleFullscreen() : undefined;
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
  }, [engine, loading, phase, onBack, onCancel, onLeave, stopLoad, setQuality, onToggleFullscreen, canFullscreen]);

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

        <LoadingVeil info={info} load={load} preview={preview} title={sample?.title} onRetry={onPickFile} onSample={onOpenSample} onCancel={() => stopLoad(onCancel)} onLeave={() => stopLoad(onLeave)} />

        <TopBar
          title={sample?.title}
          info={info}
          load={load}
          triangles={lowStats?.triangles ?? null}
          fullscreen={fullscreen}
          inspectorOpen={inspectorOpen}
          onLibrary={onBack}
          onOpenFile={onPickFile}
          onToggleFullscreen={canFullscreen ? onToggleFullscreen : undefined}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onHelp={() => setHelpOpen(true)}
          reportOpen={reportOpen}
          reportAvailable={interactive}
          onToggleReport={() => {
            setReportOpen((v) => !v);
            setInspectorOpen(false);
          }}
          linkable={!!sample}
          sharePressed={proTool === 'share'}
          onShare={() => {
            setGateFrom('top');
            setProTool((t) => (t === 'share' ? null : 'share'));
            setReportOpen(false);
          }}
        />

        <BottomDock
          engine={engine}
          quality={quality}
          background={background}
          onQuality={setQuality}
          onBackground={(b) => engine?.setBackground(b)}
          perfOpen={perfOpen}
          onTogglePerf={() => setPerfOpen((v) => !v)}
          proTool={proTool}
          onProTool={(t) => {
            setGateFrom('dock');
            setProTool((cur) => (cur === t ? null : t));
          }}
          captureEnabled={interactive}
          tool={tool}
          interactive={interactive}
          onTool={(t) => engine?.setTool(t)}
          onFit={() => engine?.fitScene()}
          onFocus={() => engine?.focusCenter()}
          onReset={() => engine?.resetView()}
          measuring={measuring}
          measurementCount={lengths.length}
          onMeasure={() => {
            engine?.measurement.setEnabled(!measuring);
            setHint(false);
          }}
          onClearMeasurements={clearMeasurements}
          onMenuChange={setDockMenu}
          markOn={markOn}
          onToggleMark={() => {
            setBrandMarkOn(!markOn);
            setMarkOn(!markOn);
          }}
          onCapture={() => {
            if (!engine || !info) return;
            void exportCapture(engine, info.name, markOn).then(
              (file) => (file ? flash(`Saved ${file}`, undefined, claimPrompt('export')) : flash("Couldn't save the image")),
              () => flash("Couldn't save the image"),
            );
          }}
        />

        {reportOpen && engine && info && load && (
          <SceneReport engine={engine} info={info} load={load} motion={motionRef.current} onClose={() => setReportOpen(false)} />
        )}
        {proTool && <ProToolGate tool={proTool} atTop={gateFrom === 'top'} onClose={() => setProTool(null)} />}
        {sample && interactive && (
          <div className="scene-credit" data-testid="scene-credit">
            <b>{sample.title}</b> · {sample.credit.author} ·{' '}
            <a href={sample.credit.licenseUrl ?? sample.credit.sourceUrl} target="_blank" rel="noopener noreferrer">
              {sample.credit.license}
            </a>
          </div>
        )}
        {sample && !posterMode && <UseCasePrompt sample={sample} active={interactive && !reportOpen && !consentPending} hidden={reportOpen || inspectorOpen || !!proTool || helpOpen || measuring || dockMenu} />}

        <Inspector
          engine={engine}
          open={inspectorOpen}
          info={info}
          load={load}
          lengths={lengths}
          onCopy={copyText}
          onDelete={deleteMeasurement}
          onClose={() => setInspectorOpen(false)}
        />

        {perfOpen && <PerfOverlay engine={engine} load={load} />}

        {measuring && (
          <div className="nav-hint measure-hint glass" role="status" data-testid="measure-hint">
            <span className="item">
              <Icon name="ruler" /> {coarse ? 'Tap' : 'Click'} {measureEv?.pending ? 'the second point' : 'two points on the model'}
            </span>
            <span className="item extra">Snaps to corners, edges and faces</span>
            {lengths.length > 0 && <span className="item">{lengths.length} measured</span>}
            {!coarse && <span className="item extra">Esc to {measureEv?.pending ? 'cancel' : 'stop'}</span>}
            <button className="icon-btn" onClick={() => engine?.measurement.setEnabled(false)} aria-label="Stop measuring" data-tip="Stop measuring  Esc" data-tip-pos="top">
              <Icon name="close" />
            </button>
          </div>
        )}

        {measureNudge && measuring && (
          <div className="nav-hint brand-hint glass" role="complementary" aria-label="SpatialSense" data-testid="measure-nudge">
            <span className="item">{BRAND_PROMPTS.measure.text}</span>
            <button className="text-btn" onClick={() => setMeasureNudge(false)} data-testid="measure-nudge-not-now">
              Not now
            </button>
            <a
              className="toast-act"
              href={BRAND_PROMPTS.measure.href}
              target="_blank"
              rel="noopener"
              onClick={() => {
                tryFree('measure');
                setMeasureNudge(false);
              }}
            >
              Try free
            </a>
          </div>
        )}

        {hint && !measuring && (
          <div className="nav-hint glass" role="note">
            {coarse ? (
              <>
                <span className="item"><Icon name="hand" /> One finger to orbit</span>
                <span className="item"><Icon name="zoom" /> Two fingers to pan and zoom</span>
                <span className="item"><Icon name="focus" /> Double-tap to focus</span>
              </>
            ) : (
              <>
                <span className="item"><Icon name="mouse" /> Drag to orbit</span>
                <span className="item"><Icon name="hand" /> Right-drag to pan</span>
                <span className="item"><Icon name="zoom" /> Scroll or pinch to zoom</span>
                <span className="item"><Icon name="focus" /> Double-click to focus</span>
              </>
            )}
            <button className="icon-btn" onClick={() => setHint(false)} aria-label="Close hint" data-tip="Close" data-tip-pos="top">
              <Icon name="close" />
            </button>
          </div>
        )}

        {toast && (
          <div className={`toast glass${toast.upsell ? ' has-upsell' : ''}`} role="status" data-testid="toast">
            <Icon name="check" /> {toast.msg}
            {toast.action && (
              <button
                className="toast-act"
                onClick={() => {
                  setToast(null);
                  toast.action!.run();
                }}
              >
                {toast.action.label}
              </button>
            )}
            {toast.upsell && (
              <span className="toast-upsell" data-testid="export-upsell">
                {BRAND_PROMPTS.export.text}
                <a className="toast-act" href={BRAND_PROMPTS.export.href} target="_blank" rel="noopener" onClick={() => tryFree('export')}>
                  Try free
                </a>
              </span>
            )}
          </div>
        )}

        {dragging && <div className="drop-overlay">Drop to open a new model</div>}

        {helpOpen && <HelpCard touch={coarse} onClose={() => setHelpOpen(false)} />}
      </div>
    </EngineContext.Provider>
  );
}

function HelpCard({ touch, onClose }: { touch: boolean; onClose: () => void }) {
  const mod = modKey();
  // the seven most used first; the rest under "Show all"
  const main: [string, string][] = touch
    ? [
        ['Orbit', 'One finger'],
        ['Pan and zoom', 'Two fingers · pinch'],
        ['Focus surface', 'Double-tap'],
        ['Measure distance', 'Ruler, then tap two points'],
        ['Fit model', 'Fit button'],
        ['Open your file', 'More · Open your file'],
        ['Close the top panel', 'Tap outside or ×'],
      ]
    : [
        ['Orbit', 'Left-drag'],
        ['Pan', 'Right-drag · Shift-drag'],
        ['Zoom', 'Scroll · pinch · Alt-drag'],
        ['Fit model', 'Shift F'],
        ['Measure distance', 'M · Esc to stop'],
        ['Open your file', `${mod} O`],
        ['Close the top panel', 'Esc'],
      ];
  const rest: [string, string][] = [
    ['Focus surface', 'Double-click · C'],
    ['Fly', 'W A S D · Q E · arrows'],
    ['Fly faster', 'hold Shift'],
    ['Reset camera', 'R'],
    ['Tools', 'O orbit · G pan · Z zoom'],
    ['Quality', '1 – 4'],
    ['Background', 'B'],
    ['Performance overlay', 'P'],
    ['Model info', 'I'],
    ['Full screen', 'F'],
    ['Controls', '?'],
    ['Back', 'Backspace'],
  ].filter(([a]) => a !== 'Full screen' || fullscreenSupported()) as [string, string][];
  const grid = (rows: [string, string][]) => (
    <div className="help-grid">
      {rows.map(([a, b]) => (
        <div key={a}>
          <span>{a}</span>
          <kbd>{b}</kbd>
        </div>
      ))}
    </div>
  );
  // nonmodal: the model stays usable underneath; a press anywhere outside the card closes it
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.help-card .glass, .top-menu')) onClose();
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [onClose]);
  return (
    <div className="help-card">
      <div className="glass" role="dialog" aria-modal="false" aria-label="Controls">
        <header>
          <h3>Controls</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close controls" data-tip="Close  Esc" data-tip-pos="bottom-end">
            <Icon name="close" />
          </button>
        </header>
        {grid(main)}
        <Fold label="Show all" openLabel="Show fewer">
          {grid(rest)}
        </Fold>
        {isIOS() && (
          <p className="help-ios" data-testid="help-ios-install">
            <b>Add to Home Screen</b>: in Safari, tap Share, then Add to Home Screen. The viewer opens like an app.
          </p>
        )}
      </div>
    </div>
  );
}
