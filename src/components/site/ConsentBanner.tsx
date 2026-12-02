import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { type Consent, getConsent, onConsentChange, setConsent } from '../../growth/analytics';
import { PRIVACY_POLICY } from '../../growth/links';

/** The visitor's cookie choice, live ('pending' while the banner is up: other prompts wait for it). */
export function useConsent(): Consent {
  const [consent, setState] = useState<Consent>(getConsent);
  useEffect(() => onConsentChange(setState), []);
  return consent;
}

/**
 * Small, non-blocking consent card (same words and behaviour as Splat Studio). Until a choice is
 * made, analytics are anonymous and cookieless; "Accept" turns on cookies and session recordings.
 * Both answers weigh the same (the page keeps its one filled button), Accept last. On phones and
 * short screens it docks to the bottom edge with one short line; the room it takes there is
 * published as `--consent-h`, so the page makes room instead of hiding under it (see site.css).
 */
export function ConsentBanner() {
  const consent = useConsent();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const measure = () => {
      // only a card docked at the bottom edge pushes the page up (in the viewer it floats above the dock)
      const r = el.getBoundingClientRect();
      root.style.setProperty('--consent-h', `${r.bottom > window.innerHeight - 2 ? Math.ceil(window.innerHeight - r.top) : 0}px`);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--consent-h');
    };
  }, [consent]);
  if (consent !== 'pending') return null;
  return (
    <div ref={ref} className="consent glass" role="region" aria-label="Cookie consent" data-testid="consent">
      <p>
        <span className="long">
          We use cookies and session recordings to improve the viewer; your 3D files are never recorded or uploaded.
        </span>
        <span className="short">We use cookies to improve the viewer.</span>{' '}
        <a href={PRIVACY_POLICY} target="_blank" rel="noopener" data-testid="consent-privacy">
          Privacy policy
        </a>
      </p>
      <div className="row">
        <button className="b ghost sm" onClick={() => setConsent(false)}>
          Decline
        </button>
        <button className="b ghost sm" onClick={() => setConsent(true)}>
          Accept
        </button>
      </div>
    </div>
  );
}
