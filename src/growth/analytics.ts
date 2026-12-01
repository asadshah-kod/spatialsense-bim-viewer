import posthog from 'posthog-js';

import { setAnalyticsSink } from './events';

/**
 * PostHog, consent-first.
 *
 * - Before a choice, and after "Decline": cookieless mode. No cookies or storage; PostHog
 *   derives an anonymous, privacy-preserving id on its servers. No session replay.
 * - After "Accept": normal cookies on this site, plus session replay.
 *
 * Same setup as Splat Studio (splat-viewer/src/growth/analytics.ts); every event carries
 * app: 'bim_viewer'. The public token is VITE_POSTHOG_KEY (set in the environment, never in source).
 * Requires "Cookieless server hash mode" to be enabled in the project settings, otherwise
 * PostHog drops the cookieless (pre-consent) events.
 */

const KEY = import.meta.env.VITE_POSTHOG_KEY;
// Same-origin reverse proxy (vercel.json / vite.config.ts) so ad blockers don't drop the funnel.
const HOST = import.meta.env.VITE_POSTHOG_HOST ?? '/ingest';
// Dev and e2e traffic stays out of production analytics unless explicitly enabled.
const ENABLED = !!KEY && (import.meta.env.PROD || import.meta.env.VITE_POSTHOG_DEV === '1');

export type Consent = 'granted' | 'denied' | 'pending';

let started = false;
const listeners = new Set<(c: Consent) => void>();

export function initAnalytics(): void {
  if (!ENABLED || started || typeof window === 'undefined') return;
  started = true;
  posthog.init(KEY, {
    api_host: HOST,
    ui_host: 'https://us.posthog.com',
    defaults: '2026-08-30',
    capture_pageview: 'history_change',
    person_profiles: 'identified_only',
    cookieless_mode: 'on_reject',
    opt_out_capturing_by_default: true,
    cross_subdomain_cookie: true,
    disable_session_recording: true,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: '[data-ph-mask]',
      recordHeaders: false,
      recordBody: false,
      // the WebGL canvas is huge and meaningless in replay; local files must never leave the device
      captureCanvas: { recordCanvas: false },
      blockSelector: 'canvas',
    },
    loaded: (ph) => {
      ph.register({ app: 'bim_viewer' });
      if (ph.get_explicit_consent_status() === 'granted') ph.startSessionRecording();
    },
  });
  setAnalyticsSink((e) => posthog.capture(e.event, e.props));
}

export function getConsent(): Consent {
  if (!started) return 'granted'; // nothing to ask when analytics are off (dev, tests)
  return posthog.get_explicit_consent_status();
}

export function setConsent(granted: boolean): void {
  if (!started) return;
  if (granted) {
    posthog.opt_in_capturing();
    posthog.startSessionRecording();
  } else {
    posthog.opt_out_capturing();
    posthog.stopSessionRecording();
  }
  const c = getConsent();
  listeners.forEach((l) => l(c));
}

export function onConsentChange(fn: (c: Consent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
