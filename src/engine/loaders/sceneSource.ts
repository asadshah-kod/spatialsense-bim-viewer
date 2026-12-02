import type { SceneSource } from '../../types/scene';
import { isMobileDevice } from '../../platform';
import { checkSize, type FormatSpec, formatForName, schemaFromHeader, sizeLimitError, sniffMismatch, UnsupportedFormatError } from './formats';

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
  checkSize(src.file.size, isMobileDevice());
  const head = new Uint8Array(await src.file.slice(0, HEAD_BYTES).arrayBuffer());
  const mismatch = sniffMismatch(spec, head);
  // plain words up front; the technical reason waits behind "Show details"
  if (mismatch) throw new UnsupportedFormatError(`This file couldn't be read as ${spec.label}`, 'It may have been renamed from another format, or be damaged. Try exporting it again as IFC from your BIM tool.', false, mismatch);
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

/**
 * Why a load failed, as an allow-listed code. It goes to analytics (`reason_code`); the person
 * sees only the plain title and hint, never a library name or a raw parser message.
 */
export type LoadErrorReason =
  | 'unsupported_format'
  | 'ifc_truncated'
  | 'parser_abort'
  | 'schema_unknown'
  | 'conversion_failed'
  | 'converter_crashed'
  | 'engine_unavailable'
  | 'empty_model'
  | 'no_geometry'
  | 'out_of_memory'
  | 'size_limit'
  | 'network';

/** A failure whose cause is already known (the converter worker, the facts read after loading). */
export class LoadFailure extends Error {
  readonly reason: LoadErrorReason;
  constructor(reason: LoadErrorReason) {
    super(reason);
    this.name = 'LoadFailure';
    this.reason = reason;
  }
}

export interface LoadErrorCopy {
  title: string;
  hint?: string;
  reason: LoadErrorReason;
  sizeLimit?: boolean;
  /** Technical reason, shown only under "Show details". */
  detail?: string;
}

const UNREADABLE = { title: "This IFC file couldn't be read", hint: 'The file looks damaged or incomplete. Try exporting it again from your BIM tool.' };

/** Turn whatever the converter, the fragments worker or the network threw into words a person can act on. */
export function describeLoadError(err: unknown): LoadErrorCopy {
  if (err instanceof UnsupportedFormatError) return { title: err.title, hint: err.hint, reason: err.sizeLimit ? 'size_limit' : 'unsupported_format', sizeLimit: err.sizeLimit, detail: err.detail };
  const reason = err instanceof LoadFailure ? err.reason : reasonOf(err);
  // conversion ran out of memory: the file is too big for this browser, so show the size card
  if (reason === 'out_of_memory') return describeLoadError(sizeLimitError());
  switch (reason) {
    case 'network':
      return { title: "Couldn't download the model", hint: 'Check your connection and try again.', reason };
    case 'engine_unavailable':
      return { title: "The viewer couldn't start", hint: 'Part of the viewer did not load. Reload the page and try again.', reason };
    case 'no_geometry':
      return { title: 'This IFC has no 3D geometry', hint: 'It may hold only data (properties, schedules) or use geometry types the viewer does not read.', reason };
    default:
      return { ...UNREADABLE, reason };
  }
}

function reasonOf(err: unknown): LoadErrorReason {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/failed to fetch|networkerror|load failed|http(?:\s|_)?\d{3}/i.test(msg)) return 'network';
  if (/out of memory|allocation|invalid array length|memory access out of bounds/i.test(msg)) return 'out_of_memory';
  if (/abort/i.test(msg)) return 'parser_abort';
  return 'conversion_failed';
}
