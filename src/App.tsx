import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from './components/common/Icon';
import { Credits, Explore, Walkthrough } from './components/site/Explore';
import { Home } from './components/site/Home';
import { SiteNav } from './components/site/SiteChrome';
import { Viewer } from './components/viewer/Viewer';
import { sampleById } from './content/samples';
import { ACCEPT_ATTRIBUTE, extensionOf, formatForName, UnsupportedFormatError } from './engine/loaders/formats';
import { sizeBucket, track } from './growth/events';
import { useFileDrop } from './hooks/useFileDrop';
import { useSceneLibrary } from './hooks/useSceneLibrary';
import { applyMeta, navigate, type Route, routePath, useRoute } from './router';
import type { SceneSource } from './types/scene';

const SITE_DESC = 'Open Gaussian Splat files (.rad, .splat, .ply, .spz, .ksplat, .sog) in your browser. No account, no installation; local files stay on your device.';

function metaFor(route: Route): { title: string; description: string; image?: string } {
  switch (route.name) {
    case 'home':
      return { title: 'Gaussian Splat Viewer: explore the world in 3D | SpatialSense', description: SITE_DESC, image: '/posters/bmw-m235.jpg' };
    case 'explore':
      return { title: 'Gallery: Gaussian Splat scenes in 3D | SpatialSense', description: 'Explore objects, art, architecture, vehicles, nature and cities captured as Gaussian Splats, live in your browser.', image: '/posters/angel.jpg' };
    case 'sample': {
      const s = sampleById(route.id);
      return s
        ? { title: `${s.title} · Gaussian Splat | SpatialSense`, description: s.description, image: s.poster }
        : { title: 'Scene not found | SpatialSense', description: SITE_DESC };
    }
    case 'walkthrough':
      return { title: 'Get a SpatialSense walkthrough', description: 'See your project in SpatialSense: sharing, BIM overlay, measurement and progress tracking.' };
    case 'credits':
      return { title: 'Scene credits | SpatialSense', description: 'Authors and licences of the Gaussian Splat scenes in the SpatialSense gallery.' };
    case 'view':
      return { title: 'Viewer | SpatialSense Splat Studio', description: SITE_DESC };
    default:
      return { title: 'Page not found | SpatialSense', description: SITE_DESC };
  }
}

export function App() {
  const route = useRoute();
  const library = useSceneLibrary();
  const [local, setLocal] = useState<{ source: SceneSource; key: string } | null>(null);
  const [siteError, setSiteError] = useState<{ title: string; hint?: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { remember, update } = library;

  useEffect(() => applyMeta(metaFor(route), routePath(route)), [route]);

  const openLocal = useCallback(
    (source: SceneSource) => {
      setSiteError(null);
      setLocal({ source, key: remember(source) });
      navigate('/view');
    },
    [remember],
  );

  const openFiles = useCallback(
    (files: File[], how: 'drop' | 'browse') => {
      let firstError: UnsupportedFormatError | null = null;
      for (const file of files) {
        try {
          const spec = formatForName(file.name);
          track('file_load_started', { format: spec.id, size_bucket: sizeBucket(file.size), source: how });
          openLocal({ kind: 'file', file });
          return;
        } catch (e) {
          if (e instanceof UnsupportedFormatError && !firstError) firstError = e;
        }
      }
      if (files.some((f) => extensionOf(f.name) === 'radc')) {
        firstError = new UnsupportedFormatError(
          'Chunked RAD scenes stream from a URL',
          'Dropping .radc chunks from disk is not supported by Spark. Open the hosted .rad URL, or export a single-file .rad.',
        );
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
  const onSceneFacts = useCallback((key: string, totalSplats: number | null) => update(key, { totalSplats }), [update]);

  // /view without a file (reload, shared link): there's nothing local to show, go home
  useEffect(() => {
    if (route.name === 'view' && !local) navigate('/', { replace: true });
  }, [route.name, local]);

  let page: ReactNode;
  if (route.name === 'sample') {
    const sample = sampleById(route.id);
    const variant = new URLSearchParams(location.search).get('variant');
    page = sample ? (
      <Viewer
        key={`sample:${sample.id}:${variant ?? ''}`}
        source={variant !== 'full' && sample.preview ? sample.preview : sample.source}
        upgradeTo={variant === 'preview' || variant === 'full' || !sample.preview ? undefined : sample.source}
        upright={sample.upright ?? true}
        sourceKey={`sample:${sample.id}`}
        preview={sample.poster}
        dragging={dragging}
        sample={sample}
        onBack={() => navigate('/explore')}
        onPickFile={openPicker}
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    ) : (
      <SitePage onOpenFile={openPicker} dragging={dragging} error={siteError} route={route}>
        <NotFound what="That scene isn't in the gallery." />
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
        onPickFile={openPicker}
        onThumbnail={onThumbnail}
        onSceneFacts={onSceneFacts}
      />
    );
  } else {
    page = (
      <SitePage onOpenFile={openPicker} dragging={dragging} error={siteError} route={route}>
        {route.name === 'home' && <Home onOpenFile={openPicker} />}
        {route.name === 'explore' && <Explore library={library.entries} onOpenLocal={openLocal} onOpenFile={openPicker} />}
        {route.name === 'walkthrough' && <Walkthrough />}
        {route.name === 'credits' && <Credits />}
        {route.name === 'not-found' && <NotFound what="We couldn't find that page." />}
      </SitePage>
    );
  }

  return (
    <ErrorBoundary>
      {page}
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
            Drop to open your Gaussian Splat
            <small>It stays on your device.</small>
          </div>
        </div>
      )}
    </div>
  );
}

function NotFound({ what }: { what: string }) {
  return (
    <div className="site-wrap">
      <section className="sect" style={{ paddingTop: 80 }}>
        <h2>{what}</h2>
        <p className="lede">Try the gallery, or open a Gaussian Splat from your computer.</p>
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
    console.error('[splat-studio] render error', error, info.componentStack);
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
