import { useEffect } from 'react';

import { formatPostDate, type Post, POSTS } from '../../content/blog';
import { sampleById } from '../../content/samples';
import { track } from '../../growth/events';
import { SPATIALSENSE_FREE_TRIAL, spatialSenseUrl } from '../../growth/links';
import { navigate } from '../../router';
import { Icon } from '../common/Icon';
import { AppLink, SiteFooter } from './SiteChrome';

/** /blog: the newest post as a feature card, the rest in a grid (same markup as the Splat Viewer's blog). */
export function BlogIndex() {
  useEffect(() => track('landing_page_viewed', { page: 'blog' }), []);
  const [first, ...rest] = POSTS;
  return (
    <>
      <div className="site-wrap">
        <header className="explore-head">
          <p className="kicker">Blog</p>
          <h1>BIM, explained.</h1>
          <p>Guides on IFC files, BIM formats, and putting models to work on real projects.</p>
        </header>
        {first && <PostCard post={first} feature />}
        <div className="post-grid">
          {rest.map((p) => (
            <PostCard key={p.slug} post={p} />
          ))}
        </div>
      </div>
      <SiteFooter />
    </>
  );
}

function PostCard({ post, feature = false }: { post: Post; feature?: boolean }) {
  return (
    <AppLink to={`/blog/${post.slug}`} className={`post-card${feature ? ' feature' : ''}`} data-testid={`post-card-${post.slug}`}>
      {post.image && <img src={post.image} alt="" loading={feature ? 'eager' : 'lazy'} />}
      <span className="body">
        <span className="meta">
          {formatPostDate(post.date)} · {post.readingMinutes} min read
        </span>
        <h2>{post.title}</h2>
        <p>{post.description}</p>
      </span>
    </AppLink>
  );
}

/** /blog/:slug */
export function BlogPost({ post }: { post: Post }) {
  useEffect(() => track('landing_page_viewed', { page: 'blog_post', sample_id: post.slug }), [post.slug]);
  const sample = post.sample ? sampleById(post.sample) : undefined;
  const related = POSTS.filter((p) => p.slug !== post.slug).slice(0, 2);
  const trial = post.cta === 'trial' ? spatialSenseUrl('blog', SPATIALSENSE_FREE_TRIAL, { post: post.slug }) : null;
  return (
    <>
      <article className="site-wrap post" itemScope itemType="https://schema.org/BlogPosting">
        <nav className="post-crumbs" aria-label="Breadcrumb">
          <AppLink to="/blog">Blog</AppLink>
        </nav>
        <header>
          <h1 itemProp="headline">{post.title}</h1>
          <p className="lede">{post.description}</p>
          <p className="post-meta">
            <time dateTime={post.date} itemProp="datePublished">
              {formatPostDate(post.date)}
            </time>{' '}
            · {post.readingMinutes} min read · <span itemProp="author">{post.author}</span>
          </p>
        </header>
        {post.image && <img className="post-hero" src={post.image} alt="" />}
        {sample && (
          <p className="post-try">
            <button className="b primary" onClick={() => navigate(`/explore/${sample.id}`)}>
              Open the {sample.title.toLowerCase()} in 3D <Icon name="arrowRight" />
            </button>
          </p>
        )}
        <div
          className="prose"
          itemProp="articleBody"
          dangerouslySetInnerHTML={{ __html: post.html }}
          onClick={(e) => {
            // in-site links navigate without a page load
            const a = (e.target as HTMLElement).closest('a');
            const href = a?.getAttribute('href');
            if (!a || !href?.startsWith('/') || e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            navigate(href);
          }}
        />
        <aside className="post-cta">
          <p className="kicker">SpatialSense for teams</p>
          <h2>Put your models to work.</h2>
          <p>Share models with anyone by link, overlay them on drone and laser captures of the site, and track issues and progress in one place.</p>
          <div className="row">
            {trial ? (
              <a className="b primary" href={trial} onClick={() => track('upgrade_cta_clicked', { cta_id: 'blog_trial', placement: 'blog', sample_id: post.slug })}>
                Start a free trial <Icon name="arrowRight" />
              </a>
            ) : (
              <AppLink to="/get-a-walkthrough" className="b primary" onClick={() => track('upgrade_cta_clicked', { cta_id: 'blog_walkthrough', placement: 'blog', sample_id: post.slug })}>
                Get a walkthrough <Icon name="arrowRight" />
              </AppLink>
            )}
            <a className="b ghost" href={spatialSenseUrl('blog', undefined, { post: post.slug })} onClick={() => track('upgrade_cta_clicked', { cta_id: 'blog_discover', placement: 'blog', sample_id: post.slug })}>
              Discover SpatialSense
            </a>
          </div>
        </aside>
        {related.length > 0 && (
          <section className="post-related" aria-labelledby="related-title">
            <h2 id="related-title">Keep reading</h2>
            <div className="post-grid">
              {related.map((p) => (
                <PostCard key={p.slug} post={p} />
              ))}
            </div>
          </section>
        )}
      </article>
      <SiteFooter />
    </>
  );
}
