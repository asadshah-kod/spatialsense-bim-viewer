import { describe, expect, it } from 'vitest';

import type { SceneInfo } from '../../types/scene';
import { stagesFor, stepStatus } from './LoadingVeil';

const local = { sourceKind: 'file', prebuilt: false } as SceneInfo;
const sample = { sourceKind: 'url', prebuilt: true } as SceneInfo;

describe('loading steps', () => {
  it('names the step in progress with its number, and the percent where known', () => {
    expect(stepStatus(stagesFor(local), 'reading', 0.42)).toBe('Step 1 of 5 · Reading the file · 42%');
    expect(stepStatus(stagesFor(local), 'converting', null)).toBe('Step 2 of 5 · Converting the IFC');
    // gallery samples were converted at build time: one step fewer
    expect(stepStatus(stagesFor(sample), 'loading-fragments', null)).toBe('Step 2 of 4 · Preparing the model');
    expect(stepStatus(stagesFor(sample), 'ready', null)).toBe('');
  });
});
