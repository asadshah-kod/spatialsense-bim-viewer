import type { FormatId } from '../../types/scene';

/**
 * Format registry: the one place that decides what the BIM Viewer can open. IFC is the only
 * format: it is converted to That Open Fragments in the browser (IfcImporter + web-ifc).
 */
export interface FormatSpec {
  id: FormatId;
  label: string;
  extensions: string[];
  description: string;
}

export const FORMATS: FormatSpec[] = [
  {
    id: 'ifc',
    label: 'IFC',
    extensions: ['ifc'],
    description: 'Industry Foundation Classes (IFC2X3, IFC4, IFC4X3), the open BIM exchange format.',
  },
];

/** Computers: 1 GB, shared by all six SpatialSense free viewers. */
export const MAX_IFC_MB = 1024;
export const MAX_IFC_BYTES = MAX_IFC_MB * 1024 * 1024;
/** How the cap reads in copy. */
export const MAX_IFC_LABEL = '1 GB';
/** Phones and tablets: conversion holds several copies of the model in memory, so the cap is lower. */
// ponytail: one fixed phone cap; read navigator.deviceMemory if big tablets need more
export const MAX_IFC_MOBILE_MB = 100;

const OPENS = 'This viewer opens .ifc files.';

/** Formats people commonly try that are not IFC, with a short, true explanation. */
const KNOWN_UNSUPPORTED: Record<string, { title: string; hint: string }> = {
  rvt: { title: 'RVT is a native Revit project, not IFC', hint: 'Export it from Revit as IFC (File → Export → IFC), then open the .ifc file.' },
  rfa: { title: 'RFA is a Revit family, not IFC', hint: 'Export the model from Revit as IFC, then open the .ifc file.' },
  dwg: { title: 'DWG is a CAD drawing, not a BIM model', hint: `${OPENS} Export BIM data from your authoring tool as IFC.` },
  dxf: { title: 'DXF is a CAD drawing, not a BIM model', hint: `${OPENS} Export BIM data from your authoring tool as IFC.` },
  nwd: { title: 'NWD is a Navisworks file, not IFC', hint: 'Export the models it contains as IFC from their authoring tools.' },
  nwc: { title: 'NWC is a Navisworks cache, not IFC', hint: 'Export the source model as IFC from its authoring tool.' },
  ifczip: { title: 'Compressed IFC (.ifczip) is not opened directly', hint: 'Unzip it first, then open the .ifc file inside.' },
  ifcxml: { title: 'ifcXML is not supported here', hint: 'Export the model as a STEP-based .ifc file.' },
  frag: { title: 'Fragments files are not opened directly', hint: OPENS },
  glb: { title: 'GLB is a mesh model, not IFC', hint: `${OPENS} GLB has no BIM data to read.` },
  gltf: { title: 'glTF is a mesh model, not IFC', hint: `${OPENS} glTF has no BIM data to read.` },
  obj: { title: 'OBJ is a mesh model, not IFC', hint: `${OPENS} OBJ has no BIM data to read.` },
  fbx: { title: 'FBX is a mesh model, not IFC', hint: `${OPENS} FBX has no BIM data to read.` },
  skp: { title: 'SKP is a SketchUp model, not IFC', hint: 'Export it from SketchUp as IFC, then open the .ifc file.' },
  las: { title: 'LAS is a point cloud, not a BIM model', hint: `${OPENS} Open LAS/LAZ point clouds in SpatialSense.` },
  laz: { title: 'LAZ is a point cloud, not a BIM model', hint: `${OPENS} Open LAS/LAZ point clouds in SpatialSense.` },
  e57: { title: 'E57 is a laser scan, not a BIM model', hint: `${OPENS} Open E57 scans in SpatialSense.` },
  pcd: { title: 'PCD is a point cloud, not a BIM model', hint: `${OPENS} Open point clouds in SpatialSense.` },
  splat: { title: 'This is a Gaussian Splat, not a BIM model', hint: `${OPENS} Open Gaussian Splats in SpatialSense Splat Studio.` },
  spz: { title: 'This is a Gaussian Splat, not a BIM model', hint: `${OPENS} Open Gaussian Splats in SpatialSense Splat Studio.` },
  ksplat: { title: 'This is a Gaussian Splat, not a BIM model', hint: `${OPENS} Open Gaussian Splats in SpatialSense Splat Studio.` },
  rad: { title: 'This is a Gaussian Splat, not a BIM model', hint: `${OPENS} Open Gaussian Splats in SpatialSense Splat Studio.` },
  sog: { title: 'This is a Gaussian Splat, not a BIM model', hint: `${OPENS} Open Gaussian Splats in SpatialSense Splat Studio.` },
  ply: { title: 'PLY is a point cloud or splat, not a BIM model', hint: OPENS },
  zip: { title: 'ZIP archives are not opened directly', hint: 'Unzip first, then open the .ifc file inside.' },
};

export class UnsupportedFormatError extends Error {
  readonly title: string;
  readonly hint: string;
  /** Over the viewer's size cap: shown with a SpatialSense sign-up button. */
  readonly sizeLimit: boolean;
  /** Technical reason, shown only under "Show details". */
  readonly detail?: string;
  constructor(title: string, hint: string, sizeLimit = false, detail?: string) {
    super(title);
    this.name = 'UnsupportedFormatError';
    this.title = title;
    this.hint = hint;
    this.sizeLimit = sizeLimit;
    this.detail = detail;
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
    OPENS,
  );
}

export const SIZE_LIMIT_TITLE = 'This file is too big for the free viewer';

/** Checked before a single byte is read: the whole file is held in memory for conversion. */
export function checkSize(bytes: number, mobile = false): void {
  if (bytes === 0) throw new UnsupportedFormatError('This file is empty', `Choose a different file. ${OPENS}`);
  if (bytes > MAX_IFC_BYTES || (mobile && bytes > MAX_IFC_MOBILE_MB * 1024 * 1024)) throw sizeLimitError();
}

/** The size card: over the cap, or the in-browser conversion ran out of memory. */
export function sizeLimitError(): UnsupportedFormatError {
  return new UnsupportedFormatError(
    SIZE_LIMIT_TITLE,
    `Files up to ${MAX_IFC_LABEL} open here on a computer (${MAX_IFC_MOBILE_MB} MB on phones and tablets). SpatialSense opens large files in full: try it free for 14 days.`,
    true,
  );
}

export function supportedExtensionsLabel(): string {
  return FORMATS.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(', ');
}

/**
 * Both cases, for file pickers that match extensions case-sensitively (.IFC exports), plus the
 * STEP MIME type IFC files are often labelled with, so Android file managers list them.
 */
export const ACCEPT_ATTRIBUTE = [...FORMATS.flatMap((f) => f.extensions.flatMap((e) => [`.${e}`, `.${e.toUpperCase()}`])), 'application/x-step'].join(',');

const ascii = (head: Uint8Array) => new TextDecoder('latin1').decode(head);

/** IFC schema named in the STEP header's FILE_SCHEMA, upper-cased (IFC2X3, IFC4, IFC4X3_ADD2). */
export function schemaFromHeader(head: Uint8Array): string | null {
  const m = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(ascii(head));
  return m ? m[1]!.trim().toUpperCase() : null;
}

/** Short display name for a schema identifier: IFC4X3_ADD2 → IFC4X3. */
export function schemaLabel(schema: string | null): string {
  if (!schema) return '—';
  const m = /^IFC(2X3|4X3|4)/i.exec(schema);
  return m ? `IFC${m[1]!.toUpperCase()}` : schema;
}

/**
 * Cheap content sniffing before conversion, to catch renamed or corrupt files with a clear
 * message instead of an importer stack trace. An IFC file is a STEP physical file
 * (ISO 10303-21) whose header names an IFC schema.
 */
export function sniffMismatch(spec: FormatSpec, head: Uint8Array): string | null {
  if (spec.id !== 'ifc') return null;
  const text = ascii(head);
  // UTF-8 BOM and leading whitespace are tolerated
  if (!/^(?:﻿|ï»¿)?\s*ISO-10303-21\s*;/.test(text)) {
    return 'The file does not start with the ISO-10303-21 header every IFC (STEP) file has. It may be renamed or damaged.';
  }
  const schema = schemaFromHeader(head);
  if (!schema) return 'The header has no FILE_SCHEMA, so the IFC version cannot be identified.';
  if (!/^IFC/i.test(schema)) return `The file is a STEP file for ${schema}, not an IFC model.`;
  return null;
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
