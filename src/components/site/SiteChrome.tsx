import { type ReactNode, useEffect, useRef, useState } from 'react';

import { track } from '../../growth/events';
import { spatialSenseUrl } from '../../growth/links';
import { navigate, type Route } from '../../router';

export function Logo({ height = 20, className = 'logo' }: { height?: number; className?: string }) {
  return <img src="/brand/spatialsense-logo.svg" alt="SpatialSense" height={height} width={Math.round(height * 5.75)} className={className} />;
}

/** In-app link that uses the history router (keeps ?internal etc.). */
export function AppLink({ to, children, className, onClick, ...rest }: { to: string; children: ReactNode; className?: string; onClick?: () => void } & Record<string, unknown>) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

/** Transparent over the hero; a quiet frosted bar once the page scrolls. */
export function SiteNav({ onOpenFile, route }: { onOpenFile: () => void; route: Route }) {
  const [scrolled, setScrolled] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const scroller = ref.current?.closest('.site');
    if (!scroller) return;
    const on = () => setScrolled(scroller.scrollTop > 8);
    on();
    scroller.addEventListener('scroll', on, { passive: true });
    return () => scroller.removeEventListener('scroll', on);
  }, []);
  const current = (name: Route['name']) => (route.name === name ? 'page' : undefined);
  return (
    <header ref={ref} className={`site-nav${scrolled ? ' scrolled' : ''}`}>
      <AppLink to="/" aria-label="SpatialSense home">
        <Logo />
      </AppLink>
      <nav className="center" aria-label="Main">
        <AppLink to="/explore" className="nav-link" aria-current={current('explore')}>
          Gallery
        </AppLink>
        <AppLink to="/blog" className="nav-link" aria-current={current('blog')}>
          Blog
        </AppLink>
        <a className="nav-link" href={spatialSenseUrl('nav')} onClick={() => track('upgrade_cta_clicked', { cta_id: 'nav_spatialsense', placement: 'nav' })}>
          For teams
        </a>
      </nav>
      <div className="right">
        <button className="b light sm" onClick={onOpenFile} data-testid="nav-open">
          Open your file
        </button>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-wrap row">
        <Logo height={16} />
        <span>Local files are rendered in your browser and never uploaded.</span>
        <nav aria-label="Footer">
          <AppLink to="/explore">Gallery</AppLink>
          <AppLink to="/blog">Blog</AppLink>
          <AppLink to="/credits">Model credits</AppLink>
          <AppLink to="/get-a-walkthrough">Get a walkthrough</AppLink>
          <a href={spatialSenseUrl('footer')}>SpatialSense</a>
        </nav>
      </div>
    </footer>
  );
}

/** Fade sections in once as they enter the viewport. */
export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) return void el.classList.add('in');
    const io = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))), {
      rootMargin: '0px 0px -8% 0px',
      threshold: 0.04,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${className}`}>
      {children}
    </div>
  );
}
