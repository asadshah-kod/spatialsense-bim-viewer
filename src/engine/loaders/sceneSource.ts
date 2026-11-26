import type { SceneSource } from '../../types/scene';
import { checkSize, type FormatSpec, formatForName, schemaFromHeader, sniffMismatch, UnsupportedFormatError } from './formats';

/** Enough of the STEP header to find FILE_SCHEMA, even after long FILE_DESCRIPTION blocks. */
const HEAD_BYTES = 64 * 1024;

export function sourceName(src: SceneSource): string {
  return src.kind === 'file' ? src.file.name : src.name;
}

export function sourceSize(src: SceneSource): number | null {
  return src.kind === 'file' ? src.file.size : (src.sizeBytes ?? null);
}

/**
 * Resolve the format and, for local files, check the size cap (before reading anything) and
 * sniff the header. Throws UnsupportedFormatError.
 */
export async function resolveFormat(src: SceneSource): Promise<{ spec: FormatSpec; schema: string | null }> {
  const spec = formatForName(sourceName(src));
  if (src.kind === 'url') return { spec, schema: src.prebuilt?.schema ?? null };
  checkSize(src.file.size);
  const head = new Uint8Array(await src.file.slice(0, HEAD_BYTES).arrayBuffer());
  const mismatch = sniffMismatch(spec, head);
  if (mismatch) throw new UnsupportedFormatError(`This doesn't look like a valid ${spec.label} file`, mismatch);
  return { spec, schema: schemaFromHeader(head) };
}

/** Read a local file in chunks so progress is real, and stop early if the load was superseded. */
export async function readFileWithProgress(file: File, onProgress: (loaded: number) => void, isStale: () => boolean): Promise<Uint8Array> {
  const out = new Uint8Array(file.size);
  const reader = file.stream().getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (isStale()) {
      await reader.cancel();
      throw new DOMException('superseded', 'AbortError');
    }
    if (done) break;
    out.set(value, offset);
    offset += value.byteLength;
    onProgress(offset);
  }
  return out;
}

/** Download a URL with streamed progress. `total` falls back to Content-Length. */
export async function fetchWithProgress(
  url: string,
  signal: AbortSignal,
  onProgress: (loaded: number, total: number | null) => void,
): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${new URL(url, location.href).pathname}`);
  const length = Number(res.headers.get('content-length')) || null;
  // Content-Length of a compressed response is the compressed size; only trust it when identity
  const total = length && !res.headers.get('content-encoding') ? length : null;
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onProgress(buf.byteLength, buf.byteLength);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Turn whatever the importer, the fragments worker or the network threw into something a person can act on. */
export function describeLoadError(err: unknown): { title: string; detail: string; hint?: string } {
  if (err instanceof UnsupportedFormatError) return { title: err.title, detail: '', hint: err.hint };
  const msg = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed|http(?:\s|_)?\d{3}|status/i.test(msg)) {
    return { title: "Couldn't download the model", detail: msg, hint: 'Check your connection and try again.' };
  }
  if (/out of memory|allocation|array buffer allocation|invalid array length|memory access out of bounds/i.test(msg)) {
    return {
      title: 'Not enough memory to open this model',
      detail: msg,
      hint: 'Close other tabs and try again. SpatialSense converts large models once on the server and streams them.',
    };
  }
  if (/no renderable|no geometry|empty model/i.test(msg)) {
    return { title: 'This IFC has no 3D geometry', detail: msg, hint: 'It may hold only data (properties, schedules) or use geometry types the converter does not read.' };
  }
  return {
    title: "This IFC couldn't be converted",
    detail: msg,
    hint: 'The file may be truncated, or use an IFC variant the open-source converter (web-ifc) does not read.',
  };
}
