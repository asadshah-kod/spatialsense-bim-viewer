import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from './components/common/Icon';
import { BlogIndex, BlogPost } from './components/site/Blog';
import { Credits, Explore, Walkthrough } from './components/site/Explore';
import { ConsentBanner } from './components/site/ConsentBanner';
import { Home } from './components/site/Home';
import { AppLink, SiteFooter, SiteNav } from './components/site/SiteChrome';
import { Viewer } from './components/viewer/Viewer';
import { postBySlug } from './content/blog';
import { HERO_SAMPLE_ID, sampleById } from './content/samples';
import { jsonLdFor, pageSeo, siteOrigin } from './content/seo';
import { scheduleEngineWarmup } from './engine/fragments/warmup';
import { ACCEPT_ATTRIBUTE, checkSize, formatForName, MAX_IFC_LABEL, UnsupportedFormatError } from './engine/loaders/formats';
import { sizeBucket, sizeLimitProps, track } from './growth/events';
import { SIZE_LIMIT_SIGNUP_URL, trackSizeLimitSignup } from './growth/links';
import { useFileDrop } from './hooks/useFileDrop';
import { isTyping, useEscape } from './hooks/keys';
import { keyFor, useSceneLibrary } from './hooks/useSceneLibrary';
import { capabilityProblem, isMobileDevice, pickerAccept } from './platform';
import { applyMeta, goBack, navigate, type Route, routePath, useRoute } from './router';
import type { SceneSource } from './types/scene';

const SITE_URL = siteOrigin(import.meta.env.VITE_SITE_URL);

export function App() {
  const route = useRoute();
  const library = useSceneLibrary();
  const [local, setLocal] = useState<{ source: SceneSource; key: string } | null>(null);
  const [siteError, setSiteError] = useState<SiteErrorInfo | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { settle, update } = library;

  useEffect(() => applyMeta(pageSeo(route), routePath(route), SITE_URL, jsonLdFor(route, SITE_URL)), [route]);

  // the library records a file only once it is on screen (see Viewer onSettled)
  const openLocal = useCallback((source: SceneSource) => {
    setSiteError(null);
    setLocal({ source, key: keyFor(source) });
    navigate('/view');
  }, []);

  const openFiles = useCallback(
    (files: File[], how: 'drop' | 'browse') => {
      let firstError: UnsupportedFormatError | null = null;
      let firstFile: File | null = null;
      for (const file of files) {
        try {
          const spec = formatForName(file.name);
          checkSize(file.size, isMobileDevice());
          track('file_load_started', { format: spec.id, size_bucket: sizeBucket(file.size), source: how });
          openLocal({ kind: 'file', file });
          return;
        } catch (e) {
          if (e instanceof UnsupportedFormatError && !firstError) {
            firstError = e;
            firstFile = file;
          }
        }
      }
      if (firstError?.sizeLimit && firstFile) {
        track('file_load_failed', { reason_code: 'size_limit', source: how, format: 'ifc', ...sizeLimitProps(firstFile.size, isMobileDevice()) });
      } else {
        track('file_load_failed', { reason_code: 'unsupported_format', source: how });
      }
      // shown over the current page; an open model stays open (Back dismisses it)
      setSiteError(firstError ? { title: firstError.title, hint: firstError.hint, sizeLimit: firstError.sizeLimit, file: firstFile?.name } : { title: "That file can't be opened", file: files[0]?.name });
    },
    [openLocal],
  );

  const dragging = useFileDrop((f) => openFiles(f, 'drop'));
  const openPicker = useCallback(() => picker.current?.click(), []);
  // recovery: the hero sample, or the gallery when that sample is the one that failed
  const openSample = useCallback((failedId?: string) => {
    setSiteError(null);
    navigate(failedId === HERO_SAMPLE_ID ? '/explore' : `/explore/${HERO_SAMPLE_ID}`);
  }, []);

  // Ctrl/⌘+O opens the file picker on every page, as in desktop apps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'o' || isTyping(e)) return;
      e.preventDefault();
      openPicker();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPicker]);
  const onThumbnail = useCallback((key: string, dataUrl: string) => update(key, { thumbnail: dataUrl }), [update]);
  const onSceneFacts = useCallback((key: string, elementCount: number | null) => update(key, { elementCount }), [update]);

  const post = route.name === 'post' ? postBySlug(route.slug) : undefined;
  let page: ReactNode;
  let viewerPage = false;
  if (route.name === 'sample') {
    const sample = sampleById(route.id);
    const variant = new URLSearchParams(location.search).get('variant');
    viewerPage = !!sample;
    page = sample ? (
      <Viewer
        key={`sample:${sample.id}:${variant ?? ''}`}
        source={sample.source}
        sourceKey={`sample:${sample.id}`}
        preview={sample.poster}
        dragging={dragging}
        sample={sample}
        onBack={() => navigate('/explore')}
        onCancel={() => navigate('/explore')}
        onLeave={goBack}
        onPickFile={openPicker}
        onOpenSample={() => openSample(sample.id)}
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    ) : (
      <SitePage onOpenFile={openPicker} onOpenSample={openSample} onDismissError={() => setSiteError(null)} dragging={dragging} error={siteError} route={route}>
        <NotFound what="That model isn't in the gallery." onOpenSample={() => openSample()} />
      </SitePage>
    );
  } else if (route.name === 'view' && local) {
    const entry = library.entries.find((e) => e.key === local.key);
    viewerPage = true;
    page = (
      <Viewer
        key={`local:${local.key}`}
        source={local.source}
        sourceKey={local.key}
        preview={entry?.thumbnail ?? null}
        dragging={dragging}
        onBack={() => navigate('/explore')}
        // back to the /view page, which offers to open a file
        onCancel={() => setLocal(null)}
        onLeave={() => {
          setLocal(null);
          goBack();
        }}
        onSettled={(outcome, elementCount) => settle(local.source, outcome, elementCount)}
        onPickFile={openPicker}
        onOpenSample={() => openSample()}
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    );
  } else {
    page = (
      <SitePage onOpenFile={openPicker} onOpenSample={openSample} onDismissError={() => setSiteError(null)} dragging={dragging} error={siteError} route={route}>
        {route.name === 'view' && <OpenModel onOpenFile={openPicker} />}
        {route.name === 'home' && <Home onOpenFile={openPicker} />}
        {route.name === 'explore' && <Explore library={library.entries} onOpenLocal={openLocal} onOpenFile={openPicker} />}
        {route.name === 'walkthrough' && <Walkthrough />}
        {route.name === 'credits' && <Credits />}
        {route.name === 'blog' && <BlogIndex />}
        {route.name === 'post' && (post ? <BlogPost key={post.slug} post={post} /> : <NotFound what="We couldn't find that article." onOpenSample={() => openSample()} />)}
        {route.name === 'not-found' && <NotFound what="We couldn't find that page." onOpenSample={() => openSample()} />}
      </SitePage>
    );
  }

  // no WebGL 2, WebAssembly or module workers: the same error card as a bad file, never a blank canvas
  const unsupported = viewerPage ? capabilityProblem() : null;
  if (unsupported) {
    viewerPage = false;
    page = (
      <SitePage onOpenFile={openPicker} onOpenSample={openSample} onDismissError={goBack} dragging={dragging} error={{ title: "This browser can't show 3D models", hint: unsupported }} route={route}>
        <OpenModel onOpenFile={openPicker} />
      </SitePage>
    );
  }

  return (
    <ErrorBoundary>
      {page}
      {viewerPage && siteError && (
        <SiteError error={siteError} onOpenFile={openPicker} onOpenSample={() => openSample()} onDismiss={() => setSiteError(null)} />
      )}
      <ConsentBanner />
      <input
        ref={picker}
        type="file"
        accept={pickerAccept(ACCEPT_ATTRIBUTE)}
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) openFiles(files, 'browse');
        }}
      />
    </ErrorBoundary>
  );
}

function SitePage({
  children,
  onOpenFile,
  onOpenSample,
  onDismissError,
  dragging,
  error,
  route,
}: {
  children: ReactNode;
  onOpenFile: () => void;
  onOpenSample: () => void;
  onDismissError: () => void;
  dragging: boolean;
  error: SiteErrorInfo | null;
  route: Route;
}) {
  // landing pages warm the IFC engine in idle time, so the first file opens without a cold start
  const landing = route.name === 'home' || route.name === 'explore' || route.name === 'view';
  useEffect(() => (landing ? scheduleEngineWarmup() : undefined), [landing]);
  return (
    <div className="site" data-testid="site">
      <SiteNav onOpenFile={onOpenFile} route={route} />
      {error && <SiteError error={error} onOpenFile={onOpenFile} onOpenSample={onOpenSample} onDismiss={onDismissError} />}
      {children}
      {dragging && (
        <div className="site-drop">
          <div>
            Drop to open your IFC model
            <small>It stays on your device.</small>
          </div>
        </div>
      )}
    </div>
  );
}

type SiteErrorInfo = { title: string; hint?: string; sizeLimit?: boolean; file?: string };

/** Unsupported file: names the file and the format, then Back (dismiss, stay where you were), Open a sample, Try another file. */
function SiteError({ error, onOpenFile, onOpenSample, onDismiss }: { error: SiteErrorInfo; onOpenFile: () => void; onOpenSample: () => void; onDismiss: () => void }) {
  useEscape(true, onDismiss);
  // over the page, not in its flow: the hero would cover it, and it must not push the page down.
  // The size limit is not a failure: an info icon and a polite status, not a warning.
  return (
    <div className="drop-error site-error" role={error.sizeLimit ? 'status' : 'alert'} data-testid="site-error">
      <Icon name={error.sizeLimit ? 'info' : 'alert'} />
      <div>
        {error.file && <small className="site-error-file">{error.file}</small>}
        <b>{error.title}</b>
        {error.hint && <span>{error.hint}</span>}
        <div className="row">
          <button className="b ghost sm" onClick={onDismiss} data-testid="site-error-back">
            Back
          </button>
          {error.sizeLimit ? (
            <>
              <button className="b ghost sm" onClick={onOpenFile}>
                Try another file
              </button>
              <a className="b primary sm" href={SIZE_LIMIT_SIGNUP_URL} target="_blank" rel="noopener" onClick={trackSizeLimitSignup} data-testid="size-limit-signup">
                Sign up for SpatialSense
              </a>
            </>
          ) : (
            <>
              <button className="b ghost sm" onClick={onOpenSample}>
                Open a sample
              </button>
              <button className="b primary sm" onClick={onOpenFile}>
                Try another file
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** /view without a file (reload, shared link): nothing local to show, so offer to open one. Same layout as NotFound. */
function OpenModel({ onOpenFile }: { onOpenFile: () => void }) {
  return (
    <>
      <div className="site-wrap">
        <section className="sect" style={{ paddingTop: 80 }}>
          <h2>Open an IFC model.</h2>
          <p className="lede">IFC2X3, IFC4 and IFC4X3 files up to {MAX_IFC_LABEL}. The file is converted and shown in this browser and never uploaded.</p>
          <button className="b primary" style={{ marginTop: 24 }} onClick={onOpenFile}>
            Open your file
          </button>
        </section>
      </div>
      <SiteFooter />
    </>
  );
}

/** Unknown URL, sample or article: one heading, one line, a way home and a way into a model. */
function NotFound({ what, onOpenSample }: { what: string; onOpenSample: () => void }) {
  return (
    <>
      <div className="site-wrap">
        <section className="post" data-testid="not-found">
          <h1>Page not found</h1>
          <p className="lede">{what}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '28px 0 80px' }}>
            <AppLink to="/" className="b primary">
              Back to home
            </AppLink>
            <button className="b ghost" onClick={onOpenSample}>
              Open a sample
            </button>
          </div>
        </section>
      </div>
      <SiteFooter />
    </>
  );
}

/** A render error must never blank the app: show a recovery screen instead. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[bim-viewer] render error', error, info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="site" role="alert">
        <div className="site-wrap">
          <section className="sect" style={{ paddingTop: 100 }}>
            <h2>The viewer stopped working.</h2>
            <p className="lede">A part of the page failed to draw. Your files were not uploaded anywhere. Reload to try again.</p>
            <button className="b primary" style={{ marginTop: 24 }} onClick={() => location.assign('/')}>
              Reload
            </button>
          </section>
        </div>
      </div>
    );
  }
}
