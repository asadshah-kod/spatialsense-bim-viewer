/**
 * Growth funnel events. Names align with the existing SpatialSense free viewer
 * (unified-viewer) where the meaning is the same, so both feed one PostHog funnel:
 *   sample_opened → showcase_model_opened, file_selected → file_load_started,
 *   file_first_rendered → file_loaded, spatial_sense_cta_clicked → upgrade_cta_clicked.
 *
 * Privacy: properties are built only from the allow-listed, bucketed values below. File
 * names, paths, URLs of local files, emails and free text are never accepted.
 */
export type GrowthEvent =
  | 'landing_page_viewed'
  | 'sample_gallery_viewed'
  | 'showcase_model_opened'
  | 'file_load_started'
  | 'file_loaded'
  | 'file_load_failed'
  | 'scene_health_report_viewed'
  | 'upgrade_cta_clicked'
  | 'demo_requested'
  | 'lead_submitted'
  | 'capture_exported';

type Primitive = string | number | boolean | null;
export type EventProps = Record<string, Primitive>;

const ALLOWED_KEYS = new Set([
  'page', 'entry', 'category_filter', 'sample_id', 'category', 'format', 'size_bucket', 'splat_bucket',
  'source', 'first_light_ms', 'lod_mode', 'gpu_tier', 'reason_code', 'recommendations', 'cta_id',
  'placement', 'offer_id', 'role', 'capture_type', 'watermark', 'quality',
]);

const FILE_EXT = /\.(rad|radc|splat|ply|spz|ksplat|sog|las|laz|e57|pcd|ifc|glb|gltf|obj|zip|json|png|jpe?g|webp)$/i;

export function sizeBucket(bytes: number | null | undefined): string {
  if (bytes == null) return 'unknown';
  const mb = bytes / 1048576;
  return mb < 10 ? '<10MB' : mb < 100 ? '<100MB' : mb < 1024 ? '<1GB' : '>=1GB';
}

export function splatBucket(n: number | null | undefined): string {
  if (n == null) return 'unknown';
  return n < 500_000 ? '<0.5M' : n < 2e6 ? '<2M' : n < 10e6 ? '<10M' : '>=10M';
}

/** Drop anything not allow-listed, and any string that looks like a path, URL, file name or email. */
export function sanitize(props: Record<string, unknown> = {}): EventProps {
  const out: EventProps = {};
  for (const [k, v] of Object.entries(props)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    if (typeof v === 'string') {
      if (/[/\\@]/.test(v) || FILE_EXT.test(v) || v.length > 64) continue;
      out[k] = v;
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[k] = v;
    }
  }
  return out;
}

export interface CapturedEvent {
  event: GrowthEvent;
  props: EventProps;
  t: number;
}

type Sink = (e: CapturedEvent) => void;
let sink: Sink | null = null;
const buffer: CapturedEvent[] = [];

/**
 * Connect a real analytics sink (e.g. consent-gated PostHog). Until one is set, events are
 * kept in memory only (window.__growthEvents in dev, for tests) and never leave the browser.
 */
export function setAnalyticsSink(next: Sink | null): void {
  sink = next;
}

export function track(event: GrowthEvent, props?: Record<string, unknown>): void {
  const e: CapturedEvent = { event, props: sanitize(props), t: Date.now() };
  buffer.push(e);
  if (buffer.length > 200) buffer.shift();
  if (typeof window !== 'undefined') (window as unknown as { __growthEvents?: CapturedEvent[] }).__growthEvents = buffer;
  sink?.(e);
}

export function capturedEvents(): readonly CapturedEvent[] {
  return buffer;
}
