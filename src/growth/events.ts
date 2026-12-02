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
  | 'capture_exported'
  | 'upgrade_prompt_viewed'
  | 'app_installed';

type Primitive = string | number | boolean | null;
export type EventProps = Record<string, Primitive>;

const ALLOWED_KEYS = new Set([
  'page', 'entry', 'category_filter', 'sample_id', 'category', 'format', 'size_bucket', 'element_bucket',
  'schema', 'source', 'first_light_ms', 'conversion_ms', 'gpu_tier', 'reason_code', 'recommendations', 'cta_id',
  'placement', 'offer_id', 'role', 'capture_type', 'watermark', 'branded', 'quality', 'tool', 'size_mb', 'device',
]);

const FILE_EXT = /\.(ifc|ifczip|ifcxml|frag|rvt|rfa|dwg|dxf|nwd|nwc|skp|fbx|las|laz|e57|pcd|ply|splat|spz|rad|glb|gltf|obj|zip|json|png|jpe?g|webp)$/i;

export function sizeBucket(bytes: number | null | undefined): string {
  if (bytes == null) return 'unknown';
  const mb = bytes / 1048576;
  return mb < 10 ? '<10MB' : mb < 100 ? '<100MB' : mb < 1024 ? '<1GB' : '>=1GB';
}

/** Extra props on file_load_failed when the size card shows. */
export function sizeLimitProps(bytes: number | null | undefined, mobile: boolean): EventProps {
  return { size_mb: bytes == null ? null : Math.round(bytes / 1048576), device: mobile ? 'phone' : 'desktop' };
}

/** Elements with geometry in the model. */
export function elementBucket(n: number | null | undefined): string {
  if (n == null) return 'unknown';
  return n < 1_000 ? '<1K' : n < 10_000 ? '<10K' : n < 100_000 ? '<100K' : '>=100K';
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
