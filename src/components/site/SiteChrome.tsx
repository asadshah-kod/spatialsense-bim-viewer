import { type ReactNode, useEffect, useRef, useState } from 'react';

import { track } from '../../growth/events';
import { useEscape } from '../../hooks/keys';
import { Icon } from '../common/Icon';
import { PRIVACY_POLICY, spatialSenseUrl, VIEWERS, type ViewerId } from '../../growth/links';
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

/** Transparent over the hero; a quiet frosted bar once the page scrolls. At 640 px and narrower the links move into a Menu panel. */
export function SiteNav({ onOpenFile, route }: { onOpenFile: () => void; route: Route }) {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const scroller = ref.current?.closest('.site');
    if (!scroller) return;
    const on = () => setScrolled(scroller.scrollTop > 8);
    on();
    scroller.addEventListener('scroll', on, { passive: true });
    return () => scroller.removeEventListener('scroll', on);
  }, []);
  const closeMenu = (refocus = true) => {
    setMenu(false);
    if (refocus) menuBtn.current?.focus();
  };
  useEscape(menu, closeMenu);
  useEffect(() => {
    if (!menu) return;
    panel.current?.querySelector('a')?.focus();
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeMenu(false);
    };
    const onResize = () => window.innerWidth > 640 && closeMenu(false);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', onResize);
    };
  }, [menu]);
  const current = (name: Route['name']) => (route.name === name ? 'page' : undefined);
  const links = (onPick?: () => void) => (
    <>
      <AppLink to="/explore" className="nav-link" aria-current={current('explore')} onClick={onPick}>
        Gallery
      </AppLink>
      <AppLink to="/blog" className="nav-link" aria-current={current('blog')} onClick={onPick}>
        Blog
      </AppLink>
      <a
        className="nav-link"
        href={spatialSenseUrl('nav')}
        onClick={() => {
          onPick?.();
          track('upgrade_cta_clicked', { cta_id: 'nav_spatialsense', placement: 'nav' });
        }}
      >
        For teams
      </a>
    </>
  );
  return (
    <header ref={ref} className={`site-nav${scrolled ? ' scrolled' : ''}${menu ? ' menu-open' : ''}`}>
      <AppLink to="/" aria-label="SpatialSense home">
        <Logo />
      </AppLink>
      <nav className="center" aria-label="Main">
        {links()}
      </nav>
      <div className="right">
        <button className="b ghost sm" onClick={onOpenFile} data-testid="nav-open">
          Open your file
        </button>
        <button
          ref={menuBtn}
          className="b ghost sm nav-menu-btn"
          aria-label="Menu"
          aria-expanded={menu}
          aria-controls="site-menu"
          onClick={() => (menu ? closeMenu() : setMenu(true))}
          data-testid="nav-menu"
        >
          <Icon name={menu ? 'close' : 'menu'} />
        </button>
      </div>
      {menu && (
        <nav ref={panel} id="site-menu" className="nav-panel" aria-label="Menu">
          {links(() => closeMenu(false))}
        </nav>
      )}
    </header>
  );
}

/** Same footer in every SpatialSense viewer: own links, then the row of sibling viewers. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-wrap row">
        <Logo height={16} />
        <span>Your files open in your browser and are never uploaded.</span>
        <nav aria-label="Footer">
          <AppLink to="/explore">Gallery</AppLink>
          <AppLink to="/blog">Blog</AppLink>
          <AppLink to="/credits">Credits</AppLink>
          <AppLink to="/get-a-walkthrough">Get a walkthrough</AppLink>
          <a href={spatialSenseUrl('footer')} onClick={() => track('upgrade_cta_clicked', { cta_id: 'footer_spatialsense', placement: 'footer' })}>
            SpatialSense for teams
          </a>
          <a href={PRIVACY_POLICY}>Privacy</a>
        </nav>
      </div>
      <ViewerLinks current="bim" />
    </footer>
  );
}

export function ViewerLinks({ current }: { current: ViewerId }) {
  return (
    <div className="site-wrap row viewers">
      <span>Free viewers</span>
      <nav aria-label="Free viewers">
        {VIEWERS.filter((v) => v.url).map((v) => (
          <a key={v.id} href={v.url!} aria-current={v.id === current ? 'page' : undefined}>
            {v.label}
          </a>
        ))}
      </nav>
    </div>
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
