import { useMemo, useState } from 'react';

import { CATEGORY_LABEL, populatedCategories, type Sample, type SampleCategory } from '../../content/samples';
import { prefetchFragmentsWorker } from '../../engine/fragments/warmup';
import { formatCount } from '../../engine/loaders/formats';
import { prefetchModel } from '../../engine/loaders/prefetch';
import { track } from '../../growth/events';
import { navigateWithTransition } from '../../router';
import { Icon } from '../common/Icon';

/** Pointing at, focusing or touching a scene starts its download, so the viewer has a head start. */
export function sampleIntent(sample: Sample) {
  const start = () => {
    prefetchModel(sample.source.url);
    prefetchFragmentsWorker();
  };
  return { onPointerEnter: start, onFocus: start, onTouchStart: start };
}

/** Mosaic rhythm: spans assigned by position so any set of scenes reads as an edited layout. */
const RHYTHM: Array<'feature' | 'tall' | 'standard' | 'wide'> = ['feature', 'tall', 'standard', 'standard', 'standard', 'wide', 'wide', 'tall', 'standard', 'standard', 'feature', 'standard', 'standard'];

export function ArtCard({ sample, span = 'standard', placement }: { sample: Sample; span?: string; placement: string }) {
  const to = `/explore/${sample.id}`;
  return (
    <a
      href={to}
      className={`art ${span}`}
      data-testid={`sample-card-${sample.id}`}
      aria-label={`${sample.title}. ${CATEGORY_LABEL[sample.categories[0]!]}. Explore in 3D.`}
      {...sampleIntent(sample)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        track('showcase_model_opened', { sample_id: sample.id, category: sample.categories[0], placement });
        const img = e.currentTarget.querySelector('img');
        navigateWithTransition(to, img);
      }}
    >
      <img src={sample.poster} alt="" loading={span === 'feature' ? 'eager' : 'lazy'} decoding="async" />
      <span className="badge3d">3D</span>
      {sample.tier === 'internal' && <span className="internal">Internal</span>}
      <span className="cap">
        <span className="t">
          <span className="cat-label">{CATEGORY_LABEL[sample.categories[0]!]}</span>
          <h3>{sample.title}</h3>
          <span className="meta">
            {sample.elementCount ? `${formatCount(sample.elementCount)} elements · ` : ''}
            {sample.credit.author}
          </span>
        </span>
        <span className="go" aria-hidden>
          <Icon name="arrowRight" />
        </span>
      </span>
    </a>
  );
}

export function Mosaic({ samples, placement }: { samples: Sample[]; placement: string }) {
  return (
    <div className="mosaic" data-testid="mosaic">
      {samples.map((s, i) => (
        <ArtCard key={s.id} sample={s} span={samples.length === 1 ? 'feature' : RHYTHM[i % RHYTHM.length]} placement={placement} />
      ))}
    </div>
  );
}

/** Category tabs + mosaic. Only categories that have scenes are offered. */
export function Gallery({ samples, placement, limit, onFilter }: { samples: Sample[]; placement: string; limit?: number; onFilter?: (c: SampleCategory | 'all') => void }) {
  const [cat, setCat] = useState<SampleCategory | 'all'>('all');
  const cats = useMemo(() => populatedCategories(samples), [samples]);
  const filtered = cat === 'all' ? samples : samples.filter((s) => s.categories.includes(cat));
  const shown = limit ? filtered.slice(0, limit) : filtered;
  const count = (c: SampleCategory) => samples.filter((s) => s.categories.includes(c)).length;
  return (
    <>
      <div className="cats" role="toolbar" aria-label="Filter scenes by category">
        <button className="cat" aria-pressed={cat === 'all'} onClick={() => (setCat('all'), onFilter?.('all'))}>
          All<sup>{samples.length}</sup>
        </button>
        {cats.map((c) => (
          <button key={c} className="cat" aria-pressed={cat === c} onClick={() => (setCat(c), onFilter?.(c))}>
            {CATEGORY_LABEL[c]}
            <sup>{count(c)}</sup>
          </button>
        ))}
      </div>
      {shown.length ? <Mosaic samples={shown} placement={placement} /> : <p className="empty">No scenes in this category yet.</p>}
    </>
  );
}
