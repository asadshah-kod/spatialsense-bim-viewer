import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { HERO_SAMPLE_ID, SAMPLES, type Sample, visibleSamples } from '../../content/samples';
import { track } from '../../growth/events';
import { spatialSenseUrl } from '../../growth/links';
import { navigate, navigateWithTransition } from '../../router';
import { Icon, type IconName } from '../common/Icon';
import { CompareSlider } from './CompareSlider';
import { Gallery } from './Gallery';
import { HeroScene, offsetWithin } from './HeroScene';
import { AppLink, Reveal, SiteFooter } from './SiteChrome';

const PRO: { icon: IconName; title: string; body: string }[] = [
  { icon: 'share', title: 'Share with anyone', body: 'Send a link clients open on any device. No app, no account on their side.' },
  { icon: 'compare', title: 'Compare over time', body: 'Line up captures from different visits and see exactly what changed.' },
  { icon: 'building', title: 'Overlay BIM and CAD', body: 'Check what was built against what was designed, in one view.' },
  { icon: 'ruler', title: 'Measure and track progress', body: 'Measure on the capture and keep the whole team on one record.' },
];

function SceneLink({ sample, children }: { sample: Sample; children: React.ReactNode }) {
  return (
    <a
      className="b light"
      href={`/explore/${sample.id}`}
      onClick={(e) => {
        e.preventDefault();
        track('showcase_model_opened', { sample_id: sample.id, category: sample.categories[0], placement: 'story' });
        navigateWithTransition(`/explore/${sample.id}`, (e.currentTarget.closest('.story') as HTMLElement | null)?.querySelector('img'));
      }}
    >
      {children}
    </a>
  );
}

export function Home({ onOpenFile }: { onOpenFile: () => void }) {
  const samples = visibleSamples();
  const hero = samples.find((s) => s.id === HERO_SAMPLE_ID) ?? samples[0]!;
  const story = samples.find((s) => s.id === 'water-lily') ?? samples[1] ?? hero;
  const construction = SAMPLES.find((s) => s.id === 'construction-site');
  const [live, setLive] = useState(false);
  const [liveEnabled, setLiveEnabled] = useState(true);
  const heroRef = useRef<HTMLElement>(null);
  // Intro: the headline waits in the centre, then glides up into place as the 3D arrives.
  // Capped so nobody waits on a slow network; skipped for reduced motion and poster-only mode.
  const [settled, setSettled] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [introY, setIntroY] = useState(0);
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const top = hero?.querySelector<HTMLElement>('.hero3-top');
    const h1 = hero?.querySelector<HTMLElement>('h1');
    const sub = hero?.querySelector<HTMLElement>('.hero3-sub');
    if (!hero || !top || !h1 || !sub) return;
    const from = offsetWithin(h1, hero);
    const to = offsetWithin(sub, hero) + sub.offsetHeight;
    setIntroY(Math.max(0, hero.offsetHeight / 2 - (from + to) / 2));
  }, []);
  useEffect(() => {
    if (settled) return;
    if (!liveEnabled) return setSettled(true);
    if (live) {
      const id = window.setTimeout(() => setSettled(true), 120);
      return () => window.clearTimeout(id);
    }
    const cap = window.setTimeout(() => setSettled(true), 6000);
    return () => window.clearTimeout(cap);
  }, [live, liveEnabled, settled]);

  useEffect(() => {
    const ref = document.referrer && !document.referrer.startsWith(location.origin) ? 'referral' : 'direct';
    const utm = new URLSearchParams(location.search).get('utm_medium');
    track('landing_page_viewed', { page: 'home', entry: utm ? `utm_${utm}`.slice(0, 40) : ref });
  }, []);

  return (
    <>
      <section ref={heroRef} className={`hero3${settled ? ' settled' : ' intro'}`} style={{ '--intro-y': `${introY}px` } as React.CSSProperties} aria-labelledby="hero-title">
        <HeroScene sample={hero} onLive={setLive} onModeKnown={setLiveEnabled} />
        <div className="hero3-top">
          <p className="hero3-kicker">Gaussian Splat viewer</p>
          <h1 id="hero-title">Explore the world in 3D.</h1>
          <p className="hero3-sub">Open any Gaussian Splat in your browser. Nothing to install, and your files never leave your device.</p>
          <div className="hero3-wait" aria-hidden>
            <span />
          </div>
        </div>
        <div className="hero3-bottom">
          <div className="hero3-ctas">
            <button className="b primary lg" onClick={onOpenFile} data-testid="hero-open">
              Open your file
            </button>
            <button className="b ghost lg" onClick={() => navigate('/explore')} data-testid="hero-explore">
              Explore the gallery
            </button>
          </div>
        </div>
        <div className={`hero3-hint${live ? ' live' : ''}`} aria-live="polite">
          <span className="dot" />
          {liveEnabled ? (live ? 'Live 3D · drag to turn it' : 'Loading the 3D scene…') : 'Tap Explore the gallery to view in 3D'}
        </div>
        <div className="hero3-caption">
          <b>{hero.title}</b>
          {hero.credit.author} · <a href={hero.credit.licenseUrl ?? hero.credit.sourceUrl} target="_blank" rel="noopener noreferrer">{hero.credit.license}</a>
        </div>
      </section>

      <div className="site-wrap">
        <section className="sx" aria-labelledby="collection-title">
          <Reveal>
            <div className="sx-head">
              <div>
                <p className="kicker">The collection</p>
                <h2 id="collection-title">Places and things, captured in light.</h2>
              </div>
              <AppLink to="/explore" className="b ghost">
                View all {samples.length} scenes <Icon name="arrowRight" />
              </AppLink>
            </div>
            {/* lead with a different scene than the hero: no repetition right after it */}
            <Gallery samples={[...samples.filter((s) => s.id !== hero.id), hero]} placement="home" limit={10} />
          </Reveal>
        </section>

        <Reveal className="story">
          <img src={story.poster} alt={`${story.title}, rendered as a Gaussian Splat`} loading="lazy" />
          <div className="inner">
            <p className="kicker">What is a Gaussian Splat?</p>
            <h2>Not a model. A moment, captured.</h2>
            <p>
              A splat is millions of soft points of colour reconstructed from ordinary photos or video. Light, texture and reflections come along with it, so you can walk around a real scene as it was.
            </p>
            <SceneLink sample={story}>
              Explore the {story.title.toLowerCase()} <Icon name="arrowRight" />
            </SceneLink>
          </div>
          <span className="credit">
            {story.title} · {story.credit.author} · {story.credit.license}
          </span>
        </Reveal>

        <Reveal className="facts3">
          <div>
            <h3>Opens in your browser</h3>
            <p>.rad, .splat, .ply, .spz, .ksplat and .sog. Drop a file anywhere on this page.</p>
          </div>
          <div>
            <h3>Stays on your device</h3>
            <p>Local files are decoded and rendered right here. Nothing is uploaded.</p>
          </div>
          <div>
            <h3>Handles big captures</h3>
            <p>Large scenes stream in coarse-first and refine as you look around.</p>
          </div>
        </Reveal>

        <section className="pro" aria-labelledby="pro-title">
          <Reveal>
            <p className="kicker">SpatialSense for teams</p>
            <h2 id="pro-title">Made for professionals, too.</h2>
            <p className="lede">The same captures, put to work. SpatialSense turns reality capture into a shared record for construction and property teams.</p>
            <ul className="pro-list">
              {PRO.map((p) => (
                <li key={p.title}>
                  <Icon name={p.icon} />
                  <div>
                    <b>{p.title}</b>
                    <span>{p.body}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="row" style={{ marginTop: 28 }}>
              <a className="b light" href={spatialSenseUrl('workflow')} onClick={() => track('upgrade_cta_clicked', { cta_id: 'discover_spatialsense', placement: 'workflow' })}>
                Discover SpatialSense
              </a>
              <AppLink to="/get-a-walkthrough" className="b quiet">
                Get a walkthrough <Icon name="arrowRight" />
              </AppLink>
            </div>
          </Reveal>
          {construction && (
            <Reveal>
              <CompareSlider
                left="/posters/construction-site-preview.jpg"
                right="/posters/construction-site-full.jpg"
                leftLabel="First 12 MB"
                leftNote="375K splats"
                rightLabel="Full scene"
                rightNote="6.96M splats · 223 MB"
                alt="Construction site"
              />
              <p className="fineprint" style={{ color: 'var(--fg-3)', fontSize: 13, marginTop: 14 }}>
                A 223 MB drone capture of a construction site, shown from its first 12 MB, then in full. Same viewpoint, real renders.{' '}
                <AppLink to="/explore/construction-site">Open it in 3D</AppLink>
              </p>
            </Reveal>
          )}
        </section>
      </div>
      <SiteFooter />
    </>
  );
}
