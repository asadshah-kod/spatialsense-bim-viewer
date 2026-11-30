import { yieldWarmup } from '../fragments/warmup';
import { fetchWithProgress } from './sceneSource';

/**
 * Gallery models fetched on intent (a card hovered, focused or touched), so the download is
 * under way before the click. A pre-converted sample is a single 0.01–3.7 MB `.frag` whose
 * download was most of the time to first frame on a slow link. The viewer takes the bytes
 * (and the progress so far) instead of fetching again; only the two latest intents are kept.
 */
interface Pending {
  bytes: Promise<Uint8Array>;
  controller: AbortController;
  loaded: number;
  total: number | null;
  onProgress: ((loaded: number, total: number | null) => void) | null;
}

const KEEP = 2;
const pending = new Map<string, Pending>();

export function prefetchModel(url: string): void {
  if (pending.has(url) || !worthPrefetching()) return;
  yieldWarmup();
  const controller = new AbortController();
  const p: Pending = { bytes: Promise.resolve(new Uint8Array()), controller, loaded: 0, total: null, onProgress: null };
  p.bytes = fetchWithProgress(url, controller.signal, (loaded, total) => {
    p.loaded = loaded;
    p.total = total;
    p.onProgress?.(loaded, total);
  });
  // nobody may take it: never an unhandled rejection
  p.bytes.catch(() => pending.get(url) === p && pending.delete(url));
  pending.set(url, p);
  while (pending.size > KEEP) {
    const [oldest, old] = pending.entries().next().value!;
    old.controller.abort();
    pending.delete(oldest);
  }
}

/** The prefetched bytes for `url`, reporting progress from here on, or null to fetch normally. */
export function takePrefetched(url: string, onProgress: (loaded: number, total: number | null) => void): Promise<Uint8Array> | null {
  const p = pending.get(url);
  if (!p) return null;
  pending.delete(url);
  p.onProgress = onProgress;
  if (p.loaded) onProgress(p.loaded, p.total);
  return p.bytes;
}

function worthPrefetching(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !c?.saveData;
}
