import { describe, expect, it } from 'vitest';

import { BRAND_MARK, GATE_TRIAL_LINE, gateCta, markFontPx, markPromptSeen, PRO_TOOLS, promptSeen } from '../components/viewer/GrowthPanels';
import { sanitize } from './events';
import { emailLinkHref } from './links';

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

  it('sends every gated tool, Share included, to the 14-day free trial (same card in all six viewers)', () => {
    expect(GATE_TRIAL_LINE).toBe('Try SpatialSense free for 14 days.');
    for (const t of PRO_TOOLS) {
      const cta = gateCta(t.id);
      const url = new URL(cta.href);
      expect(cta.label).toBe('Start 14-day free trial');
      expect(url.origin + url.pathname).toBe('https://www.spatialsense.app/free-trial');
      expect(url.searchParams.get('utm_source')).toBe('bim_viewer');
      expect(url.searchParams.get('utm_medium')).toBe('pro_tool');
      expect(url.searchParams.get('tool')).toBe(t.id);
    }
  });
});

describe('prompt dismissal', () => {
  it('a prompt shown once is seen for the rest of the session', () => {
    expect(promptSeen('usecase:test')).toBe(false);
    markPromptSeen('usecase:test');
    expect(promptSeen('usecase:test')).toBe(true);
  });
});

describe('brand recall', () => {
  it('marks every saved image with the same words, about 1.4% of its height and never under 11 px', () => {
    expect(BRAND_MARK).toBe('Made with SpatialSense · spatialsense.app');
    expect(markFontPx(2160)).toBe(30);
    expect(markFontPx(900)).toBe(13);
    expect(markFontPx(400)).toBe(11);
  });

  it('"Email me this link" opens the visitor\'s own mail app with the UTM-tagged page address', () => {
    const href = emailLinkHref('https://bim.example/explore/basic-house?variant=a#x');
    expect(href.startsWith('mailto:?subject=')).toBe(true);
    const q = new URLSearchParams(href.slice('mailto:?'.length));
    expect(q.get('subject')).toBe('BIM Viewer by SpatialSense');
    const page = new URL(q.get('body')!);
    expect(page.pathname).toBe('/explore/basic-house');
    expect(page.hash).toBe('');
    expect(page.searchParams.get('variant')).toBe('a');
    expect(page.searchParams.get('utm_source')).toBe('bim_viewer');
    expect(page.searchParams.get('utm_medium')).toBe('email_link');
  });

  it('lets the export and prompt events carry branded and placement', () => {
    expect(sanitize({ branded: true, placement: 'export' })).toEqual({ branded: true, placement: 'export' });
  });
});
