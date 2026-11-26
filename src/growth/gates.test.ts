import { describe, expect, it } from 'vitest';

import { PRO_TOOLS } from '../components/viewer/GrowthPanels';
import { SPATIALSENSE_FREE_TRIAL, spatialSenseUrl } from './links';

describe('SpatialSense tool gates', () => {
  it('opens with Share exactly as the base Splat Studio has it ("scene" → "model")', () => {
    expect(PRO_TOOLS[0]).toEqual({
      id: 'share',
      icon: 'share',
      label: 'Share',
      title: 'Share this model with your team',
      body: 'In SpatialSense, send a link stakeholders can open on any device, with access control and comments.',
    });
  });

  it('then lists only tools SpatialSense\'s Fragments viewer really has, in menu order', () => {
    expect(PRO_TOOLS.map((t) => t.label)).toEqual(['Share', 'Model tree', '2D / 3D', 'Storeys', 'First person', 'Select']);
    expect(new Set(PRO_TOOLS.map((t) => t.id)).size).toBe(PRO_TOOLS.length);
    // removed because SpatialSense has no such tool: they must not come back
    const copy = JSON.stringify(PRO_TOOLS);
    for (const gone of ['Perspective', 'IFC Spaces', 'Hide objects', 'Marquee', 'Angle', 'Section']) expect(copy).not.toContain(gone);
  });

  it('gives each BIM tool one short line that says it is in SpatialSense', () => {
    for (const t of PRO_TOOLS.slice(1)) {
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
