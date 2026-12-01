import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from './components/common/Icon';
import { BlogIndex, BlogPost } from './components/site/Blog';
import { Credits, Explore, Walkthrough } from './components/site/Explore';
import { ConsentBanner } from './components/site/ConsentBanner';
import { Home } from './components/site/Home';
import { SiteNav } from './components/site/SiteChrome';
import { Viewer } from './components/viewer/Viewer';
import { postBySlug } from './content/blog';
import { sampleById } from './content/samples';
import { jsonLdFor, pageSeo, siteOrigin } from './content/seo';
import { scheduleEngineWarmup } from './engine/fragments/warmup';
import { ACCEPT_ATTRIBUTE, checkSize, formatForName, MAX_IFC_MB, UnsupportedFormatError } from './engine/loaders/formats';
import { sizeBucket, track } from './growth/events';
import { useFileDrop } from './hooks/useFileDrop';
import { keyFor, useSceneLibrary } from './hooks/useSceneLibrary';
import { applyMeta, goBack, navigate, type Route, routePath, useRoute } from './router';
import type { SceneSource } from './types/scene';

const SITE_URL = siteOrigin(import.meta.env.VITE_SITE_URL);

export function App() {
  const route = useRoute();
  const library = useSceneLibrary();
  const [local, setLocal] = useState<{ source: SceneSource; key: string } | null>(null);
  const [siteError, setSiteError] = useState<{ title: string; hint?: string } | null>(null);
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
      for (const file of files) {
        try {
          const spec = formatForName(file.name);
          checkSize(file.size);
          track('file_load_started', { format: spec.id, size_bucket: sizeBucket(file.size), source: how });
          openLocal({ kind: 'file', file });
          return;
        } catch (e) {
          if (e instanceof UnsupportedFormatError && !firstError) firstError = e;
        }
      }
      track('file_load_failed', { reason_code: 'unsupported_format', source: how });
      setSiteError(firstError ? { title: firstError.title, hint: firstError.hint } : { title: "That file can't be opened" });
      if (route.name === 'view' || route.name === 'sample') navigate('/');
    },
    [openLocal, route.name],
  );

  const dragging = useFileDrop((f) => openFiles(f, 'drop'));
  const openPicker = useCallback(() => picker.current?.click(), []);
  const onThumbnail = useCallback((key: string, dataUrl: string) => update(key, { thumbnail: dataUrl }), [update]);
  const onSceneFacts = useCallback((key: string, elementCount: number | null) => update(key, { elementCount }), [update]);

  const post = route.name === 'post' ? postBySlug(route.slug) : undefined;
  let page: ReactNode;
  if (route.name === 'sample') {
    const sample = sampleById(route.id);
    const variant = new URLSearchParams(location.search).get('variant');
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
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    ) : (
      <SitePage onOpenFile={openPicker} dragging={dragging} error={siteError} route={route}>
        <NotFound what="That model isn't in the gallery." />
      </SitePage>
    );
  } else if (route.name === 'view' && local) {
    const entry = library.entries.find((e) => e.key === local.key);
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
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    );
  } else {
    page = (
      <SitePage onOpenFile={openPicker} dragging={dragging} error={siteError} route={route}>
        {route.name === 'view' && <OpenModel onOpenFile={openPicker} />}
        {route.name === 'home' && <Home onOpenFile={openPicker} />}
        {route.name === 'explore' && <Explore library={library.entries} onOpenLocal={openLocal} onOpenFile={openPicker} />}
        {route.name === 'walkthrough' && <Walkthrough />}
        {route.name === 'credits' && <Credits />}
        {route.name === 'blog' && <BlogIndex />}
        {route.name === 'post' && (post ? <BlogPost key={post.slug} post={post} /> : <NotFound what="We couldn't find that article." />)}
        {route.name === 'not-found' && <NotFound what="We couldn't find that page." />}
      </SitePage>
    );
  }

  return (
    <ErrorBoundary>
      {page}
      <ConsentBanner />
      <input
        ref={picker}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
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

function SitePage({ children, onOpenFile, dragging, error, route }: { children: ReactNode; onOpenFile: () => void; dragging: boolean; error: { title: string; hint?: string } | null; route: Route }) {
  // landing pages warm the IFC engine in idle time, so the first file opens without a cold start
  const landing = route.name === 'home' || route.name === 'explore' || route.name === 'view';
  useEffect(() => (landing ? scheduleEngineWarmup() : undefined), [landing]);
  return (
    <div className="site" data-testid="site">
      <SiteNav onOpenFile={onOpenFile} route={route} />
      {error && (
        <div className="site-wrap">
          <div className="drop-error site-error" role="alert">
            <Icon name="alert" />
            <div>
              <b>{error.title}</b>
              {error.hint && <span>{error.hint}</span>}
            </div>
          </div>
        </div>
      )}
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

/** /view without a file (reload, shared link): nothing local to show, so offer to open one. Same layout as NotFound. */
function OpenModel({ onOpenFile }: { onOpenFile: () => void }) {
  return (
    <div className="site-wrap">
      <section className="sect" style={{ paddingTop: 80 }}>
        <h2>Open an IFC model.</h2>
        <p className="lede">IFC2X3, IFC4 and IFC4X3 files up to {MAX_IFC_MB} MB. The file is converted and shown in this browser and never uploaded.</p>
        <button className="b primary" style={{ marginTop: 24 }} onClick={onOpenFile}>
          Open your file
        </button>
      </section>
    </div>
  );
}

function NotFound({ what }: { what: string }) {
  return (
    <div className="site-wrap">
      <section className="sect" style={{ paddingTop: 80 }}>
        <h2>{what}</h2>
        <p className="lede">Try the gallery, or open an IFC model from your computer.</p>
        <button className="b primary" style={{ marginTop: 24 }} onClick={() => navigate('/explore')}>
          Explore the gallery
        </button>
      </section>
    </div>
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
            <h2>Something went wrong.</h2>
            <p className="lede">The viewer hit an unexpected error. Your files were not uploaded anywhere. Reload to try again.</p>
            <button className="b primary" style={{ marginTop: 24 }} onClick={() => location.assign('/')}>
              Reload
            </button>
          </section>
        </div>
      </div>
    );
  }
}
