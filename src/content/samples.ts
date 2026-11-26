import type { SceneSource } from '../types/scene';

export type SampleCategory = 'objects' | 'art' | 'architecture' | 'interiors' | 'vehicles' | 'nature' | 'urban' | 'experimental' | 'construction';

export const CATEGORY_LABEL: Record<SampleCategory, string> = {
  objects: 'Objects',
  art: 'Art',
  architecture: 'Architecture',
  interiors: 'Interiors',
  vehicles: 'Vehicles',
  nature: 'Nature',
  urban: 'Urban',
  experimental: 'Experimental',
  construction: 'Construction',
};

/**
 * Rights tiers (see docs/research/plg-landing/07-sample-inventory.md):
 *  A        verified attribution (author + licence stated by the source) or Kodifly's own
 *  B        uploader-declared open licence on Hugging Face, no capture provenance stated
 *  internal publicly reachable, no asset licence: only visible with ?internal=1
 */
export type RightsTier = 'A' | 'B' | 'internal';

export interface Credit {
  author: string;
  authorUrl?: string;
  /** Where the file comes from (dataset / repo page). */
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
}

export interface Sample {
  id: string;
  title: string;
  description: string;
  categories: SampleCategory[];
  source: Extract<SceneSource, { kind: 'url' }>;
  /** Fast live preview (first N records of an importance-sorted .splat). */
  preview?: Extract<SceneSource, { kind: 'url' }>;
  /** Exact, from the file (bytes / 32 for .splat, header count for PLY). */
  splatCount?: number;
  /** Real render of this scene, produced by scripts/posters.mjs. */
  poster: string;
  credit: Credit;
  tier: RightsTier;
  /** false for scenes already stored Y-up (default: 3DGS/COLMAP Y-down, flipped). */
  upright?: boolean;
  useCase: { headline: string; body: string; cta: string };
}

const HF = (repo: string, path: string) => `https://huggingface.co/datasets/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`;
const HF_PAGE = (repo: string) => `https://huggingface.co/datasets/${repo}`;
const MIT = { license: 'MIT', licenseUrl: 'https://opensource.org/license/mit' };
const APACHE = { license: 'Apache-2.0', licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0' };
const CCBY = { license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' };
const url = (u: string, name: string, sizeBytes?: number) => ({ kind: 'url' as const, url: u, name, sizeBytes });

const USE = {
  object: { headline: 'Every detail, from every side.', body: 'SpatialSense keeps captures like this organised, shareable and measurable for your whole team.', cta: 'Discover SpatialSense' },
  place: { headline: 'Turn captures of places into a shared record.', body: 'SpatialSense lets teams share, measure and compare 3D captures of real sites over time.', cta: 'Discover SpatialSense' },
  build: { headline: 'Imagine comparing this against your BIM model.', body: 'SpatialSense overlays BIM on reality captures, tracks progress between visits and lets your team measure and comment.', cta: 'See what SpatialSense can do' },
};

export const SAMPLES: Sample[] = [
  {
    id: 'bmw-m235',
    title: 'BMW M235i',
    description: 'A white coupé captured in the open, every panel and reflection explorable.',
    categories: ['vehicles'],
    source: url(HF('roman-apollo/3dgs', 'postshot/m235/m235.splat'), 'm235.splat', 8_192_288),
    splatCount: 256_009,
    poster: '/posters/bmw-m235.jpg',
    credit: { author: 'roman-apollo', sourceUrl: HF_PAGE('roman-apollo/3dgs'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'angel',
    title: 'Angel',
    description: 'A weathered stone angel among fresh flowers.',
    categories: ['art'],
    source: url(HF('Nehc/splats', 'angel.splat'), 'angel.splat', 17_292_064),
    splatCount: 540_377,
    poster: '/posters/angel.jpg',
    credit: { author: 'Nehc', sourceUrl: HF_PAGE('Nehc/splats'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'knock-hall',
    title: 'Knock Community Hall',
    description: 'A red-brick hall with its cupola and lawn, captured from the air.',
    categories: ['architecture'],
    source: url('https://raw.githubusercontent.com/playcanvas/engine/main/examples/assets/splats/knock-community-hall.sog', 'knock-community-hall.sog', 27_830_709),
    poster: '/posters/knock-hall.jpg',
    credit: { author: 'scbenoit', authorUrl: 'https://superspl.at/user?id=scbenoit', sourceUrl: 'https://superspl.at/scene/0ff2e6dc', ...CCBY },
    tier: 'A',
    useCase: USE.place,
  },
  {
    id: 'water-lily',
    title: 'Water lily',
    description: 'Two blooms opening on a bed of lily pads.',
    categories: ['nature'],
    source: url(HF('Nehc/splats', 'water_lily.splat'), 'water_lily.splat', 32_743_360),
    splatCount: 1_023_230,
    poster: '/posters/water-lily.jpg',
    credit: { author: 'Nehc', sourceUrl: HF_PAGE('Nehc/splats'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'acoustic-guitar',
    title: 'Acoustic guitar',
    description: 'Wood grain, strings and sound hole in 60,000 splats.',
    categories: ['objects'],
    source: url(HF('roman-apollo/3dgs', 'postshot/guitar-1/guitar-1.splat'), 'guitar-1.splat', 1_933_088),
    splatCount: 60_409,
    poster: '/posters/acoustic-guitar.jpg',
    credit: { author: 'roman-apollo', sourceUrl: HF_PAGE('roman-apollo/3dgs'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'museum-sculpture',
    title: 'Museum sculpture',
    description: 'A carved column of figures, as if in a gallery hall.',
    categories: ['art'],
    source: url(HF('Carsamba/gaussian-splats', 'museum1.splat'), 'museum1.splat', 10_286_880),
    splatCount: 321_465,
    poster: '/posters/museum-sculpture.jpg',
    credit: { author: 'Carsamba', sourceUrl: HF_PAGE('Carsamba/gaussian-splats'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'motorcycles',
    title: 'Motorcycles',
    description: 'Two bikes parked side by side, ready to walk around.',
    categories: ['vehicles'],
    source: url(HF('roman-apollo/3dgs', 'postshot/bikes/bikes_3.splat'), 'bikes_3.splat', 9_040_000),
    splatCount: 282_500,
    poster: '/posters/motorcycles.jpg',
    credit: { author: 'roman-apollo', sourceUrl: HF_PAGE('roman-apollo/3dgs'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'tubingen',
    title: 'Tübingen old town',
    description: 'Half-timbered façades around a historic square.',
    categories: ['urban'],
    source: url(HF('mini99/Gaussian-Splat', 'tubingen.compressed.ply'), 'tubingen.compressed.ply', 53_002_285),
    splatCount: 3_255_375,
    poster: '/posters/tubingen.jpg',
    credit: { author: 'mini99', sourceUrl: HF_PAGE('mini99/Gaussian-Splat'), ...CCBY },
    tier: 'B',
    useCase: USE.place,
  },
  {
    id: 'carved-chest',
    title: 'Carved stone chest',
    description: 'Rosettes and relief carving on a weathered stone chest.',
    categories: ['art', 'objects'],
    source: url(HF('Nehc/splats', 'chest.splat'), 'chest.splat', 11_545_536),
    splatCount: 360_798,
    poster: '/posters/carved-chest.jpg',
    credit: { author: 'Nehc', sourceUrl: HF_PAGE('Nehc/splats'), ...MIT },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'model-y',
    title: 'Model Y, imagined',
    description: 'A car generated from a single photo by an AI model. Only the photographed side is real.',
    categories: ['experimental', 'vehicles'],
    source: url(HF('cfahlgren1/idol-tesla-model-y-splat', 'model-y.ply'), 'model-y.ply', 71_303_585),
    splatCount: 1_048_576,
    poster: '/posters/model-y.jpg',
    credit: { author: 'cfahlgren1', sourceUrl: HF_PAGE('cfahlgren1/idol-tesla-model-y-splat'), ...APACHE },
    tier: 'B',
    useCase: USE.object,
  },
  {
    id: 'park-bench',
    title: 'Park bench',
    description: 'A wooden bench under ivy, a quiet corner of a city park.',
    categories: ['nature', 'urban'],
    source: url(HF('Nehc/splats', 'bench.splat'), 'bench.splat', 30_089_888),
    splatCount: 940_309,
    poster: '/posters/park-bench.jpg',
    credit: { author: 'Nehc', sourceUrl: HF_PAGE('Nehc/splats'), ...MIT },
    tier: 'B',
    useCase: USE.place,
  },
  {
    id: 'chrysler',
    title: 'Chrysler Building',
    description: 'The Art Deco tower, seen from its flank.',
    categories: ['urban', 'architecture'],
    source: url(HF('kedardes/splats', 'Chrysler Building Lateral cleaned.splat'), 'chrysler.splat', 10_367_712),
    splatCount: 323_991,
    poster: '/posters/chrysler.jpg',
    credit: { author: 'kedardes', sourceUrl: HF_PAGE('kedardes/splats'), ...APACHE },
    tier: 'B',
    upright: false,
    useCase: USE.place,
  },
  {
    id: 'church-aerial',
    title: 'Church, from the air',
    description: 'A village church and its grounds, captured by drone.',
    categories: ['architecture'],
    source: url(HF('Nehc/splats', 'church.splat'), 'church.splat', 54_966_592),
    splatCount: 1_717_706,
    poster: '/posters/church-aerial.jpg',
    credit: { author: 'Nehc', sourceUrl: HF_PAGE('Nehc/splats'), ...MIT },
    tier: 'B',
    useCase: USE.place,
  },
  {
    id: 'slot-machines',
    title: 'Slot machines',
    description: 'A row of Las Vegas machines, reconstructed from a phone video.',
    categories: ['experimental'],
    source: url(HF('kedardes/splats', 'Slot Machines (video to splat) compressed.ply'), 'slot-machines.compressed.ply', 49_002_109),
    splatCount: 3_027_124,
    poster: '/posters/slot-machines.jpg',
    credit: { author: 'kedardes', sourceUrl: HF_PAGE('kedardes/splats'), ...APACHE },
    tier: 'B',
    useCase: USE.place,
  },
  {
    id: 'construction-site',
    title: 'Steel-frame construction site',
    description: 'A live site mid-build (columns, crane and plant), captured by drone.',
    categories: ['construction', 'architecture'],
    source: url('/samples/kodifly/construction.splat', 'construction.splat', 222_601_120),
    preview: { kind: 'url', url: '/samples/kodifly/construction.splat', name: 'construction.splat', sizeBytes: 222_601_120, rangeBytes: 12_000_000 },
    splatCount: 6_956_285,
    poster: '/posters/construction-site.jpg',
    credit: { author: 'Kodifly', authorUrl: 'https://kodifly.com', sourceUrl: 'https://www.spatialsense.app/', license: 'Kodifly · all rights reserved' },
    tier: 'A',
    useCase: USE.build,
  },
  // ── Internal only: public scenes with no stated asset licence ───────────────────────
  {
    id: 'hobbiton',
    title: 'Hobbiton (streamed)',
    description: 'A 35 M-splat landscape that streams coarse-first from a level-of-detail RAD file.',
    categories: ['nature', 'experimental'],
    source: url('https://storage.googleapis.com/forge-dev-public/asundqui/rad/260219/tijerin_w6_hobbiton-lod.rad', 'hobbiton-lod.rad', 645_971_032),
    splatCount: 35_046_917,
    poster: '/posters/hobbiton.jpg',
    credit: { author: 'World Labs', sourceUrl: 'https://sparkjs.dev', license: 'No licence stated' },
    tier: 'internal',
    useCase: USE.place,
  },
  {
    id: 'snow-street',
    title: 'Snowy street',
    description: 'An urban street scene in winter.',
    categories: ['urban'],
    source: url('https://sparkjs.dev/assets/splats/snow-street.spz', 'snow-street.spz'),
    poster: '/posters/snow-street.jpg',
    credit: { author: 'Spark samples', sourceUrl: 'https://sparkjs.dev', license: 'No licence stated' },
    tier: 'internal',
    useCase: USE.place,
  },
  {
    id: 'fireplace',
    title: 'Living room fireplace',
    description: 'A compact interior capture with fine detail.',
    categories: ['interiors'],
    source: url('https://sparkjs.dev/assets/splats/fireplace.spz', 'fireplace.spz'),
    poster: '/posters/fireplace.jpg',
    credit: { author: 'Spark samples', sourceUrl: 'https://sparkjs.dev', license: 'No licence stated' },
    tier: 'internal',
    useCase: USE.place,
  },
  {
    id: 'valley',
    title: 'Valley',
    description: 'An open landscape capture.',
    categories: ['nature'],
    source: url('https://sparkjs.dev/assets/splats/valley.spz', 'valley.spz'),
    poster: '/posters/valley.jpg',
    credit: { author: 'Spark samples', sourceUrl: 'https://sparkjs.dev', license: 'No licence stated' },
    tier: 'internal',
    useCase: USE.place,
  },
];

/** The hero subject: small, striking, publicly usable. */
export const HERO_SAMPLE_ID = 'bmw-m235';

export function internalSamplesEnabled(search = typeof location !== 'undefined' ? location.search : ''): boolean {
  return new URLSearchParams(search).get('internal') === '1';
}

/** Public scenes always; internal (unlicensed) ones only in internal mode. */
export function visibleSamples(internal = internalSamplesEnabled()): Sample[] {
  return SAMPLES.filter((s) => s.tier !== 'internal' || internal);
}

export function sampleById(id: string, internal = internalSamplesEnabled()): Sample | undefined {
  return visibleSamples(internal).find((s) => s.id === id);
}

/** Categories that actually have scenes (never show empty filters), in display order. */
export function populatedCategories(samples: Sample[]): SampleCategory[] {
  const set = new Set(samples.flatMap((s) => s.categories));
  return (Object.keys(CATEGORY_LABEL) as SampleCategory[]).filter((c) => set.has(c));
}
