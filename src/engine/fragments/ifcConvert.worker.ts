// ifcConvert.worker.ts — converts an IFC file to ThatOpen fragment bytes off the
// main thread, so the heavy web-ifc WASM parse never freezes the UI.
//
// Input : { type:'warm', wasmPath }                     (fetch + compile web-ifc.wasm ahead of use)
//         { type:'convert', buffer: ArrayBuffer, wasmPath }  (raw IFC, transferred in)
// Output: { type:'warmed' } | { type:'progress', progress } | { type:'done', frag } | { type:'error', reason }
//         (frag bytes transferred out)

import * as FRAGS from '@thatopen/fragments';

import { stepStructureProblem } from '../loaders/stepCheck';

export type IfcConvertRequest =
  | {
      type: 'warm';
      /** Absolute URL of the folder that holds web-ifc.wasm, e.g. "https://…/engine/". */
      wasmPath: string;
    }
  | { type: 'convert'; buffer: ArrayBuffer; wasmPath: string };

/** Why a conversion failed, as an allow-listed code: raw parser messages never leave the worker. */
export type ConvertFailure = 'ifc_truncated' | 'parser_abort' | 'out_of_memory' | 'schema_unknown' | 'conversion_failed';

export type IfcConvertResponse =
  | { type: 'warmed' }
  | { type: 'progress'; progress: number }
  | { type: 'done'; frag: Uint8Array }
  | { type: 'error'; reason: ConvertFailure };

let warmed: Promise<unknown> | null = null;

function fail(reason: ConvertFailure): void {
  self.postMessage({ type: 'error', reason } satisfies IfcConvertResponse);
}

function failureOf(err: unknown): ConvertFailure {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/abort/i.test(msg)) return 'parser_abort';
  if (/out of memory|allocation|invalid array length|memory access out of bounds/i.test(msg)) return 'out_of_memory';
  if (/schema not recognized/i.test(msg)) return 'schema_unknown';
  return 'conversion_failed';
}

// a wasm abort can surface outside the awaited chain: report it instead of going quiet
self.addEventListener('unhandledrejection', (e) => fail(failureOf(e.reason)));

self.onmessage = async (e: MessageEvent<IfcConvertRequest>) => {
  const req = e.data;
  if (req.type === 'warm') {
    // fills the HTTP cache and Chrome's compiled-wasm cache for the importer's own fetch
    warmed ??= WebAssembly.compileStreaming(fetch(`${req.wasmPath}web-ifc.wasm`)).catch(() => null);
    await warmed;
    self.postMessage({ type: 'warmed' } satisfies IfcConvertResponse);
    return;
  }
  const bytes = new Uint8Array(req.buffer);
  // web-ifc runs on for 10 s+ and then aborts on these; fail in milliseconds instead
  if (stepStructureProblem(bytes)) return fail('ifc_truncated');
  try {
    const importer = new FRAGS.IfcImporter();
    importer.wasm = { absolute: true, path: req.wasmPath };
    const frag = await importer.process({
      bytes,
      progressCallback: (progress: number) =>
        self.postMessage({ type: 'progress', progress } satisfies IfcConvertResponse),
    });
    // frag is a Uint8Array — transfer its buffer to avoid a copy.
    self.postMessage({ type: 'done', frag } satisfies IfcConvertResponse, {
      transfer: [frag.buffer],
    });
  } catch (err) {
    fail(failureOf(err));
  }
};
