import { describe, expect, it } from 'vitest';

import type { SceneSource } from '../types/scene';
import { afterLoad, keyFor } from './useSceneLibrary';

const file = (name: string): SceneSource => ({ kind: 'file', file: new File(['ISO-10303-21;'], name, { lastModified: 1 }) });

describe('session library', () => {
  it('records a file once it is on screen, with its element count', () => {
    const src = file('house.ifc');
    const lib = afterLoad([], src, 'ready', 10, 42);
    expect(lib).toHaveLength(1);
    expect(lib[0]).toMatchObject({ key: keyFor(src), name: 'house.ifc', elementCount: 42, openedAt: 10 });
  });

  it('never records a file that failed to open', () => {
    const before = afterLoad([], file('good.ifc'), 'ready', 1);
    const after = afterLoad(before, file('damaged.ifc'), 'error', 2);
    expect(after.map((e) => e.name)).toEqual(['good.ifc']);
    expect(after).toBe(before);
  });

  it('drops an entry whose file fails when opened again', () => {
    const src = file('flaky.ifc');
    const lib = afterLoad(afterLoad([], src, 'ready', 1), src, 'error', 2);
    expect(lib).toEqual([]);
  });

  it('moves a reopened scene to the front without duplicating it', () => {
    const a = file('a.ifc');
    const lib = afterLoad(afterLoad(afterLoad([], a, 'ready', 1, 5), file('b.ifc'), 'ready', 2), a, 'ready', 3);
    expect(lib.map((e) => e.name)).toEqual(['a.ifc', 'b.ifc']);
    expect(lib[0]!.elementCount).toBe(5);
  });
});
