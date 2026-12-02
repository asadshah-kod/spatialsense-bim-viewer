import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../platform', () => ({ saveBlob: (_b: Blob, name: string) => name }));
vi.mock('./events', () => ({ track: vi.fn() }));

import { brandMarkOn, exportCapture, setBrandMarkOn } from '../components/viewer/GrowthPanels';
import type { BimViewerEngine } from '../engine/fragments/BimViewerEngine';
import { track } from './events';

const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

function fakeEngine() {
  const ctx = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn() } as Record<string, unknown>;
  const frame = { width: 1440, height: 900, getContext: () => ctx, toBlob: (cb: (b: Blob) => void) => cb(new Blob(['x'])) };
  return { engine: { captureFrame: () => frame } as unknown as BimViewerEngine, ctx };
}

describe('SpatialSense mark switch', () => {
  beforeEach(() => store.clear());

  it('is on by default and remembers off for the session', () => {
    expect(brandMarkOn()).toBe(true);
    setBrandMarkOn(false);
    expect(brandMarkOn()).toBe(false);
    setBrandMarkOn(true);
    expect(brandMarkOn()).toBe(true);
  });

  it('marks the export when on and leaves it clean when off; the name keeps -spatialsense', async () => {
    const on = fakeEngine();
    expect(await exportCapture(on.engine, 'house.ifc', true)).toBe('house-spatialsense.png');
    expect(on.ctx.fillText).toHaveBeenCalledOnce();
    expect(track).toHaveBeenLastCalledWith('capture_exported', { branded: true });

    const off = fakeEngine();
    expect(await exportCapture(off.engine, 'house.ifc', false)).toBe('house-spatialsense.png');
    expect(off.ctx.fillText).not.toHaveBeenCalled();
    expect(track).toHaveBeenLastCalledWith('capture_exported', { branded: false });
  });
});
