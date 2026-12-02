/**
 * Outbound links to SpatialSense, UTM-tagged per placement so the existing funnel can
 * attribute conversions (matches unified-viewer's utm_source=lite_viewer convention, with a
 * distinct source for this app).
 */
import { track } from './events';

export const SPATIALSENSE_SITE = 'https://www.spatialsense.app/';
export const SPATIALSENSE_FREE_TRIAL = 'https://www.spatialsense.app/free-trial';
export const PRIVACY_POLICY = 'https://kodifly.com/privacypolicy';

/**
 * The six free SpatialSense viewers, cross-linked from every footer so they read as one product.
 * ponytail: copied verbatim into each viewer repo; move to a shared package once a URL changes often.
 * `url: null` = not deployed yet (hidden until it is).
 */
export const VIEWERS = [
  { id: 'splat', label: 'Gaussian Splat', url: 'https://splat.spatialsense.app/' },
  { id: 'pcd', label: 'Point Cloud', url: 'https://pcd-viewer-spatialsense.vercel.app/' },
  { id: 'e57', label: 'E57', url: null },
  { id: '360', label: '360°', url: 'https://spatialsense-360.vercel.app/' },
  { id: 'bim', label: 'BIM / IFC', url: 'https://spatialsense-bim-viewer.vercel.app/' },
  { id: 'dwg', label: 'DWG / DXF', url: 'https://dwg-converter-ruddy.vercel.app/' },
] as const;
export type ViewerId = (typeof VIEWERS)[number]['id'];

export type CtaPlacement = 'nav' | 'hero' | 'workflow' | 'health_report' | 'sample_prompt' | 'pro_tool' | 'lead_form' | 'footer' | 'export' | 'blog' | 'size_limit' | 'viewer_topbar' | 'measure' | 'email_link';

export function spatialSenseUrl(placement: CtaPlacement, base = SPATIALSENSE_SITE, extra: Record<string, string> = {}): string {
  const url = new URL(base);
  url.searchParams.set('utm_source', 'bim_viewer');
  url.searchParams.set('utm_medium', placement);
  url.searchParams.set('utm_campaign', 'free_viewer');
  for (const [k, v] of Object.entries(extra)) if (v) url.searchParams.set(k, v);
  return url.toString();
}

/**
 * "Email me this link": opens the visitor's own mail app (mailto:, nothing is sent or stored by us)
 * with this page's address, UTM-tagged. Only for pages anyone can open (samples, gallery), never local files.
 */
export function emailLinkHref(pageUrl: string): string {
  const url = new URL(pageUrl);
  url.hash = '';
  url.searchParams.set('utm_source', 'bim_viewer');
  url.searchParams.set('utm_medium', 'email_link');
  url.searchParams.set('utm_campaign', 'free_viewer');
  return `mailto:?subject=${encodeURIComponent('BIM Viewer by SpatialSense')}&body=${encodeURIComponent(url.toString())}`;
}

/** Sign-up button on the over-the-size-limit card (landing banner and viewer veil). */
export const SIZE_LIMIT_SIGNUP_URL = spatialSenseUrl('size_limit', SPATIALSENSE_FREE_TRIAL);
export const trackSizeLimitSignup = () => track('upgrade_cta_clicked', { cta_id: 'size_limit_signup', placement: 'size_limit' });

/**
 * Lead hand-off: the viewer never stores or sends leads itself. It forwards the visitor to
 * the SpatialSense free-trial page with their answers prefilled.
 */
export function leadHandoffUrl(lead: { email: string; company?: string; role?: string; captureType?: string; offer?: string }): string {
  return spatialSenseUrl('lead_form', SPATIALSENSE_FREE_TRIAL, {
    email: lead.email.trim(),
    company: (lead.company ?? '').trim(),
    role: lead.role ?? '',
    capture_type: lead.captureType ?? '',
    offer: lead.offer ?? '',
  });
}
