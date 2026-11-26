// ifcConvert.worker.ts — converts an IFC file to ThatOpen fragment bytes off the
// main thread, so the heavy web-ifc WASM parse never freezes the UI.
//
// Input : { buffer: ArrayBuffer, wasmPath: string }  (raw IFC, transferred in)
// Output: { type:'progress', progress } | { type:'done', frag } | { type:'error', message }
//         (frag bytes transferred out)

import * as FRAGS from '@thatopen/fragments';

export interface IfcConvertRequest {
  buffer: ArrayBuffer;
  /** Absolute URL of the folder that holds web-ifc.wasm, e.g. "https://…/engine/". */
  wasmPath: string;
}

export type IfcConvertResponse =
  | { type: 'progress'; progress: number }
  | { type: 'done'; frag: Uint8Array }
  | { type: 'error'; message: string };

self.onmessage = async (e: MessageEvent<IfcConvertRequest>) => {
  const { buffer, wasmPath } = e.data;
  try {
    const importer = new FRAGS.IfcImporter();
    importer.wasm = { absolute: true, path: wasmPath };
    const frag = await importer.process({
      bytes: new Uint8Array(buffer),
      progressCallback: (progress: number) =>
        self.postMessage({ type: 'progress', progress } satisfies IfcConvertResponse),
    });
    // frag is a Uint8Array — transfer its buffer to avoid a copy.
    self.postMessage({ type: 'done', frag } satisfies IfcConvertResponse, {
      transfer: [frag.buffer],
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'IFC conversion failed',
    } satisfies IfcConvertResponse);
  }
};
