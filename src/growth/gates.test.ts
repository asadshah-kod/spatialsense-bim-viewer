import { describe, expect, it } from 'vitest';

import { PRO_TOOLS } from '../components/viewer/GrowthPanels';
import { SPATIALSENSE_FREE_TRIAL, spatialSenseUrl } from './links';

describe('locked IFC tools (the unified viewer allows only distance measurement for IFC)', () => {
  it('lists exactly the tools the brief locks, once each', () => {
    expect(PRO_TOOLS.map((t) => t.title)).toEqual([
      'Model tree (Explorer)',
      '2D / 3D',
      'Perspective / Ortho',
      'First-person',
      'IFC Spaces',
      'Hide objects',
      'Select objects',
      'Marquee select',
      'Angle measurement',
      'Section / Slice',
    ]);
    expect(new Set(PRO_TOOLS.map((t) => t.id)).size).toBe(PRO_TOOLS.length);
  });

  it('gives each gate one short line that says it is in SpatialSense', () => {
    for (const t of PRO_TOOLS) {
      expect(t.body).toMatch(/in SpatialSense\.$/);
      expect(t.body.length).toBeLessThan(80);
      expect(t.label.length).toBeLessThanOrEqual(14); // fits the two-column menu
    }
  });

  it('routes every gate CTA to the UTM-tagged free trial with the tool named', () => {
    for (const t of PRO_TOOLS) {
      const url = new URL(spatialSenseUrl('pro_tool', SPATIALSENSE_FREE_TRIAL, { tool: t.id }));
      expect(url.origin + url.pathname).toBe('https://www.spatialsense.app/free-trial');
      expect(url.searchParams.get('utm_source')).toBe('bim_viewer');
      expect(url.searchParams.get('utm_medium')).toBe('pro_tool');
      expect(url.searchParams.get('tool')).toBe(t.id);
    }
  });
});
