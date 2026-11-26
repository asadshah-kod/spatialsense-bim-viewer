import type { SceneSource } from '../types/scene';
import data from './sampleData.json';

/**
 * Gallery samples. The data (titles, credits, pinned source URLs, measured facts) lives in
 * sampleData.json, which scripts/build-samples.mjs reads to convert each IFC to `.frag` and
 * writes back with the facts it measured (schema, elements, storeys, categories, timing).
 *
 * Rights tiers:
 *  - A: licence verified at source (every sample here).
 *  - B: licence declared by an uploader, without provenance (none).
 *  - internal: no licence; shown only with ?internal=1 (none).
 */
export type SampleCategory = 'architecture' | 'structure' | 'services' | 'infrastructure' | 'landscape' | 'components';

export const CATEGORY_LABEL: Record<SampleCategory, string> = {
  architecture: 'Architecture',
  structure: 'Structure',
  services: 'Services',
  infrastructure: 'Infrastructure',
  landscape: 'Landscape',
  components: 'Components',
};

export type RightsTier = 'A' | 'B' | 'internal';

export interface Credit {
  author: string;
  authorUrl?: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
}

export interface Sample {
  id: string;
  title: string;
  description: string;
  categories: SampleCategory[];
  /** The pre-converted model the viewer opens. */
  source: Extract<SceneSource, { kind: 'url' }>;
  /** The original IFC at its pinned upstream revision. */
  originalUrl: string;
  /** The same IFC bytes, served by this site. */
  downloadUrl: string;
  /** IFC schema from the original file's header. */
  schema: string;
  elementCount: number;
  storeys: number;
  categoriesCount: number;
  sizeBytes: number;
  poster: string;
  credit: Credit;
  tier: RightsTier;
  /** The sample → product prompt shown after a while in the viewer. */
  useCase: { headline: string; body: string; cta: string };
}

const USE_CASE = {
  headline: 'Check the model against the site.',
  body: 'SpatialSense overlays IFC models on drone and laser captures of the real site, and keeps issues and progress with the model.',
  cta: 'Explore SpatialSense',
};

export const SAMPLES: Sample[] = data.map((s) => ({
  id: s.id,
  title: s.title,
  description: s.description,
  categories: s.categories as SampleCategory[],
  source: {
    kind: 'url',
    url: `/samples/${s.id}.frag`,
    name: s.originalName,
    sizeBytes: s.fragmentBytes,
    prebuilt: { schema: s.schema, conversionMs: s.conversionMs, sourceBytes: s.sizeBytes },
  },
  originalUrl: s.originalUrl,
  downloadUrl: s.downloadUrl,
  schema: s.schema,
  elementCount: s.elementCount,
  storeys: s.storeys,
  categoriesCount: s.categoriesCount,
  sizeBytes: s.sizeBytes,
  poster: `/posters/${s.id}.jpg`,
  credit: s.credit,
  tier: 'A',
  useCase: USE_CASE,
}));

export const HERO_SAMPLE_ID = 'building-architecture';

export function internalSamplesEnabled(search = typeof location !== 'undefined' ? location.search : ''): boolean {
  return new URLSearchParams(search).get('internal') === '1';
}

export function visibleSamples(internal = internalSamplesEnabled()): Sample[] {
  return SAMPLES.filter((s) => internal || s.tier !== 'internal');
}

export function sampleById(id: string, internal = internalSamplesEnabled()): Sample | undefined {
  return visibleSamples(internal).find((s) => s.id === id);
}

/** Categories that have at least one visible sample, in display order. */
export function populatedCategories(samples: Sample[]): SampleCategory[] {
  const set = new Set(samples.flatMap((s) => s.categories));
  return (Object.keys(CATEGORY_LABEL) as SampleCategory[]).filter((c) => set.has(c));
}
