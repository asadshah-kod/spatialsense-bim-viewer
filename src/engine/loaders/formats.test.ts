import { describe, expect, it } from 'vitest';

import { extensionOf, FORMATS, formatBytes, formatForName, shDegreeFromHeader, sniffMismatch, splatCountFromHeader, supportedExtensionsLabel, UnsupportedFormatError } from './formats';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('format registry', () => {
  it('maps every supported extension to a Spark file type', () => {
    expect(formatForName('scene.rad').sparkType).toBe('rad');
    expect(formatForName('Scene.SPLAT').sparkType).toBe('splat');
    expect(formatForName('point_cloud.ply').sparkType).toBe('ply');
    expect(formatForName('a.spz').sparkType).toBe('spz');
    expect(formatForName('a.ksplat').sparkType).toBe('ksplat');
    expect(formatForName('bundle.sog').sparkType).toBe('pcsogszip');
  });

  it('reads extensions from URLs with query strings', () => {
    expect(extensionOf('https://x.test/a/b/scene-lod.rad?X-Goog-Signature=abc#frag')).toBe('rad');
    expect(extensionOf('noext')).toBe('');
  });

  it('only RAD is paged', () => {
    expect(FORMATS.filter((f) => f.paged).map((f) => f.id)).toEqual(['rad']);
  });

  it('explains known non-splat formats', () => {
    expect(() => formatForName('site.las')).toThrow(UnsupportedFormatError);
    try {
      formatForName('site.las');
    } catch (e) {
      expect((e as UnsupportedFormatError).title).toMatch(/point cloud/i);
    }
    expect(() => formatForName('scene-lod-1.radc')).toThrow(/chunk/i);
    expect(() => formatForName('model.ifc')).toThrow(/BIM/);
  });

  it('rejects unknown extensions with the supported list', () => {
    try {
      formatForName('thing.xyz');
      throw new Error('should have thrown');
    } catch (e) {
      expect((e as UnsupportedFormatError).hint).toContain(supportedExtensionsLabel());
    }
  });
});

describe('content sniffing', () => {
  const ply = formatForName('a.ply');
  it('accepts a Gaussian PLY header', () => {
    const head = bytes('ply\nformat binary_little_endian 1.0\nelement vertex 10\nproperty float x\nproperty float scale_0\nproperty float opacity\nend_header\n');
    expect(sniffMismatch(ply, head)).toBeNull();
  });
  it('rejects a plain point-cloud PLY', () => {
    const head = bytes('ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n');
    expect(sniffMismatch(ply, head)).toMatch(/no Gaussian properties/);
  });
  it('rejects non-PLY bytes', () => {
    expect(sniffMismatch(ply, bytes('LASF....'))).toMatch(/PLY header/);
  });
  it('spots a PLY renamed to .splat', () => {
    expect(sniffMismatch(formatForName('a.splat'), bytes('ply\n'))).toMatch(/Rename it to \.ply/);
  });
  it('requires gzip for SPZ and zip for SOG', () => {
    expect(sniffMismatch(formatForName('a.spz'), new Uint8Array([0x1f, 0x8b, 8]))).toBeNull();
    expect(sniffMismatch(formatForName('a.spz'), bytes('nope'))).toMatch(/gzip/);
    expect(sniffMismatch(formatForName('a.sog'), new Uint8Array([0x50, 0x4b, 3, 4]))).toBeNull();
  });
});

describe('formatBytes', () => {
  it('formats human sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(4_025_604)).toBe('3.8 MB');
    expect(formatBytes(645_971_032)).toBe('616 MB');
    expect(formatBytes(null)).toBe('—');
  });
});

describe('splat counts from file facts', () => {
  it('derives .splat counts from size and PLY counts from the header', () => {
    expect(splatCountFromHeader(formatForName('a.splat'), 22_735_328, null)).toBe(710_479);
    expect(splatCountFromHeader(formatForName('a.ply'), 1, new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 1234567\n'))).toBe(1_234_567);
    expect(splatCountFromHeader(formatForName('a.spz'), 100, null)).toBeNull();
  });
});

describe('spherical-harmonics detection from headers', () => {
  const plyWith = (rest: number) =>
    new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\n${Array.from({ length: rest }, (_, i) => `property float f_rest_${i}\n`).join('')}end_header\n`);
  it('counts PLY f_rest properties', () => {
    const ply = formatForName('a.ply');
    expect(shDegreeFromHeader(ply, plyWith(0))).toBe(0);
    expect(shDegreeFromHeader(ply, plyWith(9))).toBe(1);
    expect(shDegreeFromHeader(ply, plyWith(24))).toBe(2);
    expect(shDegreeFromHeader(ply, plyWith(45))).toBe(3);
  });
  it('reads the SPZ header (decompressed)', () => {
    const hdr = new Uint8Array(16);
    hdr.set([0x4e, 0x47, 0x53, 0x50, 2, 0, 0, 0]);
    hdr[12] = 2;
    expect(shDegreeFromHeader(formatForName('a.spz'), hdr)).toBe(2);
    expect(shDegreeFromHeader(formatForName('a.spz'), new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it('knows .splat has no SH', () => {
    expect(shDegreeFromHeader(formatForName('a.splat'), null)).toBe(0);
  });
});
