import type { IfcConvertRequest, IfcConvertResponse } from './ifcConvert.worker';

/**
 * Engine warm-up. On a cold visit, the first IFC waits for the converter worker (a 4 MB
 * module), web-ifc's wasm and the Fragments worker script to download and compile, which was
 * most of the 5 s QA measured for a 7 KB file. While a visitor is on a landing page we fetch
 * and compile them during idle time and keep the started converter worker for the first open.
 *
 * Never before the page has loaded, never on Save-Data or slow connections, and a spare
 * converter that nobody takes is terminated after SPARE_TTL_MS. A gallery model needs no
 * converter: when one starts downloading, a warm-up still fetching steps aside (on a slow link
 * the two downloads shared the bandwidth and the sample opened 2 s later).
 */

/** Served from public/engine/ (copied from node_modules by scripts/copy-assets.mjs). */
export const ENGINE_ASSETS = '/engine/';
export const FRAGMENTS_WORKER_URL = `${ENGINE_ASSETS}fragments-worker.mjs`;
const SPARE_TTL_MS = 3 * 60_000;

let spare: { worker: Worker; timer: number; warmed: boolean } | null = null;
let fragmentsScript: Promise<boolean> | null = null;

export function wasmPath(): string {
  return new URL(ENGINE_ASSETS, location.href).href;
}

/** The IFC converter worker: the warmed spare when there is one, else a new one. */
export function takeConverter(): Worker {
  const s = spare;
  if (s) {
    spare = null;
    window.clearTimeout(s.timer);
    return s.worker;
  }
  return newConverter();
}

/** A model download that needs no converter is starting: stop a warm-up that is still downloading. */
export function yieldWarmup(): void {
  if (!spare || spare.warmed) return;
  dropSpare(spare.worker);
}

function dropSpare(worker: Worker): void {
  if (spare?.worker !== worker) return;
  window.clearTimeout(spare.timer);
  spare = null;
  worker.terminate();
}

function newConverter(): Worker {
  return new Worker(new URL('./ifcConvert.worker.ts', import.meta.url), { type: 'module', name: 'ifc-convert' });
}

/**
 * Put the Fragments worker script in the HTTP cache, so a model load doesn't wait on it.
 * Resolves false when the script is missing (an SPA fallback page, a 404): that worker would
 * never start and the load would wait forever. A network error resolves true; the load reports it.
 */
export function prefetchFragmentsWorker(): Promise<boolean> {
  return (fragmentsScript ??= fetch(FRAGMENTS_WORKER_URL, { priority: 'low' } as RequestInit).then(
    async (r) => {
      await r.arrayBuffer();
      return r.ok && /javascript/i.test(r.headers.get('content-type') ?? '');
    },
    () => ((fragmentsScript = null), true),
  ));
}

/** Start the converter worker (its module and web-ifc's wasm) and fetch the Fragments worker. Idempotent. */
export function warmEngine(): void {
  if (!canWarm()) return;
  prefetchFragmentsWorker();
  if (spare) return;
  const worker = newConverter();
  worker.onerror = () => dropSpare(worker);
  worker.onmessage = (e: MessageEvent<IfcConvertResponse>) => {
    if (e.data.type === 'warmed' && spare?.worker === worker) spare.warmed = true;
  };
  worker.postMessage({ type: 'warm', wasmPath: wasmPath() } satisfies IfcConvertRequest);
  spare = { worker, timer: window.setTimeout(() => dropSpare(worker), SPARE_TTL_MS), warmed: false };
}

/**
 * Warm once the page has loaded and the main thread is idle. Call it from each landing page and
 * call the returned function on leaving: a warm-up that hasn't started by then never starts, so
 * it can't compete with a gallery model that is now downloading.
 */
export function scheduleEngineWarmup(): () => void {
  if (spare || !canWarm()) return () => {};
  let idleId = 0;
  let timer = 0;
  const run = () => warmEngine();
  const idle = () => {
    if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(run, { timeout: 3000 });
    else timer = window.setTimeout(run, 1200);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
  return () => {
    window.removeEventListener('load', idle);
    if (idleId) window.cancelIdleCallback(idleId);
    window.clearTimeout(timer);
  };
}

/** Skip the extra downloads when the visitor asked to save data or the connection is slow. */
function canWarm(): boolean {
  if (typeof Worker === 'undefined') return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (c?.saveData) return false;
  return !/(^|-)(2g|3g)$/.test(c?.effectiveType ?? '');
}
