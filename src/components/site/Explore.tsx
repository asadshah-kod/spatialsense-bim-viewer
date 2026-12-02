import { useEffect } from 'react';

import { CATEGORY_LABEL, internalSamplesEnabled, SAMPLES, visibleSamples } from '../../content/samples';
import { formatBytes, formatCount } from '../../engine/loaders/formats';
import { track } from '../../growth/events';
import { emailLinkHref } from '../../growth/links';
import type { LibraryEntry } from '../../hooks/useSceneLibrary';
import type { SceneSource } from '../../types/scene';
import { Gallery } from './Gallery';
import { LeadForm } from './LeadForm';
import { AppLink, Reveal, SiteFooter } from './SiteChrome';

export function Explore({ library, onOpenLocal, onOpenFile }: { library: LibraryEntry[]; onOpenLocal: (src: SceneSource) => void; onOpenFile: () => void }) {
  const samples = visibleSamples();
  const internal = internalSamplesEnabled();
  const localEntries = library.filter((e) => e.source.kind === 'file');

  useEffect(() => track('sample_gallery_viewed', { category_filter: 'all' }), []);

  return (
    <>
      <div className="site-wrap">
        <header className="explore-head">
          <p className="kicker">Gallery</p>
          <h1>Explore in 3D.</h1>
          <p>
            {samples.length} IFC models, from buildings to bridges, roads and rail. Each one opens live in 3D. Or{' '}
            <a
              href="#open"
              style={{ color: 'var(--fg)' }}
              onClick={(e) => {
                e.preventDefault();
                onOpenFile();
              }}
            >
              open your own file
            </a>
            .
          </p>
        </header>
        {internal && (
          <div className="internal-banner" role="note">
            Internal mode: also showing public models with no stated licence. Don't use them in marketing.
          </div>
        )}
        <Gallery samples={samples} placement="gallery" onFilter={(c) => track('sample_gallery_viewed', { category_filter: c })} />
        <p className="mosaic-foot">
          <span>Models are shown under their authors' licences.</span>
          <span style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <a href={emailLinkHref(location.href)} onClick={() => track('upgrade_cta_clicked', { cta_id: 'email_link', placement: 'gallery' })} data-testid="gallery-email-link">
              Email me this link
            </a>
            <AppLink to="/credits">Model credits and licences</AppLink>
          </span>
        </p>

        {localEntries.length > 0 && (
          <section className="sx" aria-labelledby="session-title">
            <p className="kicker">This session</p>
            <h2 id="session-title" style={{ fontSize: 32 }}>
              Your files
            </h2>
            <div className="mosaic" style={{ marginTop: 24 }}>
              {localEntries.map((e) => (
                <button key={e.key} className="art" style={{ border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit' }} onClick={() => onOpenLocal(e.source)}>
                  {e.thumbnail ? <img src={e.thumbnail} alt="" /> : null}
                  <span className="cap">
                    <span className="t">
                      <span className="cat-label">Local file</span>
                      <h3>{e.name}</h3>
                      <span className="meta">{formatBytes(e.sizeBytes)} · stays on your device</span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      <SiteFooter />
    </>
  );
}

export function Walkthrough() {
  useEffect(() => track('landing_page_viewed', { page: 'walkthrough' }), []);
  return (
    <>
      <div className="site-wrap">
        <Reveal>
          <LeadForm />
        </Reveal>
      </div>
      <SiteFooter />
    </>
  );
}

/** Attribution for every model shown (CC BY requires credit; we credit everything). */
export function Credits() {
  useEffect(() => track('landing_page_viewed', { page: 'credits' }), []);
  const rows = SAMPLES.filter((s) => s.tier !== 'internal' || internalSamplesEnabled());
  return (
    <>
      <div className="site-wrap">
        <header className="explore-head">
          <p className="kicker">Credits</p>
          <h1>Model credits.</h1>
          <p>Every gallery model is shown under its author's licence. For fast loading, each is converted from its original IFC to That Open Fragments; the original files are linked below, unchanged. Thank you to the people who created and shared them.</p>
        </header>
        <div style={{ overflowX: 'auto' }}>
          <table className="credits">
            <thead>
              <tr>
                <th>Model</th>
                <th>Author</th>
                <th>Licence</th>
                <th>Source</th>
                <th>Schema · elements</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <AppLink to={`/explore/${s.id}`}>{s.title}</AppLink>
                    <div className="tier">{s.categories.map((c) => CATEGORY_LABEL[c]).join(' · ')}</div>
                  </td>
                  <td>{s.credit.authorUrl ? <a href={s.credit.authorUrl} target="_blank" rel="noopener noreferrer">{s.credit.author}</a> : s.credit.author}</td>
                  <td>{s.credit.licenseUrl ? <a href={s.credit.licenseUrl} target="_blank" rel="noopener noreferrer">{s.credit.license}</a> : s.credit.license}</td>
                  <td>
                    <a href={s.credit.sourceUrl} target="_blank" rel="noopener noreferrer">
                      {new URL(s.credit.sourceUrl).hostname.replace(/^www\./, '')}
                    </a>
                    <div className="tier">
                      <a href={s.originalUrl}>Original IFC</a> · {formatBytes(s.sizeBytes)}
                    </div>
                    <div className="tier">{s.tier === 'A' ? 'Attribution verified at source' : s.tier === 'B' ? 'Licence as declared by the uploader' : 'Internal only · no licence stated'}</div>
                  </td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {s.schema} · {formatCount(s.elementCount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mosaic-foot">
          <span>Created something you'd like featured, or need a credit corrected?</span>
          <a href="https://kodifly.com" target="_blank" rel="noopener noreferrer">Contact Kodifly</a>
        </p>
      </div>
      <SiteFooter />
    </>
  );
}
