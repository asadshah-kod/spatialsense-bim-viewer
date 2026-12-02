/**
 * What differs between Windows, Linux, macOS, Android and iOS/iPadOS browsers, in one place.
 * Same helper names in every SpatialSense viewer.
 */

const nav = (): Navigator | null => (typeof navigator === 'undefined' ? null : navigator);

/** iPhone, iPod or iPad (iPadOS reports itself as a Mac with touch). */
export function isIOS(): boolean {
  const n = nav();
  return !!n && (/iPad|iPhone|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1));
}

/** Apple keyboards say ⌘ where others say Ctrl. */
export function isApple(): boolean {
  const n = nav();
  return !!n && (isIOS() || /Mac/.test(n.platform || n.userAgent));
}

/** The modifier label for shortcuts: ⌘ on Apple devices, Ctrl elsewhere (both keys work). */
export const modKey = (): string => (isApple() ? '⌘' : 'Ctrl');

/**
 * The file input's `accept` for this device. iOS greys out files whose extension it does not
 * know (.ifc) when `accept` lists one, so iPhone and iPad get no filter and the chosen file is
 * checked by name and content afterwards.
 */
export function pickerAccept(accept: string): string | undefined {
  return isIOS() ? undefined : accept;
}

/** A phone or tablet, where memory is much tighter than on a desktop. */
export function isMobileDevice(): boolean {
  const n = nav();
  return !!n && (isIOS() || /Android|Mobi/i.test(n.userAgent));
}

// ─── full screen: iPhone Safari has none for elements ───

type WebkitDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => void };

export function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as WebkitDoc;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

export function fullscreenElement(): Element | null {
  const d = document as WebkitDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

export const FULLSCREEN_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'] as const;

/** Enter or leave full screen on `el`. Never throws or leaves a rejected promise; false when it could not. */
export async function toggleFullscreen(el: HTMLElement | null): Promise<boolean> {
  if (!el || !fullscreenSupported()) return false;
  const d = document as WebkitDoc;
  const e = el as WebkitEl;
  try {
    if (fullscreenElement()) await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.());
    else await (e.requestFullscreen ? e.requestFullscreen() : e.webkitRequestFullscreen?.());
    return true;
  } catch {
    return false;
  }
}

// ─── capabilities ───

let capability: string | null | undefined;

/**
 * One plain sentence when this browser cannot run the viewer (WebGL 2, WebAssembly, module
 * workers), or null. Checked once per page.
 */
export function capabilityProblem(): string | null {
  if (capability !== undefined) return capability;
  capability = null;
  if (typeof document === 'undefined') return capability;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  if (!gl) capability = 'This browser or device has 3D graphics (WebGL 2) turned off or unavailable, so it cannot show the model. Try an up-to-date Chrome, Edge, Firefox or Safari.';
  else if (typeof WebAssembly !== 'object') capability = 'This browser cannot run WebAssembly, which the viewer needs to read IFC files. Try an up-to-date Chrome, Edge, Firefox or Safari.';
  else if (!moduleWorkers()) capability = 'This browser cannot run the background workers the viewer needs. Try an up-to-date Chrome, Edge, Firefox or Safari.';
  return capability;
}

function moduleWorkers(): boolean {
  if (typeof Worker === 'undefined') return false;
  let supported = false;
  try {
    // the browser reads `type` only if it supports module workers; the blank URL never starts one
    new Worker('data:,', { get type() { supported = true; return 'module' as const; } }).terminate();
  } catch {
    /* a throw after reading `type` still means supported */
  }
  return supported;
}

// ─── downloads ───

/**
 * Save a blob as `name`: a blob URL with `download` (desktop, Android Chrome, iOS 13+ Safari),
 * or the file opened in a new tab where `download` is not supported, to save from there.
 */
export function saveBlob(blob: Blob, name: string): string {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  if ('download' in HTMLAnchorElement.prototype) a.download = name;
  else a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // long enough for a slow phone to start the save (or the new tab to read it)
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return name;
}
