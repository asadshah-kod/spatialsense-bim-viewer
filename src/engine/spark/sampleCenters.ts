import { ExtSplats, type SplatMesh, unpackSplat } from '@sparkjsdev/spark';
import * as THREE from 'three';

const MAX_SAMPLES = 60_000;

/** Strided sample of splats in object space: centres (xyz triples) and sizes (|scale|). */
export interface SplatSamples {
  centers: Float32Array;
  sizes: Float32Array;
}

class SampleWriter {
  readonly centers: Float32Array;
  readonly sizes: Float32Array;
  private n = 0;
  constructor(capacity: number) {
    this.centers = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
  }
  push(c: THREE.Vector3, s: THREE.Vector3): boolean {
    if (this.n >= this.sizes.length) return false;
    this.centers[this.n * 3] = c.x;
    this.centers[this.n * 3 + 1] = c.y;
    this.centers[this.n * 3 + 2] = c.z;
    this.sizes[this.n] = s.length();
    this.n++;
    return true;
  }
  result(): SplatSamples | null {
    return this.n ? { centers: this.centers.subarray(0, this.n * 3), sizes: this.sizes.subarray(0, this.n) } : null;
  }
}

function samplePacked(packedArray: Uint32Array, n: number, encoding?: Record<string, unknown>): SplatSamples | null {
  const stride = Math.max(1, Math.floor(n / MAX_SAMPLES));
  const w = new SampleWriter(Math.ceil(n / stride));
  for (let i = 0; i < n; i += stride) {
    const { center, scales } = unpackSplat(packedArray, i, encoding);
    w.push(center, scales);
  }
  return w.result();
}

function sampleViaIterator(
  forEach: (cb: (i: number, c: THREE.Vector3, s: THREE.Vector3) => void) => void,
  count: number,
): SplatSamples | null {
  if (!count) return null;
  const stride = Math.max(1, Math.floor(count / MAX_SAMPLES));
  const w = new SampleWriter(Math.ceil(count / stride) + 1);
  forEach((i, c, s) => {
    if (i % stride === 0) w.push(c, s);
  });
  return w.result();
}

/**
 * Sample splats (object space) for robust framing, floater detection and picking, without
 * walking every splat: strided reads over the packed array when Spark keeps one, otherwise
 * Spark's own iterator.
 */
export function sampleMeshCenters(mesh: SplatMesh): SplatSamples | null {
  // With in-browser LoD, Spark moves the data into `lodSplats` (original + merged coarse
  // splats); sample whichever array actually holds splats.
  const packed = [mesh.packedSplats, mesh.packedSplats?.lodSplats].find((p) => p?.packedArray && p.numSplats > 0);
  if (packed?.packedArray) return samplePacked(packed.packedArray, packed.numSplats, packed.splatEncoding);
  const ext = [mesh.extSplats, mesh.extSplats?.lodSplats].find((e) => e && e.numSplats > 0);
  if (ext) return sampleViaIterator((cb) => ext.forEachSplat(cb), ext.numSplats);
  return null;
}

/** Sample a decoded RAD chunk (packed or extended encoding). */
export function samplesFromDecoded(
  result:
    | { numSplats: number; packedArray: Uint32Array; splatEncoding?: Record<string, unknown> }
    | { numSplats: number; extArrays: [Uint32Array, Uint32Array] },
): SplatSamples | null {
  if ('packedArray' in result && result.packedArray) return samplePacked(result.packedArray, result.numSplats, result.splatEncoding);
  if ('extArrays' in result && result.extArrays) {
    const ext = new ExtSplats({ extArrays: result.extArrays, numSplats: result.numSplats });
    try {
      return sampleViaIterator((cb) => ext.forEachSplat(cb), result.numSplats);
    } finally {
      ext.dispose();
    }
  }
  return null;
}

/** Transform sampled object-space points into world space (in place). */
export function toWorld(points: Float32Array, matrixWorld: THREE.Matrix4): Float32Array {
  const v = new THREE.Vector3();
  for (let i = 0; i + 2 < points.length; i += 3) {
    v.set(points[i]!, points[i + 1]!, points[i + 2]!).applyMatrix4(matrixWorld);
    points[i] = v.x;
    points[i + 1] = v.y;
    points[i + 2] = v.z;
  }
  return points;
}

