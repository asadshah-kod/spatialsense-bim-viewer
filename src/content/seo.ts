import { MAX_IFC_LABEL } from '../engine/loaders/formats';
import type { Route } from '../router';
import { POSTS, postBySlug } from './blog';
import { CATEGORY_LABEL, type Sample, sampleById, visibleSamples } from './samples';

/**
 * Per-route search metadata and structured data, shared by the app (applyMeta, on every
 * navigation) and scripts/prerender.ts (static HTML for every route at build time), so the
 * two can never disagree. Wording adapted from the SpatialSense unified viewer's IFC pages
 * (apps/unified-viewer/src/data/seo/modelPages.ts), limited to what this app does.
 */
export const SITE_NAME = 'SpatialSense BIM Viewer';

/** Placeholder until the production domain is set; override with VITE_SITE_URL at build. */
export const DEFAULT_SITE_URL = 'https://bim.spatialsense.app';

export function siteOrigin(env: string | undefined): string {
  return (env || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

export const SITE_DESC = `Free online IFC viewer. Open IFC2X3, IFC4 and IFC4X3 models up to ${MAX_IFC_LABEL} in your browser and measure distances. Nothing to install; your file never leaves your device.`;

export interface PageSeo {
  title: string;
  description: string;
  /** Root-relative poster used for Open Graph / Twitter cards. */
  image: string;
  /** Visible page heading and lead, used in the prerendered HTML. */
  h1: string;
  lead: string;
  breadcrumbs: { name: string; path: string }[];
  /** Open Graph type: articles for blog posts, else website. */
  type?: 'website' | 'article';
  publishedTime?: string;
  modifiedTime?: string;
}

const HOME_CRUMB = { name: 'Home', path: '/' };
const GALLERY_CRUMB = { name: 'Gallery', path: '/explore' };

export function sampleDescription(s: Sample): string {
  return `${s.description} ${s.schema} model with ${s.elementCount.toLocaleString('en-US')} elements, by ${s.credit.author} (${s.credit.license}). Open it in 3D in your browser.`;
}

export function pageSeo(route: Route): PageSeo {
  switch (route.name) {
    case 'home':
      return {
        title: 'Free Online IFC Viewer: open BIM models in 3D | SpatialSense',
        description: SITE_DESC,
        image: '/posters/building-architecture.jpg',
        h1: 'Explore your model in 3D.',
        lead: 'Open an IFC model in your browser. Nothing to install, and your files never leave your device.',
        breadcrumbs: [HOME_CRUMB],
      };
    case 'explore':
      return {
        title: 'IFC sample models: buildings and infrastructure in 3D | SpatialSense',
        description: `${visibleSamples().length} openly licensed IFC models from buildingSMART and BIM Whale: architecture, structure, services, bridges, roads and rail. Open any of them in 3D in your browser.`,
        image: '/posters/infra-bridge.jpg',
        h1: 'Explore in 3D.',
        lead: `${visibleSamples().length} openly licensed IFC models, from buildings to bridges, roads and rail.`,
        breadcrumbs: [HOME_CRUMB, GALLERY_CRUMB],
      };
    case 'sample': {
      const s = sampleById(route.id);
      if (!s) return notFound();
      return {
        title: `${s.title}: ${s.schema} sample model | SpatialSense BIM Viewer`,
        description: sampleDescription(s),
        image: s.poster,
        h1: s.title,
        lead: s.description,
        breadcrumbs: [HOME_CRUMB, GALLERY_CRUMB, { name: s.title, path: `/explore/${s.id}` }],
      };
    }
    case 'view':
      return {
        title: 'Open an IFC file online | SpatialSense BIM Viewer',
        description: `Open an .ifc file up to ${MAX_IFC_LABEL}. It is converted and shown in your browser with web-ifc and That Open Fragments, and never uploaded.`,
        image: '/posters/building-architecture.jpg',
        h1: 'Open an IFC model.',
        lead: `IFC2X3, IFC4 and IFC4X3 files up to ${MAX_IFC_LABEL}. The file is converted and shown in this browser and never uploaded.`,
        breadcrumbs: [HOME_CRUMB, { name: 'Open an IFC model', path: '/view' }],
      };
    case 'walkthrough':
      return {
        title: 'Get a SpatialSense walkthrough | SpatialSense',
        description: 'See your project in SpatialSense: IFC models over site captures, sharing, issues and progress tracking.',
        image: '/posters/building-structural.jpg',
        h1: 'See your project in SpatialSense.',
        lead: "Pick what you'd like to see. We'll take you to SpatialSense to finish. It takes a minute, and there's no commitment.",
        breadcrumbs: [HOME_CRUMB, { name: 'Get a walkthrough', path: '/get-a-walkthrough' }],
      };
    case 'blog':
      return {
        title: 'Blog: IFC files, BIM formats and BIM on site | SpatialSense',
        description: 'Guides on IFC files, BIM file formats, and putting building models to work on construction and property projects.',
        image: POSTS[0]?.image ?? '/posters/tall-building.jpg',
        h1: 'BIM, explained.',
        lead: 'Guides on IFC files, BIM formats, and putting models to work on real projects.',
        breadcrumbs: [HOME_CRUMB, { name: 'Blog', path: '/blog' }],
      };
    case 'post': {
      const p = postBySlug(route.slug);
      if (!p) return notFound();
      return {
        title: `${p.title} | SpatialSense`,
        description: p.description,
        image: p.image ?? '/posters/tall-building.jpg',
        h1: p.title,
        lead: p.description,
        breadcrumbs: [HOME_CRUMB, { name: 'Blog', path: '/blog' }, { name: p.title, path: `/blog/${p.slug}` }],
        type: 'article',
        publishedTime: p.date,
        modifiedTime: p.updated ?? p.date,
      };
    }
    case 'credits':
      return {
        title: 'Model credits and licences | SpatialSense BIM Viewer',
        description: 'Author, licence, source and IFC schema of every sample model in the SpatialSense BIM Viewer gallery.',
        image: '/posters/building-architecture.jpg',
        h1: 'Model credits.',
        lead: "Every gallery model is shown under its author's licence.",
        breadcrumbs: [HOME_CRUMB, { name: 'Credits', path: '/credits' }],
      };
    default:
      return notFound();
  }
}

function notFound(): PageSeo {
  return {
    title: 'Page not found | SpatialSense BIM Viewer',
    description: SITE_DESC,
    image: '/posters/building-architecture.jpg',
    h1: 'Page not found',
    lead: 'Try the gallery, or open an IFC model from your computer.',
    breadcrumbs: [HOME_CRUMB],
  };
}

type JsonLd = Record<string, unknown>;

/** As on the SpatialSense Splat Viewer: SpatialSense, with its logo, part of Kodifly. */
const PUBLISHER = (origin: string) => ({
  '@type': 'Organization',
  name: 'SpatialSense',
  url: 'https://www.spatialsense.app/',
  logo: `${origin}/brand/spatialsense-logo.svg`,
  parentOrganization: { '@type': 'Organization', name: 'Kodifly', url: 'https://kodifly.com' },
});

function softwareApplication(origin: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    url: `${origin}/`,
    description: SITE_DESC,
    applicationCategory: 'DesignApplication',
    applicationSubCategory: 'BIM viewer',
    operatingSystem: 'Web',
    browserRequirements: 'Requires a browser with WebGL 2 and WebAssembly',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: [
      'Opens IFC2X3, IFC4 and IFC4X3 (.ifc) files',
      `Files up to ${MAX_IFC_LABEL}, converted in the browser`,
      'Files never leave the device',
      'Distance measurement with snapping',
      'PNG export',
    ],
    publisher: PUBLISHER(origin),
  };
}

function model3d(s: Sample, origin: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': '3DModel',
    name: s.title,
    description: sampleDescription(s),
    url: `${origin}/explore/${s.id}`,
    image: `${origin}${s.poster}`,
    encodingFormat: 'application/x-step',
    contentUrl: s.originalUrl,
    genre: s.categories.map((c) => CATEGORY_LABEL[c]).join(', '),
    license: s.credit.licenseUrl ?? s.credit.sourceUrl,
    creator: { '@type': s.credit.author.includes('buildingSMART') ? 'Organization' : 'Person', name: s.credit.author },
    isBasedOn: s.credit.sourceUrl,
  };
}

/** Structured data for a route: WebSite and breadcrumbs everywhere, plus the page's own entity. */
export function jsonLdFor(route: Route, origin: string): JsonLd[] {
  const seo = pageSeo(route);
  const out: JsonLd[] = [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${origin}/`, publisher: PUBLISHER(origin) },
  ];
  if (seo.breadcrumbs.length > 1) {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: seo.breadcrumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: origin + c.path })),
    });
  }
  if (route.name === 'home' || route.name === 'view') out.push(softwareApplication(origin));
  if (route.name === 'explore' || route.name === 'credits') {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: seo.h1,
      url: origin + (route.name === 'explore' ? '/explore' : '/credits'),
      hasPart: visibleSamples().map((s) => model3d(s, origin)),
    });
  }
  if (route.name === 'blog') {
    out.push({
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: 'SpatialSense blog',
      url: `${origin}/blog`,
      blogPost: POSTS.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${origin}/blog/${p.slug}`, datePublished: p.date })),
    });
  }
  if (route.name === 'post') {
    const p = postBySlug(route.slug);
    if (p) {
      out.push({
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: p.title,
        description: p.description,
        url: `${origin}/blog/${p.slug}`,
        mainEntityOfPage: `${origin}/blog/${p.slug}`,
        datePublished: p.date,
        dateModified: p.updated ?? p.date,
        author: { '@type': 'Organization', name: p.author },
        publisher: PUBLISHER(origin),
        keywords: p.tags.join(', '),
        ...(p.image ? { image: `${origin}${p.image}` } : {}),
      });
    }
  }
  if (route.name === 'sample') {
    const s = sampleById(route.id);
    if (s) out.push(model3d(s, origin));
  }
  return out;
}
