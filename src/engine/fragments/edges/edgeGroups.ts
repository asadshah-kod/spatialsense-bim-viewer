export interface DrawRange {
  start: number;
  count: number;
  materialIndex?: number;
}

/** Maps a tile's triangle index-range groups (Fragments' visibility) to line-segment vertex ranges. */
export function toEdgeGroups(
  groups: readonly DrawRange[],
  edgeStartByTriangle: Uint32Array,
): DrawRange[] {
  const lastTriangle = edgeStartByTriangle.length - 1;
  const ranges: DrawRange[] = [];
  for (const { start, count, materialIndex } of groups) {
    const first = Math.min(Math.floor(start / 3), lastTriangle);
    const end = Number.isFinite(count)
      ? Math.min(Math.ceil((start + count) / 3), lastTriangle)
      : lastTriangle;
    const firstEdge = edgeStartByTriangle[first]!;
    const edges = edgeStartByTriangle[end]! - firstEdge;
    if (edges > 0) ranges.push({ start: firstEdge * 2, count: edges * 2, materialIndex });
  }
  return ranges;
}
