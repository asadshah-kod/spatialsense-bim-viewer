import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** Routes: a tiny history-API router (no dependency). */
export type Route =
  | { name: 'home' }
  | { name: 'explore' }
  | { name: 'sample'; id: string }
  | { name: 'view' }
  | { name: 'walkthrough' }
  | { name: 'credits' }
  | { name: 'blog' }
  | { name: 'post'; slug: string }
  | { name: 'not-found'; path: string };

export function parseRoute(pathname: string): Route {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return { name: 'home' };
  if (p === '/explore') return { name: 'explore' };
  const m = /^\/explore\/([a-z0-9-]+)$/.exec(p);
  if (m) return { name: 'sample', id: m[1]! };
  if (p === '/view') return { name: 'view' };
  if (p === '/get-a-walkthrough') return { name: 'walkthrough' };
  if (p === '/credits') return { name: 'credits' };
  if (p === '/blog') return { name: 'blog' };
  const post = /^\/blog\/([a-z0-9-]+)$/.exec(p);
  if (post) return { name: 'post', slug: post[1]! };
  return { name: 'not-found', path: p };
}

export function routePath(r: Route): string {
  switch (r.name) {
    case 'home':
      return '/';
    case 'explore':
      return '/explore';
    case 'sample':
      return `/explore/${r.id}`;
    case 'view':
      return '/view';
    case 'walkthrough':
      return '/get-a-walkthrough';
    case 'credits':
      return '/credits';
    case 'blog':
      return '/blog';
    case 'post':
      return `/blog/${r.slug}`;
    default:
      return r.path;
  }
}

const listeners = new Set<() => void>();

/** Navigate, keeping query flags like ?internal=1 and ?perf. */
export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const keep = new URLSearchParams(location.search);
  const target = new URL(path, location.origin);
  for (const k of ['internal', 'perf', 'debug']) if (keep.has(k) && !target.searchParams.has(k)) target.searchParams.set(k, keep.get(k)!);
  const href = target.pathname + target.search + target.hash;
  // entries pushed here are marked, so goBack() knows the previous entry is this site
  if (opts.replace) history.replaceState(history.state, '', href);
  else history.pushState({ inApp: true }, '', href);
  listeners.forEach((l) => l());
  // site pages scroll inside .site, which is reused across routes: a new page opens at its top
  if (!target.hash) for (const el of [window, document.querySelector('.site')]) el?.scrollTo({ top: 0, behavior: 'instant' });
}

/** Back one page when the previous entry is this site; otherwise (a direct link) to the gallery. */
export function goBack(): void {
  if ((history.state as { inApp?: boolean } | null)?.inApp) history.back();
  else navigate('/explore', { replace: true });
}

/**
 * Navigate with a View Transition where supported: the clicked card image is named so the
 * browser morphs it into the viewer's poster. Plain navigation otherwise (and under reduced motion).
 */
export function navigateWithTransition(path: string, sharedEl?: Element | null): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) return navigate(path);
  if (sharedEl instanceof HTMLElement) sharedEl.style.viewTransitionName = 'scene-media';
  doc.startViewTransition(() => {
    if (sharedEl instanceof HTMLElement) sharedEl.style.viewTransitionName = '';
    // commit the new route synchronously so the transition snapshots the new page
    flushSync(() => navigate(path));
  });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.pathname));
  useEffect(() => {
    const update = () => setRoute(parseRoute(location.pathname));
    listeners.add(update);
    window.addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return route;
}

export interface PageMeta {
  title: string;
  description: string;
  image?: string;
  type?: 'website' | 'article';
  publishedTime?: string;
  modifiedTime?: string;
}

/** Per-route document metadata (title, description, canonical, Open Graph, Twitter, JSON-LD). */
export function applyMeta(meta: PageMeta, path: string, origin: string, jsonLd: Record<string, unknown>[] = []): void {
  document.title = meta.title;
  const set = (selector: string, attr: string, name: string, value: string) => {
    let el = document.head.querySelector<HTMLElement>(selector);
    if (!el) {
      el = document.createElement(selector.startsWith('link') ? 'link' : 'meta');
      el.setAttribute(attr, name);
      document.head.appendChild(el);
    }
    el.setAttribute(selector.startsWith('link') ? 'href' : 'content', value);
  };
  const url = origin + path;
  set('meta[name="description"]', 'name', 'description', meta.description);
  set('link[rel="canonical"]', 'rel', 'canonical', url);
  set('meta[property="og:title"]', 'property', 'og:title', meta.title);
  set('meta[property="og:description"]', 'property', 'og:description', meta.description);
  set('meta[property="og:url"]', 'property', 'og:url', url);
  set('meta[property="og:type"]', 'property', 'og:type', meta.type ?? 'website');
  // article times only on articles: remove them when leaving one
  for (const [prop, value] of [
    ['article:published_time', meta.publishedTime],
    ['article:modified_time', meta.modifiedTime],
  ] as const) {
    if (value) set(`meta[property="${prop}"]`, 'property', prop, value);
    else document.head.querySelector(`meta[property="${prop}"]`)?.remove();
  }
  set('meta[property="og:site_name"]', 'property', 'og:site_name', 'SpatialSense BIM Viewer');
  if (meta.image) {
    set('meta[property="og:image"]', 'property', 'og:image', origin + meta.image);
    set('meta[name="twitter:image"]', 'name', 'twitter:image', origin + meta.image);
  }
  set('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
  set('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
  set('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
  let ld = document.getElementById('route-jsonld');
  if (!ld) {
    ld = document.createElement('script');
    ld.id = 'route-jsonld';
    ld.setAttribute('type', 'application/ld+json');
    document.head.appendChild(ld);
  }
  ld.textContent = JSON.stringify(jsonLd);
}
