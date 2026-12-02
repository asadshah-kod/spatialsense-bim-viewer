import { describe, expect, it } from 'vitest';

import { ACCEPT_ATTRIBUTE, checkSize, extensionOf, formatBytes, formatForName, MAX_IFC_BYTES, schemaFromHeader, schemaLabel, sniffMismatch, UnsupportedFormatError } from './formats';
import { describeLoadError, LoadFailure, resolveFormat } from './sceneSource';

const bytes = (s: string) => new TextEncoder().encode(s);
const ifcHeader = (schema: string) =>
  bytes(`ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');\nFILE_NAME('a.ifc','2024-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n`);
const IFC = formatForName('model.ifc');

describe('format registry', () => {
  it('opens .ifc only, case-insensitively, ignoring query strings', () => {
    expect(formatForName('Model.IFC').id).toBe('ifc');
    expect(extensionOf('/a/b/test.Ifc?x=1#y')).toBe('ifc');
    expect(extensionOf('noextension')).toBe('');
  });

  it('explains common non-IFC files truthfully instead of trying to open them', () => {
    for (const [name, title] of [
      ['house.rvt', /Revit/],
      ['plan.dwg', /CAD drawing/],
      ['federated.nwd', /Navisworks/],
      ['car.glb', /mesh/],
      ['scan.las', /point cloud/],
      ['capture.splat', /Gaussian Splat/],
      ['model.ifczip', /Compressed IFC/],
      ['model.frag', /Fragments/],
    ] as const) {
      expect(() => formatForName(name)).toThrow(UnsupportedFormatError);
      expect(() => formatForName(name)).toThrow(title);
    }
    expect(() => formatForName('notes.txt')).toThrow(/\.txt files can't be opened/);
    expect(() => formatForName('README')).toThrow(/no extension/);
  });

  it('names the format it opens in every message, and offers both cases to the file picker', () => {
    const hint = (name: string) => {
      try {
        formatForName(name);
      } catch (e) {
        return (e as UnsupportedFormatError).hint;
      }
      throw new Error(`${name} opened`);
    };
    for (const name of ['scan.LAS', 'scan.laz', 'site.e57', 'cloud.pcd', 'capture.splat', 'scene.spz', 'house.rvt', 'plan.dwg', 'notes.txt', 'README']) {
      expect(hint(name), name).toMatch(/\.ifc|IFC/);
    }
    expect(() => checkSize(0)).toThrow(UnsupportedFormatError);
    expect(ACCEPT_ATTRIBUTE.split(',')).toEqual(['.ifc', '.IFC', 'application/x-step']);
  });
});

describe('IFC header sniffing', () => {
  it('accepts a STEP header with an IFC FILE_SCHEMA and reads the schema', () => {
    for (const schema of ['IFC2X3', 'IFC4', 'IFC4X3_ADD2']) {
      expect(sniffMismatch(IFC, ifcHeader(schema))).toBeNull();
      expect(schemaFromHeader(ifcHeader(schema))).toBe(schema);
    }
    expect(schemaFromHeader(ifcHeader('ifc4'))).toBe('IFC4');
  });

  it('tolerates a UTF-8 BOM and leading whitespace', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('\n  '), ...ifcHeader('IFC4')]);
    expect(sniffMismatch(IFC, withBom)).toBeNull();
  });

  it('rejects files without the ISO-10303-21 magic', () => {
    expect(sniffMismatch(IFC, bytes('PK\u0003\u0004 zipped'))).toMatch(/ISO-10303-21/);
    expect(sniffMismatch(IFC, bytes('ply\nformat binary_little_endian 1.0'))).toMatch(/ISO-10303-21/);
  });

  it('rejects STEP files that are not IFC, or name no schema', () => {
    expect(sniffMismatch(IFC, bytes('ISO-10303-21;\nHEADER;\nENDSEC;'))).toMatch(/FILE_SCHEMA/);
    expect(sniffMismatch(IFC, ifcHeader('AP214_AUTOMOTIVE_DESIGN'))).toMatch(/not an IFC model/);
  });

  it('labels schemas compactly', () => {
    expect(schemaLabel('IFC4X3_ADD2')).toBe('IFC4X3');
    expect(schemaLabel('IFC2X3')).toBe('IFC2X3');
    expect(schemaLabel('IFC4')).toBe('IFC4');
    expect(schemaLabel(null)).toBe('—');
  });
});

describe('size cap (1 GB on computers, 100 MB on phones)', () => {
  it('allows exactly the cap and rejects one byte more, or an empty file', () => {
    expect(() => checkSize(MAX_IFC_BYTES)).not.toThrow();
    expect(() => checkSize(MAX_IFC_BYTES + 1)).toThrow(/too big for the free viewer/);
    expect(() => checkSize(0)).toThrow(/empty/);
    // phones get a lower cap; both show the same size card
    expect(() => checkSize(150 * 1024 * 1024, true)).toThrow(/too big for the free viewer/);
    // both caps carry the limit sentence and the sign-up flag; the empty-file error does not
    const err = (b: number, m = false) => {
      try {
        checkSize(b, m);
      } catch (e) {
        return e as UnsupportedFormatError;
      }
    };
    const hint = 'Files up to 1 GB open here on a computer (100 MB on phones and tablets). SpatialSense opens large files in full: try it free for 14 days.';
    expect(MAX_IFC_BYTES).toBe(1024 * 1024 * 1024);
    expect(err(MAX_IFC_BYTES + 1)).toMatchObject({ sizeLimit: true, title: 'This file is too big for the free viewer', hint });
    expect(err(150 * 1024 * 1024, true)).toMatchObject({ sizeLimit: true, hint });
    expect(describeLoadError(err(MAX_IFC_BYTES + 1))).toMatchObject({ sizeLimit: true, reason: 'size_limit' });
    expect(err(0)?.sizeLimit).toBe(false);
    expect(() => checkSize(150 * 1024 * 1024)).not.toThrow();
    expect(() => checkSize(MAX_IFC_BYTES + 1, true)).toThrow(/too big for the free viewer/);
  });

  it('is checked before a single byte of the file is read', async () => {
    let read = false;
    const file = { name: 'huge.ifc', size: MAX_IFC_BYTES + 1, slice: () => ((read = true), new Blob()) } as unknown as File;
    await expect(resolveFormat({ kind: 'file', file })).rejects.toThrow(/too big for the free viewer/);
    expect(read).toBe(false);
  });

  it('sniffs local files and returns the schema', async () => {
    const file = new File([ifcHeader('IFC2X3')], 'house.ifc');
    await expect(resolveFormat({ kind: 'file', file })).resolves.toMatchObject({ schema: 'IFC2X3' });
    const renamed = new File([bytes('not a model')], 'renamed.ifc');
    await expect(resolveFormat({ kind: 'file', file: renamed })).rejects.toThrow(/couldn't be read as IFC/);
  });
});

describe('errors and formatting', () => {
  it('turns failures into actionable messages', () => {
    expect(describeLoadError(new Error('HTTP 404 fetching /x.frag')).title).toMatch(/download/);
    expect(describeLoadError(new Error('HTTP 404 fetching /x.frag')).reason).toBe('network');
    // running out of memory while converting shows the size card
    expect(describeLoadError(new RangeError('Array buffer allocation failed'))).toMatchObject({ reason: 'size_limit', sizeLimit: true, title: 'This file is too big for the free viewer' });
    expect(describeLoadError(new LoadFailure('out_of_memory'))).toMatchObject({ reason: 'size_limit', sizeLimit: true });
    expect(describeLoadError(new LoadFailure('no_geometry')).title).toMatch(/no 3D geometry/);
  });

  it('maps a parser abort to plain words, keeping library names and raw messages out of the copy', () => {
    for (const err of [
      new Error('Aborted(native code called abort())'),
      new WebAssembly.RuntimeError('Aborted(). Build with -sASSERTIONS for more info.'),
      new Error('web-ifc: bad line'),
      new LoadFailure('parser_abort'),
      new LoadFailure('ifc_truncated'),
      new LoadFailure('empty_model'),
      new LoadFailure('converter_crashed'),
    ]) {
      const copy = describeLoadError(err);
      expect(copy.title).toBe("This IFC file couldn't be read");
      expect(copy.hint).toBe('The file looks damaged or incomplete. Try exporting it again from your BIM tool.');
      const shown = `${copy.title} ${copy.hint}`;
      expect(shown).not.toMatch(/web-ifc|abort|native|wasm|fragments/i);
      expect(copy).not.toHaveProperty('detail');
    }
    expect(describeLoadError(new Error('Aborted(native code called abort())')).reason).toBe('parser_abort');
    expect(describeLoadError(new LoadFailure('ifc_truncated')).reason).toBe('ifc_truncated');
    // a missing engine file is not the visitor's IFC: it says so instead of blaming the file
    expect(describeLoadError(new LoadFailure('engine_unavailable')).title).toBe("The viewer couldn't start");
  });

  it('formats byte sizes', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(300 * 1048576)).toBe('300 MB');
  });
});
