import type { SceneSource } from '../../types/scene';
import { type FormatSpec, formatForName, shDegreeFromHeader, sniffMismatch, splatCountFromHeader, UnsupportedFormatError } from './formats';

/** Largest local single-file RAD we will read into memory (Spark needs the bytes for paged local files). */
export const MAX_LOCAL_RAD_BYTES = 1.8 * 1024 ** 3;

export function sourceName(src: SceneSource): string {
  return src.kind === 'file' ? src.file.name : src.name;
}

export function sourceSize(src: SceneSource): number | null {
  return src.kind === 'file' ? src.file.size : (src.sizeBytes ?? null);
}

/** Resolve the format and, for local files, sanity-check the first bytes. Throws UnsupportedFormatError. */
export async function resolveFormat(src: SceneSource): Promise<{ spec: FormatSpec; countHint: number | null; shHint: number | null }> {
  const spec = formatForName(sourceName(src));
  let head: Uint8Array | null = null;
  if (src.kind === 'file') {
    if (src.file.size === 0) throw new UnsupportedFormatError('This file is empty', 'Choose a different file.');
    head = new Uint8Array(await src.file.slice(0, 16384).arrayBuffer());
    const mismatch = sniffMismatch(spec, head);
    if (mismatch) throw new UnsupportedFormatError(`This doesn't look like a valid ${spec.label} file`, mismatch);
    if (spec.paged && src.file.size > MAX_LOCAL_RAD_BYTES) {
      throw new UnsupportedFormatError(
        'This RAD file is too large to open from disk',
        'Local RAD files are read into memory. Host it and open it from a URL so Spark can stream it with range requests.',
      );
    }
  }
  if (!head && src.kind === 'url' && !spec.paged && spec.id !== 'splat') head = await fetchHead(src.url).catch(() => null);
  const shHead = spec.id === 'spz' && head ? await gunzipHead(head).catch(() => null) : head;
  return { spec, countHint: splatCountFromHeader(spec, sourceSize(src), head), shHint: shDegreeFromHeader(spec, shHead) };
}

/** First 64 KB of a remote file (Range request; falls back to reading the first chunk). */
async function fetchHead(url: string): Promise<Uint8Array> {
  // no-store: a cached partial response must never be served to Spark's full download
  const res = await fetch(url, { headers: { Range: 'bytes=0-65535' }, cache: 'no-store' });
  const reader = res.body!.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  return value ?? new Uint8Array();
}

/** Decompress just the start of a gzip stream (enough for a header). */
async function gunzipHead(gz: Uint8Array, want = 64): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(gz)).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  while (n < want) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done || !value) break;
    chunks.push(value);
    n += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

/** Read a local file into memory with progress, chunk by chunk (never blocks for long). */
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

/** Turn whatever Spark or the network threw into something a person can act on. */
export function describeLoadError(err: unknown, spec: FormatSpec | null): { title: string; detail: string; hint?: string } {
  if (err instanceof UnsupportedFormatError) return { title: err.title, detail: '', hint: err.hint };
  const msg = err instanceof Error ? err.message : String(err);
  if (/Chunked RAD file not supported with fileBytes/i.test(msg)) {
    return {
      title: 'This RAD scene is split into chunk files',
      detail: msg,
      hint: 'A chunked RAD (.rad header + .radc chunks) can only stream from a URL. Host the folder and open the .rad URL, or export a single-file .rad.',
    };
  }
  if (/failed to fetch|networkerror|load failed|http(?:\s|_)?\d{3}|status/i.test(msg)) {
    return { title: "Couldn't download the scene", detail: msg, hint: 'Check your connection, or that the URL allows cross-origin requests (CORS).' };
  }
  if (/out of memory|allocation|array buffer allocation|invalid array length/i.test(msg)) {
    return { title: 'Not enough memory to open this scene', detail: msg, hint: 'Close other tabs, or try a compressed (.spz) or level-of-detail (.rad) version.' };
  }
  return {
    title: spec ? `Spark couldn't decode this ${spec.label} file` : "This scene couldn't be opened",
    detail: msg,
    hint: 'The file may be truncated or use a variant the renderer does not understand.',
  };
}
