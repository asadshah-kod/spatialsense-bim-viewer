import { afterEach, describe, expect, it } from 'vitest';

import { pushEscape } from './keys';

const g = globalThis as unknown as { window?: EventTarget };

describe('Esc closes the top-most layer only', () => {
  afterEach(() => delete g.window);

  it('closes the layer opened last, then the one under it, and lets the key through when none is open', () => {
    g.window = new EventTarget();
    const closed: string[] = [];
    const esc = () => g.window!.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));

    const offPanel = pushEscape(() => closed.push('panel'));
    // a later window listener, like the measuring tool's Esc (in a browser it runs after capture anyway)
    let reachedTool = 0;
    g.window.addEventListener('keydown', () => reachedTool++);
    const offMenu = pushEscape(() => closed.push('menu'));

    esc();
    expect(closed).toEqual(['menu']);
    offMenu();
    esc();
    expect(closed).toEqual(['menu', 'panel']);
    expect(reachedTool).toBe(0);
    offPanel();
    esc();
    expect(closed).toHaveLength(2);
    expect(reachedTool).toBe(1);
  });
});
