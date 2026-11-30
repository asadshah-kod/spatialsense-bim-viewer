import { describe, expect, it } from 'vitest';

import { checkSize, extensionOf, formatBytes, formatForName, MAX_IFC_BYTES, schemaFromHeader, schemaLabel, sniffMismatch, UnsupportedFormatError } from './formats';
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

describe('size cap (300 MB, as the SpatialSense unified viewer)', () => {
  it('allows exactly the cap and rejects one byte more, or an empty file', () => {
    expect(() => checkSize(MAX_IFC_BYTES)).not.toThrow();
    expect(() => checkSize(MAX_IFC_BYTES + 1)).toThrow(/larger than 300 MB/);
    expect(() => checkSize(0)).toThrow(/empty/);
  });

  it('is checked before a single byte of the file is read', async () => {
    let read = false;
    const file = { name: 'huge.ifc', size: MAX_IFC_BYTES + 1, slice: () => ((read = true), new Blob()) } as unknown as File;
    await expect(resolveFormat({ kind: 'file', file })).rejects.toThrow(/300 MB/);
    expect(read).toBe(false);
  });

  it('sniffs local files and returns the schema', async () => {
    const file = new File([ifcHeader('IFC2X3')], 'house.ifc');
    await expect(resolveFormat({ kind: 'file', file })).resolves.toMatchObject({ schema: 'IFC2X3' });
    const renamed = new File([bytes('not a model')], 'renamed.ifc');
    await expect(resolveFormat({ kind: 'file', file: renamed })).rejects.toThrow(/valid IFC/);
  });
});

describe('errors and formatting', () => {
  it('turns failures into actionable messages', () => {
    expect(describeLoadError(new Error('HTTP 404 fetching /x.frag')).title).toMatch(/download/);
    expect(describeLoadError(new Error('HTTP 404 fetching /x.frag')).reason).toBe('network');
    expect(describeLoadError(new RangeError('Array buffer allocation failed'))).toMatchObject({ reason: 'out_of_memory' });
    expect(describeLoadError(new RangeError('Array buffer allocation failed')).title).toMatch(/memory/);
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
  });

  it('formats byte sizes', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(300 * 1048576)).toBe('300 MB');
  });
});
