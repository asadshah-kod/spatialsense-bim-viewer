import { afterEach, describe, expect, it, vi } from 'vitest';

import { isIOS, modKey, pickerAccept } from './platform';

const as = (userAgent: string, platform: string, maxTouchPoints = 0) => vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints });
afterEach(() => vi.unstubAllGlobals());

describe('platform', () => {
  it('lifts the accept filter on iPhone and iPad only', () => {
    as('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 'iPhone');
    expect(pickerAccept('.ifc')).toBeUndefined();
    as('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5); // iPadOS
    expect(isIOS()).toBe(true);
    as('Mozilla/5.0 (Linux; Android 14; Pixel 7)', 'Linux armv81', 5);
    expect(pickerAccept('.ifc')).toBe('.ifc');
  });

  it('labels shortcuts ⌘ on Apple devices and Ctrl elsewhere', () => {
    as('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel');
    expect(modKey()).toBe('⌘');
    as('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32');
    expect(modKey()).toBe('Ctrl');
  });
});
