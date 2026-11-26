import type * as FRAGS from '@thatopen/fragments';
import * as THREE from 'three';

import { toEdgeGroups } from './edgeGroups';
import { extractFeatureEdges } from './featureEdges';
import { fadeLinesWithPixelSize } from './xrayLineFade';

const MAX_TRIANGLES_PER_TILE = 500_000;
const SOLID_LINES = 0;
const XRAY_LINES = 1;

export const FRAGMENTS_XRAY_EDGES_ID = 'xray-edges';

type FragmentsEdgeKinds = { solid: boolean; xray: boolean };

interface TileEdges {
  lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial[]>;
  edgeStartByTriangle: Uint32Array;
  groups: THREE.BufferGeometry['groups'] | null;
}

type ModelEvent = { value: FRAGS.FragmentsModel };
type TileEvent = { value: FRAGS.BIMMesh };

function freeArray(this: { array?: unknown }): void {
  delete this.array;
}

function noRaycast(): void {}

// Log depth writes gl_FragDepth, which ignores the faces' polygon offset, so the lines pull closer instead.
function biasLogDepthTowardCamera(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <logdepthbuf_vertex>',
    '#include <logdepthbuf_vertex>\n#ifdef USE_LOGARITHMIC_DEPTH_BUFFER\n\tvFragDepth *= 0.99999;\n#endif',
  );
}

/**
 * Feature-edge lines for every shell tile (xeokit-style outlines). Built when Fragments creates a
 * tile, because Fragments frees the tile's CPU arrays once they reach the GPU; each time Fragments
 * finishes a view update, the tiles' visibility groups are mirrored onto their lines.
 */
export class FragmentsEdges {
  private readonly material = new THREE.LineBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  private readonly xrayMaterial = new THREE.LineBasicMaterial({
    color: 0x7d8a97,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  private readonly tiles = new Map<FRAGS.BIMMesh, TileEdges>();
  private readonly models = new Set<FRAGS.FragmentsModel>();
  private shown: boolean;
  private moving = false;
  private hideWhileMoving = false;

  constructor(
    private readonly fragments: FRAGS.FragmentsModels,
    private readonly kinds: FragmentsEdgeKinds,
  ) {
    this.shown = kinds.solid;
    this.material.onBeforeCompile = biasLogDepthTowardCamera;
    const fadeXray = fadeLinesWithPixelSize(this.xrayMaterial);
    this.xrayMaterial.onBeforeCompile = (shader) => {
      biasLogDepthTowardCamera(shader);
      fadeXray(shader);
    };
    this.xrayMaterial.customProgramCacheKey = () => 'fragments-xray-lines';
    this.syncVisibility();
    fragments.models.list.onItemSet.add(this.onModelSet);
    fragments.models.list.onBeforeDelete.add(this.onModelDelete);
  }

  setVisible(visible: boolean): void {
    this.shown = this.kinds.solid && visible;
    this.syncVisibility();
  }

  setHideWhileMoving(hide: boolean): void {
    this.hideWhileMoving = hide;
    this.syncVisibility();
  }

  /** Edges cost more GPU time than the shells they outline, so they can be hidden while the camera moves. */
  setMoving(moving: boolean): boolean {
    if (this.moving === moving) return false;
    this.moving = moving;
    this.syncVisibility();
    return (this.shown || this.kinds.xray) && this.hideWhileMoving;
  }

  private syncVisibility(): void {
    const hiddenWhileMoving = this.hideWhileMoving && this.moving;
    this.material.visible = this.shown && !hiddenWhileMoving;
    this.xrayMaterial.visible = this.kinds.xray && !hiddenWhileMoving;
  }

  dispose(): void {
    this.fragments.models.list.onItemSet.remove(this.onModelSet);
    this.fragments.models.list.onBeforeDelete.remove(this.onModelDelete);
    for (const model of [...this.models]) this.unwatch(model);
    for (const mesh of [...this.tiles.keys()]) this.removeTile(mesh);
    this.material.dispose();
    this.xrayMaterial.dispose();
  }

  private readonly onModelSet = ({ value }: ModelEvent): void => {
    this.models.add(value);
    value.tiles.onItemSet.add(this.onTileSet);
    value.tiles.onBeforeDelete.add(this.onTileDelete);
    value.onViewUpdated.add(this.onViewUpdated);
  };

  private readonly onModelDelete = ({ value }: ModelEvent): void => {
    this.unwatch(value);
  };

  private readonly onTileSet = ({ value }: TileEvent): void => {
    if (!isShellTile(value)) return;
    const { geometry } = value;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const index = geometry.getIndex();
    if (!position?.array || !index?.array) return;
    if (index.count / 3 > MAX_TRIANGLES_PER_TILE) return;
    const itemIds = (geometry.getAttribute('id') as THREE.BufferAttribute | undefined)?.array;
    const { positions, edgeStartByTriangle } = extractFeatureEdges(
      position.array,
      index.array,
      itemIds,
    );
    if (!positions.length) return;

    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3).onUpload(freeArray),
    );
    lineGeometry.boundingBox = geometry.boundingBox?.clone() ?? null;
    lineGeometry.boundingSphere = geometry.boundingSphere?.clone() ?? null;
    const lines = new THREE.LineSegments(lineGeometry, [this.material, this.xrayMaterial]);
    lines.raycast = noRaycast;
    lines.matrixAutoUpdate = false;
    lines.matrixWorldNeedsUpdate = true;
    value.add(lines);

    const edges: TileEdges = { lines, edgeStartByTriangle, groups: null };
    this.tiles.set(value, edges);
    this.syncTile(value, edges);
  };

  private readonly onViewUpdated = (model: FRAGS.FragmentsModel): void => {
    for (const mesh of model.tiles.values()) {
      const edges = this.tiles.get(mesh);
      if (edges) this.syncTile(mesh, edges);
    }
  };

  private readonly onTileDelete = ({ value }: TileEvent): void => {
    this.removeTile(value);
  };

  private syncTile(mesh: FRAGS.BIMMesh, edges: TileEdges): void {
    const { groups } = mesh.geometry;
    if (groups === edges.groups) return;
    edges.groups = groups;
    const lineGeometry = edges.lines.geometry;
    lineGeometry.clearGroups();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const range of toEdgeGroups(groups, edges.edgeStartByTriangle)) {
      const face = materials[range.materialIndex ?? 0];
      const lines = face?.userData.customId === FRAGMENTS_XRAY_EDGES_ID ? XRAY_LINES : SOLID_LINES;
      lineGeometry.addGroup(range.start, range.count, lines);
    }
    if (!this.kinds.solid) return;
    for (const material of materials) {
      if (material.polygonOffset) continue;
      material.polygonOffset = true;
      material.polygonOffsetFactor = 1;
      material.polygonOffsetUnits = 1;
    }
  }

  private removeTile(mesh: FRAGS.BIMMesh): void {
    const edges = this.tiles.get(mesh);
    if (!edges) return;
    edges.lines.removeFromParent();
    edges.lines.geometry.dispose();
    this.tiles.delete(mesh);
  }

  private unwatch(model: FRAGS.FragmentsModel): void {
    if (!this.models.delete(model)) return;
    model.tiles.onItemSet.remove(this.onTileSet);
    model.tiles.onBeforeDelete.remove(this.onTileDelete);
    model.onViewUpdated.remove(this.onViewUpdated);
    for (const mesh of model.tiles.values()) this.removeTile(mesh);
  }
}

function isShellTile(mesh: FRAGS.BIMMesh): boolean {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return (
    materials.length > 0 &&
    materials.every((m) => (m as THREE.MeshLambertMaterial).isMeshLambertMaterial)
  );
}
