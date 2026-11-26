export interface FeatureEdges {
  /** Line-segment endpoints, 6 floats per edge, ordered by owning triangle. */
  positions: Float32Array;
  /** `edgeStartByTriangle[t]` = number of edges owned by triangles before `t` (length: triangles + 1). */
  edgeStartByTriangle: Uint32Array;
}

const WELD_SCALE = 1e4;

/**
 * Edges where adjacent faces meet at more than `thresholdDeg`, plus open borders — what xeokit
 * draws. Vertices are welded by position (and item id, so items never share an edge and hiding one
 * item hides exactly its outline). An edge is owned by the first triangle that uses it.
 */
export function extractFeatureEdges(
  position: ArrayLike<number>,
  index: ArrayLike<number>,
  itemIds?: ArrayLike<number>,
  thresholdDeg = 20,
): FeatureEdges {
  const triangleCount = Math.floor(index.length / 3);
  const cosThreshold = Math.cos((thresholdDeg * Math.PI) / 180);
  const weld = weldVertices(position, itemIds);
  const normals = faceNormals(position, index, triangleCount);
  const buckets = bucketEdgesByLowVertex(index, weld, normals, triangleCount);

  const ownedBy = new Uint32Array(triangleCount + 1);
  const kept: number[] = [];
  const visited = new Uint8Array(buckets.high.length);
  for (let lo = 0; lo < weld.count; lo++) {
    const end = buckets.offsets[lo + 1]!;
    for (let i = buckets.offsets[lo]!; i < end; i++) {
      if (visited[i]) continue;
      const hi = buckets.high[i]!;
      const owner = buckets.triangle[i]!;
      let uses = 0;
      let sharp = false;
      for (let j = i; j < end; j++) {
        if (buckets.high[j] !== hi) continue;
        visited[j] = 1;
        uses++;
        if (dot(normals, owner, buckets.triangle[j]!) < cosThreshold) sharp = true;
      }
      if (uses > 1 && !sharp) continue;
      kept.push(i);
      ownedBy[owner + 1]!++;
    }
  }

  const edgeStartByTriangle = ownedBy;
  for (let t = 1; t <= triangleCount; t++) edgeStartByTriangle[t]! += edgeStartByTriangle[t - 1]!;
  const cursor = edgeStartByTriangle.slice(0, triangleCount);
  const positions = new Float32Array(kept.length * 6);
  for (const i of kept) {
    const slot = cursor[buckets.triangle[i]!]!++;
    copyVertex(position, buckets.endA[i]!, positions, slot * 6);
    copyVertex(position, buckets.endB[i]!, positions, slot * 6 + 3);
  }
  return { positions, edgeStartByTriangle };
}

interface Weld {
  ids: Uint32Array;
  count: number;
}

function weldVertices(position: ArrayLike<number>, itemIds?: ArrayLike<number>): Weld {
  const vertexCount = Math.floor(position.length / 3);
  const ids = new Uint32Array(vertexCount);
  let size = 1;
  while (size < vertexCount * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const q = (v: number, axis: number) => Math.round(position[v * 3 + axis]! * WELD_SCALE);
  const item = (v: number) => itemIds?.[v] ?? 0;
  const same = (a: number, b: number) =>
    item(a) === item(b) && q(a, 0) === q(b, 0) && q(a, 1) === q(b, 1) && q(a, 2) === q(b, 2);
  let count = 0;
  for (let v = 0; v < vertexCount; v++) {
    let h = Math.imul(q(v, 0), 73856093) ^ Math.imul(q(v, 1), 19349663);
    h = (h ^ Math.imul(q(v, 2), 83492791) ^ Math.imul(item(v), 2654435761)) & (size - 1);
    while (table[h] !== -1 && !same(table[h]!, v)) h = (h + 1) & (size - 1);
    if (table[h] === -1) {
      table[h] = v;
      ids[v] = count++;
    } else {
      ids[v] = ids[table[h]!]!;
    }
  }
  return { ids, count };
}

interface EdgeBuckets {
  offsets: Uint32Array;
  high: Uint32Array;
  triangle: Uint32Array;
  endA: Uint32Array;
  endB: Uint32Array;
}

function bucketEdgesByLowVertex(
  index: ArrayLike<number>,
  weld: Weld,
  normals: Float32Array,
  triangleCount: number,
): EdgeBuckets {
  const offsets = new Uint32Array(weld.count + 1);
  const forEachEdge = (
    visit: (lo: number, hi: number, t: number, a: number, b: number) => void,
  ) => {
    for (let t = 0; t < triangleCount; t++) {
      if (!normals[t * 3] && !normals[t * 3 + 1] && !normals[t * 3 + 2]) continue;
      for (let k = 0; k < 3; k++) {
        const a = index[t * 3 + k]!;
        const b = index[t * 3 + ((k + 1) % 3)]!;
        const wa = weld.ids[a]!;
        const wb = weld.ids[b]!;
        if (wa !== wb) visit(Math.min(wa, wb), Math.max(wa, wb), t, a, b);
      }
    }
  };
  forEachEdge((lo) => offsets[lo + 1]!++);
  for (let w = 1; w <= weld.count; w++) offsets[w]! += offsets[w - 1]!;
  const total = offsets[weld.count]!;
  const buckets: EdgeBuckets = {
    offsets,
    high: new Uint32Array(total),
    triangle: new Uint32Array(total),
    endA: new Uint32Array(total),
    endB: new Uint32Array(total),
  };
  const cursor = offsets.slice(0, weld.count);
  forEachEdge((lo, hi, t, a, b) => {
    const i = cursor[lo]!++;
    buckets.high[i] = hi;
    buckets.triangle[i] = t;
    buckets.endA[i] = a;
    buckets.endB[i] = b;
  });
  return buckets;
}

function faceNormals(
  position: ArrayLike<number>,
  index: ArrayLike<number>,
  triangleCount: number,
): Float32Array {
  const normals = new Float32Array(triangleCount * 3);
  const coord = (t: number, corner: number, axis: number) =>
    position[index[t * 3 + corner]! * 3 + axis]!;
  for (let t = 0; t < triangleCount; t++) {
    const ux = coord(t, 1, 0) - coord(t, 0, 0);
    const uy = coord(t, 1, 1) - coord(t, 0, 1);
    const uz = coord(t, 1, 2) - coord(t, 0, 2);
    const vx = coord(t, 2, 0) - coord(t, 0, 0);
    const vy = coord(t, 2, 1) - coord(t, 0, 1);
    const vz = coord(t, 2, 2) - coord(t, 0, 2);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (!length) continue;
    normals[t * 3] = nx / length;
    normals[t * 3 + 1] = ny / length;
    normals[t * 3 + 2] = nz / length;
  }
  return normals;
}

function dot(normals: Float32Array, a: number, b: number): number {
  let sum = 0;
  for (let axis = 0; axis < 3; axis++) sum += normals[a * 3 + axis]! * normals[b * 3 + axis]!;
  return sum;
}

function copyVertex(from: ArrayLike<number>, v: number, to: Float32Array, at: number): void {
  for (let axis = 0; axis < 3; axis++) to[at + axis] = from[v * 3 + axis]!;
}
