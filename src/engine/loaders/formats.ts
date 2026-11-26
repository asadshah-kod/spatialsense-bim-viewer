import type { FormatId } from '../../types/scene';

/**
 * Format registry: the one place that decides what Splat Studio can open.
 * Every entry here is a format Spark 2.0.0 genuinely decodes (SplatFileType enum:
 * ply, spz, splat, ksplat, pcsogs, pcsogszip, rad). Add new formats here.
 */
export interface FormatSpec {
  id: FormatId;
  label: string;
  extensions: string[];
  /** Spark SplatFileType string value. */
  sparkType: 'ply' | 'spz' | 'splat' | 'ksplat' | 'rad' | 'pcsogszip';
  /** Paged level-of-detail streaming (only RAD). */
  paged: boolean;
  /** Can carry spherical harmonics. */
  sh: boolean;
  description: string;
}

export const FORMATS: FormatSpec[] = [
  {
    id: 'rad',
    label: 'RAD',
    extensions: ['rad'],
    sparkType: 'rad',
    paged: true,
    sh: true,
    description: 'Spark level-of-detail streaming format. Shows the coarse scene first, then refines.',
  },
  {
    id: 'splat',
    label: 'SPLAT',
    extensions: ['splat'],
    sparkType: 'splat',
    paged: false,
    sh: false,
    description: 'Compact 32-byte-per-splat format. Colour only, no spherical harmonics.',
  },
  {
    id: 'ply',
    label: 'PLY',
    extensions: ['ply'],
    sparkType: 'ply',
    paged: false,
    sh: true,
    description: 'Standard 3DGS training output (Inria, gsplat, Lichtfeld, Nerfstudio).',
  },
  {
    id: 'spz',
    label: 'SPZ',
    extensions: ['spz'],
    sparkType: 'spz',
    paged: false,
    sh: true,
    description: 'Niantic compressed splats. Small files, keeps spherical harmonics.',
  },
  {
    id: 'ksplat',
    label: 'KSPLAT',
    extensions: ['ksplat'],
    sparkType: 'ksplat',
    paged: false,
    sh: true,
    description: 'mkkellogg GaussianSplats3D compressed format.',
  },
  {
    id: 'sog',
    label: 'SOG',
    extensions: ['sog'],
    sparkType: 'pcsogszip',
    paged: false,
    sh: true,
    description: 'PlayCanvas / SuperSplat bundled SOG archive (single .sog file).',
  },
];

/** Formats people commonly try that are *not* Gaussian splats, with a friendly explanation. */
const KNOWN_UNSUPPORTED: Record<string, { title: string; hint: string }> = {
  las: { title: 'LAS is a point cloud, not a Gaussian Splat', hint: 'Open LAS/LAZ files in the SpatialSense point cloud viewer.' },
  laz: { title: 'LAZ is a point cloud, not a Gaussian Splat', hint: 'Open LAS/LAZ files in the SpatialSense point cloud viewer.' },
  e57: { title: 'E57 is a laser-scan format, not a Gaussian Splat', hint: 'Convert scans to a point cloud viewer, or train a splat from imagery.' },
  pcd: { title: 'PCD is a point cloud, not a Gaussian Splat', hint: 'Use a point cloud viewer for PCD data.' },
  ifc: { title: 'IFC is a BIM model, not a Gaussian Splat', hint: 'Open IFC models in the SpatialSense BIM viewer.' },
  glb: { title: 'GLB is a mesh model, not a Gaussian Splat', hint: 'Splat Studio opens .rad, .splat, .ply, .spz, .ksplat and .sog files.' },
  gltf: { title: 'glTF is a mesh model, not a Gaussian Splat', hint: 'Splat Studio opens .rad, .splat, .ply, .spz, .ksplat and .sog files.' },
  obj: { title: 'OBJ is a mesh model, not a Gaussian Splat', hint: 'Splat Studio opens .rad, .splat, .ply, .spz, .ksplat and .sog files.' },
  radc: {
    title: 'This is a RAD chunk, not the scene itself',
    hint: 'Chunked RAD scenes (.rad header + .radc chunks) stream from a URL. Open the .rad header from its hosted URL, or export a single-file .rad.',
  },
  lcc: { title: 'LCC (XGRIDS) is not supported by the Spark renderer', hint: 'Export the scene as PLY or SPZ and open that instead.' },
  zip: { title: 'ZIP archives are not opened directly', hint: 'Unzip first. A PlayCanvas SOG bundle should be opened as a single .sog file.' },
};

export class UnsupportedFormatError extends Error {
  readonly title: string;
  readonly hint: string;
  constructor(title: string, hint: string) {
    super(title);
    this.name = 'UnsupportedFormatError';
    this.title = title;
    this.hint = hint;
  }
}

export function extensionOf(name: string): string {
  const clean = name.split(/[?#]/)[0] ?? name;
  const slash = clean.lastIndexOf('/');
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function formatForName(name: string): FormatSpec {
  const ext = extensionOf(name);
  const spec = FORMATS.find((f) => f.extensions.includes(ext));
  if (spec) return spec;
  const known = KNOWN_UNSUPPORTED[ext];
  if (known) throw new UnsupportedFormatError(known.title, known.hint);
  throw new UnsupportedFormatError(
    ext ? `.${ext} files can't be opened here` : "This file has no extension, so its format can't be identified",
    `Splat Studio opens ${supportedExtensionsLabel()} Gaussian Splat files.`,
  );
}

export function supportedExtensionsLabel(): string {
  const exts = FORMATS.flatMap((f) => f.extensions.map((e) => `.${e}`));
  return `${exts.slice(0, -1).join(', ')} and ${exts[exts.length - 1]}`;
}

export const ACCEPT_ATTRIBUTE = FORMATS.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');

/**
 * Cheap content sniffing for local files, to catch renamed or corrupt files before handing
 * them to Spark. It only rejects what is clearly wrong and lets anything ambiguous through.
 */
export function sniffMismatch(spec: FormatSpec, head: Uint8Array): string | null {
  const ascii = (n: number) => String.fromCharCode(...head.subarray(0, Math.min(n, head.length)));
  const isGzip = head[0] === 0x1f && head[1] === 0x8b;
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  switch (spec.id) {
    case 'ply':
      if (!ascii(3).startsWith('ply')) return 'This file does not start with a PLY header.';
      if (head.length > 64) {
        const header = new TextDecoder().decode(head.subarray(0, Math.min(head.length, 16384)));
        const end = header.indexOf('end_header');
        if (end > 0 && !/property\s+\w+\s+(scale_0|f_dc_0|opacity)/.test(header.slice(0, end))) {
          return 'This PLY has no Gaussian properties (scale, opacity, colour). It looks like a plain point cloud or mesh.';
        }
      }
      return null;
    case 'spz':
      return isGzip || head.length < 2 ? null : 'SPZ files are gzip-compressed, but this file is not.';
    case 'sog':
      return isZip || head.length < 2 ? null : 'A .sog bundle is a ZIP archive, but this file is not.';
    case 'splat':
      if (ascii(3) === 'ply') return 'This is a PLY file with a .splat extension. Rename it to .ply.';
      if (isGzip) return 'This looks gzip-compressed. Is it an .spz file?';
      return null;
    default:
      return null;
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function formatCount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

/** Number of Gaussians in a file, when it can be known from size or header alone. */
export function splatCountFromHeader(spec: FormatSpec, sizeBytes: number | null, head: Uint8Array | null): number | null {
  if (spec.id === 'splat' && sizeBytes && sizeBytes % 32 === 0) return sizeBytes / 32;
  if (spec.id === 'ply' && head) {
    const m = /element\s+vertex\s+(\d+)/.exec(new TextDecoder().decode(head.subarray(0, Math.min(head.length, 16384))));
    return m ? Number(m[1]) : null;
  }
  return null;
}

/**
 * Spherical-harmonics degree from a file header, when the header says so; null = unknown.
 * PLY: count f_rest_* properties (9 → 1, 24 → 2, 45 → 3). SPZ: byte 12 of the gunzipped
 * header (pass the already-decompressed bytes). .splat never carries SH.
 */
export function shDegreeFromHeader(spec: FormatSpec, head: Uint8Array | null): number | null {
  if (spec.id === 'splat') return 0;
  if (!head) return null;
  if (spec.id === 'ply') {
    const text = new TextDecoder().decode(head.subarray(0, Math.min(head.length, 16384)));
    const end = text.indexOf('end_header');
    if (end < 0) return null;
    const rest = (text.slice(0, end).match(/property\s+\w+\s+f_rest_\d+/g) ?? []).length;
    return rest >= 45 ? 3 : rest >= 24 ? 2 : rest >= 9 ? 1 : 0;
  }
  if (spec.id === 'spz') {
    // NGSP magic, then version(u32), numPoints(u32), shDegree(u8)
    if (head.length < 13 || head[0] !== 0x4e || head[1] !== 0x47 || head[2] !== 0x53 || head[3] !== 0x50) return null;
    return head[12]!;
  }
  return null;
}
