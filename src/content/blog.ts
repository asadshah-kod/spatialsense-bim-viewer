import { marked } from 'marked';

/**
 * Blog posts: Markdown files in ./blog with a small frontmatter block, parsed the same way the
 * SpatialSense Splat Viewer does. Shared by the app and scripts/prerender.ts.
 */
export interface Post {
  slug: string;
  title: string;
  description: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  updated?: string;
  author: string;
  tags: string[];
  /** Root-relative hero image (a real render of a gallery sample). */
  image?: string;
  /** Gallery sample id for the "Open the … in 3D" button. */
  sample?: string;
  cta: 'trial' | 'walkthrough';
  draft: boolean;
  markdown: string;
  html: string;
  readingMinutes: number;
}

const files = import.meta.glob('./blog/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Posts that share a date are listed in this order (the first one is the featured card). */
const ORDER = ['what-is-an-ifc-file', 'ifc-file-formats-explained', 'bim-for-construction'];

function parse(slug: string, raw: string): Post {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`blog/${slug}.md: missing frontmatter`);
  const fm: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line.trim());
    if (kv) fm[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '');
  }
  for (const key of ['title', 'description', 'date']) if (!fm[key]) throw new Error(`blog/${slug}.md: missing "${key}"`);
  const markdown = m[2]!.trim();
  const words = markdown.split(/\s+/).length;
  return {
    slug,
    title: fm.title!,
    description: fm.description!,
    date: fm.date!,
    updated: fm.updated || undefined,
    author: fm.author || 'SpatialSense team',
    tags: (fm.tags ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    image: fm.image || undefined,
    sample: fm.sample || undefined,
    cta: fm.cta === 'trial' ? 'trial' : 'walkthrough',
    draft: fm.draft === 'true',
    markdown,
    html: marked.parse(markdown, { async: false }),
    readingMinutes: Math.max(1, Math.round(words / 220)),
  };
}

const rank = (slug: string) => (ORDER.includes(slug) ? ORDER.indexOf(slug) : ORDER.length);

export const POSTS: Post[] = Object.entries(files)
  .map(([file, raw]) => parse(file.replace(/^.*\/|\.md$/g, ''), raw))
  .filter((p) => !p.draft)
  .sort((a, b) => b.date.localeCompare(a.date) || rank(a.slug) - rank(b.slug));

export function postBySlug(slug: string): Post | undefined {
  return POSTS.find((p) => p.slug === slug);
}

/** "27 November 2026", as on the live site. */
export function formatPostDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
