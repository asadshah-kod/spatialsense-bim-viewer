/**
 * Prerender crawlable HTML for every route after `vite build`: one index.html per static route
 * and per gallery sample, each with its own title, description, canonical, Open Graph/Twitter
 * tags, JSON-LD and the page's real heading, intro and links. No 3D: the app mounts on top.
 * Also writes sitemap.xml and robots.txt.
 *
 *   npm run build        (runs this last)
 *   VITE_SITE_URL=https://example.com npm run build
 *
 * Runs under vite-node so it shares src/content/seo.ts and the sample data with the app.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { formatPostDate, POSTS } from '../src/content/blog';
import { CATEGORY_LABEL, type Sample, visibleSamples } from '../src/content/samples';
import { jsonLdFor, pageSeo, SITE_NAME, siteOrigin } from '../src/content/seo';
import { formatBytes, MAX_IFC_MB, schemaLabel } from '../src/engine/loaders/formats';
import { parseRoute, type Route } from '../src/router';

const DIST = path.resolve('dist');
const origin = siteOrigin(process.env.VITE_SITE_URL);
const samples = visibleSamples(false);

const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`;
const external = (href: string, text: string) => `<a href="${esc(href)}" rel="noopener noreferrer">${esc(text)}</a>`;

function credit(s: Sample): string {
  return `${esc(s.credit.author)} · ${s.credit.licenseUrl ? external(s.credit.licenseUrl, s.credit.license) : esc(s.credit.license)}`;
}

function sampleItem(s: Sample): string {
  return `<li>${link(`/explore/${s.id}`, s.title)}: ${esc(s.description)} ${esc(schemaLabel(s.schema))}, ${s.elementCount.toLocaleString('en-US')} elements. ${credit(s)}</li>`;
}

/** The body for one route: heading, lead and the links a crawler should follow. */
function body(route: Route): string {
  const seo = pageSeo(route);
  const nav = `<nav aria-label="Site">${[
    link('/', 'Home'),
    link('/explore', 'Gallery'),
    link('/blog', 'Blog'),
    link('/view', 'Open an IFC file'),
    link('/credits', 'Model credits'),
    link('/get-a-walkthrough', 'Get a walkthrough'),
  ].join(' · ')}</nav>`;
  const crumbs =
    seo.breadcrumbs.length > 1
      ? `<nav aria-label="Breadcrumb"><ol>${seo.breadcrumbs.map((c) => `<li>${link(c.path, c.name)}</li>`).join('')}</ol></nav>`
      : '';
  const head = `${nav}${crumbs}<h1>${esc(seo.h1)}</h1><p>${esc(seo.lead)}</p>`;

  switch (route.name) {
    case 'home':
      return `${head}
<h2>Opens in your browser</h2><p>IFC2X3, IFC4 and IFC4X3, up to ${MAX_IFC_MB} MB. Drop a .ifc file anywhere on the page.</p>
<h2>Stays on your device</h2><p>Your model is converted and rendered in the browser with web-ifc and That Open Fragments. Nothing is uploaded.</p>
<h2>Measure in metres</h2><p>Click two points on the model. Points snap to corners, edges and faces.</p>
<h2>Buildings and infrastructure, in 3D</h2><ul>${samples.map(sampleItem).join('')}</ul>`;
    case 'explore':
      return `${head}<ul>${samples.map(sampleItem).join('')}</ul><p>${link('/credits', 'Model credits and licences')}</p>`;
    case 'sample': {
      const s = samples.find((x) => x.id === route.id)!;
      return `${head}
<dl>
<dt>IFC schema</dt><dd>${esc(s.schema)}</dd>
<dt>Elements</dt><dd>${s.elementCount.toLocaleString('en-US')}</dd>
<dt>Storeys</dt><dd>${s.storeys}</dd>
<dt>IFC classes</dt><dd>${s.categoriesCount}</dd>
<dt>Original file</dt><dd>${external(s.originalUrl, s.source.name)} (${esc(formatBytes(s.sizeBytes))})</dd>
<dt>Category</dt><dd>${esc(s.categories.map((c) => CATEGORY_LABEL[c]).join(', '))}</dd>
<dt>Author and licence</dt><dd>${credit(s)} · ${external(s.credit.sourceUrl, 'source')}</dd>
</dl>
<p>Converted from the original IFC to That Open Fragments for fast loading; the original is linked unchanged.</p>
<h2>More models</h2><ul>${samples.filter((x) => x.id !== s.id).map((x) => `<li>${link(`/explore/${x.id}`, x.title)}</li>`).join('')}</ul>`;
    }
    case 'view':
      return `${head}<p>The file is read, converted to That Open Fragments in a background worker and shown with Three.js, all on your device. Distance measurement, fit, focus, fly keys, quality levels and PNG export are included.</p>`;
    case 'credits':
      return `${head}<p>For fast loading, each model is converted from its original IFC to That Open Fragments; the original files are linked unchanged.</p><ul>${samples
        .map((s) => `<li>${link(`/explore/${s.id}`, s.title)}: ${credit(s)} · ${external(s.credit.sourceUrl, 'source')} · ${external(s.originalUrl, 'original IFC')} · ${esc(s.schema)}</li>`)
        .join('')}</ul>`;
    case 'blog':
      return `${head}<ul>${POSTS.map((p) => `<li>${link(`/blog/${p.slug}`, p.title)}: ${esc(p.description)} <time datetime="${p.date}">${esc(formatPostDate(p.date))}</time> · ${p.readingMinutes} min read</li>`).join('')}</ul>`;
    case 'post': {
      const p = POSTS.find((x) => x.slug === route.slug)!;
      const more = POSTS.filter((x) => x.slug !== p.slug).slice(0, 2);
      return `${nav}${crumbs}<article><h1>${esc(p.title)}</h1><p>${esc(p.description)}</p><p><time datetime="${p.date}">${esc(formatPostDate(p.date))}</time> · ${p.readingMinutes} min read · ${esc(p.author)}</p>
${p.html}</article><h2>Keep reading</h2><ul>${more.map((x) => `<li>${link(`/blog/${x.slug}`, x.title)}: ${esc(x.description)}</li>`).join('')}</ul>`;
    }
    default:
      return head;
  }
}

function headTags(route: Route, pathName: string): string {
  const seo = pageSeo(route);
  const url = origin + pathName;
  const image = origin + seo.image;
  const ld = JSON.stringify(jsonLdFor(route, origin)).replace(/</g, '\\u003c');
  return [
    `<title>${esc(seo.title)}</title>`,
    `<meta name="description" content="${esc(seo.description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="${seo.type ?? 'website'}" />`,
    ...(seo.publishedTime ? [`<meta property="article:published_time" content="${seo.publishedTime}" />`, `<meta property="article:modified_time" content="${seo.modifiedTime ?? seo.publishedTime}" />`] : []),
    `<meta property="og:site_name" content="${esc(SITE_NAME)}" />`,
    `<meta property="og:title" content="${esc(seo.title)}" />`,
    `<meta property="og:description" content="${esc(seo.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(seo.title)}" />`,
    `<meta name="twitter:description" content="${esc(seo.description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    `<script id="route-jsonld" type="application/ld+json">${ld}</script>`,
  ].join('\n    ');
}

const template = await readFile(path.join(DIST, 'index.html'), 'utf8');
if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html has no empty #root to fill: run vite build first');
const paths = ['/', '/explore', '/view', '/get-a-walkthrough', '/credits', ...samples.map((s) => `/explore/${s.id}`), '/blog', ...POSTS.map((p) => `/blog/${p.slug}`)];

for (const p of paths) {
  const route = parseRoute(p);
  const html = template
    .replace(/<title>[^<]*<\/title>/, headTags(route, p))
    .replace('<div id="root"></div>', `<div id="root"><main class="site-wrap prerendered">${body(route)}</main></div>`);
  // /explore → explore.html (clean URLs) and explore/index.html (trailing slash): both hosts' conventions
  const dir = path.join(DIST, p);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), html);
  if (p !== '/') await writeFile(`${dir}.html`, html);
}

const today = new Date().toISOString().slice(0, 10);
await writeFile(
  path.join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((p) => `  <url><loc>${esc(origin + p)}</loc><lastmod>${today}</lastmod></url>`)
    .join('\n')}\n</urlset>\n`,
);
await writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
process.stdout.write(`Prerendered ${paths.length} routes for ${origin}; wrote sitemap.xml and robots.txt.\n`);
