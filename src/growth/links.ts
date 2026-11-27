/**
 * Outbound links to SpatialSense, UTM-tagged per placement so the existing funnel can
 * attribute conversions (matches unified-viewer's utm_source=lite_viewer convention, with a
 * distinct source for this app).
 */
export const SPATIALSENSE_SITE = 'https://www.spatialsense.app/';
export const SPATIALSENSE_FREE_TRIAL = 'https://www.spatialsense.app/free-trial';

export type CtaPlacement = 'nav' | 'hero' | 'workflow' | 'health_report' | 'sample_prompt' | 'pro_tool' | 'lead_form' | 'footer' | 'export' | 'blog';

export function spatialSenseUrl(placement: CtaPlacement, base = SPATIALSENSE_SITE, extra: Record<string, string> = {}): string {
  const url = new URL(base);
  url.searchParams.set('utm_source', 'bim_viewer');
  url.searchParams.set('utm_medium', placement);
  url.searchParams.set('utm_campaign', 'free_viewer');
  for (const [k, v] of Object.entries(extra)) if (v) url.searchParams.set(k, v);
  return url.toString();
}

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
