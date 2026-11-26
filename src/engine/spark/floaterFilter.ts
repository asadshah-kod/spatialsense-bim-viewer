import { dyno, type SplatMesh } from '@sparkjsdev/spark';
import * as THREE from 'three';

import { computeFloaterRule } from './floaterRule';
import type { SplatSamples } from './sampleCenters';

/**
 * Floater filter: hides splats that are BOTH outside the scene's dense core AND large.
 *
 * Why both conditions:
 *  - position alone fails. A box that removes the sky/haze shell around a drone scan also cuts
 *    tall thin real content, e.g. a crane boom (measured on the cleared construction sample);
 *  - floaters (sky domes, haze, training artefacts) are large translucent splats, while real
 *    structure far from the core (crane, pole, tree top) is made of small splats.
 *
 * Runs per splat on the GPU as a Spark dyno object modifier. Hidden splats get opacity 0,
 * which Spark's vertex stage culls before rasterising, so they cost no fill. Uniform-driven:
 * toggling it updates values only, with no shader rebuild and no allocation.
 */
export class FloaterFilter {
  readonly enabled = dyno.dynoBool(false);
  private readonly center = dyno.dynoVec3(new THREE.Vector3());
  private readonly halfExtents = dyno.dynoVec3(new THREE.Vector3(1e9, 1e9, 1e9));
  private readonly minSize = dyno.dynoFloat(1e9);
  /** Fraction of sampled splats this filter hides (estimate, from the sample). */
  hiddenFraction = 0;

  readonly modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const { center, scales, opacity } = dyno.splitGsplat(gsplat!).outputs;
    const outside = dyno.any(dyno.greaterThan(dyno.abs(dyno.sub(center, this.center)), this.halfExtents));
    const big = dyno.greaterThan(dyno.length(scales), this.minSize);
    const hide = dyno.and(this.enabled, dyno.and(outside, big));
    return { gsplat: dyno.combineGsplat({ gsplat: gsplat!, opacity: dyno.select(hide, dyno.dynoConst('float', 0), opacity) }) };
  });

  /**
   * Configure from object-space samples. `boxScale` widens the core box; `sizeQuantile` is
   * the size above which an outside splat counts as a floater.
   */
  configure(samples: SplatSamples, boxScale = 1.35, sizeQuantile = 0.9): boolean {
    const rule = computeFloaterRule(samples.centers, samples.sizes, boxScale, sizeQuantile);
    if (!rule) return false;
    this.center.value.set(...rule.center);
    this.halfExtents.value.set(...rule.halfExtents);
    this.minSize.value = rule.minSize;
    this.hiddenFraction = rule.hiddenFraction;
    return true;
  }

  attach(mesh: SplatMesh): void {
    mesh.objectModifiers = [this.modifier];
    mesh.updateGenerator();
  }

  setEnabled(mesh: SplatMesh | null, on: boolean): void {
    this.enabled.value = on;
    mesh?.updateVersion();
  }
}
