import { useState } from 'react';

import { track } from '../../growth/events';
import { leadHandoffUrl } from '../../growth/links';

export const OFFERS = [
  { id: 'walkthrough', title: 'Get a SpatialSense walkthrough', body: 'A 30-minute tour of capture, sharing, BIM overlay and progress tracking.' },
  { id: 'process-sample', title: 'Process a sample of your project', body: 'Send a capture and see it cleaned, streamed and measurable in SpatialSense.' },
  { id: 'bim-splat', title: 'Explore BIM + Gaussian Splat workflows', body: 'Overlay your model on a real site capture and compare built against designed.' },
] as const;

const ROLES = [
  ['contractor', 'General contractor / construction'],
  ['owner', 'Developer / owner'],
  ['surveyor', 'Surveyor / drone operator'],
  ['design', 'Architect / engineer'],
  ['other', 'Other'],
] as const;

const CAPTURES = [
  ['construction', 'Construction site'],
  ['building', 'Building / interior'],
  ['infrastructure', 'Infrastructure'],
  ['industrial', 'Industrial facility'],
  ['other', 'Other'],
] as const;

/**
 * Offer-led, low-friction lead capture. Nothing is stored or sent from this page: on submit
 * the visitor continues to the SpatialSense free-trial page with their answers prefilled.
 * Analytics receive only the selected role and capture type (never the email or company).
 */
export function LeadForm({ defaultOffer = 'walkthrough' }: { defaultOffer?: (typeof OFFERS)[number]['id'] }) {
  const [offer, setOffer] = useState<string>(defaultOffer);
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [capture, setCapture] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) next.email = 'Enter your work email.';
    if (!company.trim()) next.company = 'Enter your company.';
    if (!role) next.role = 'Choose your role.';
    if (!capture) next.capture = 'Choose a capture type.';
    setErrors(next);
    if (Object.keys(next).length) return;
    track('demo_requested', { offer_id: offer });
    track('lead_submitted', { role, capture_type: capture, offer_id: offer });
    window.location.assign(leadHandoffUrl({ email, company, role, captureType: capture, offer }));
  };

  return (
    <div className="lead">
      <div>
        <p className="kicker">SpatialSense for teams</p>
        <h1>See your project in SpatialSense.</h1>
        <p className="lede">Pick what you'd like to see. We'll take you to SpatialSense to finish. It takes a minute, and there's no commitment.</p>
        <div className="offers" role="radiogroup" aria-label="What would you like?">
          {OFFERS.map((o) => (
            <button key={o.id} type="button" className="offer" role="radio" aria-checked={offer === o.id} aria-pressed={offer === o.id} onClick={() => setOffer(o.id)}>
              <span className="radio" aria-hidden />
              <span>
                <b>{o.title}</b>
                <span>{o.body}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <form className="form" onSubmit={submit} noValidate data-testid="lead-form">
        <div className="field">
          <label htmlFor="lf-email">Work email</label>
          <input id="lf-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} data-ph-mask />
          {errors.email && <span className="err">{errors.email}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-company">Company</label>
          <input id="lf-company" autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} aria-invalid={!!errors.company} data-ph-mask />
          {errors.company && <span className="err">{errors.company}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-role">Your role</label>
          <select id="lf-role" value={role} onChange={(e) => setRole(e.target.value)} aria-invalid={!!errors.role}>
            <option value="">Choose…</option>
            {ROLES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {errors.role && <span className="err">{errors.role}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-capture">What do you capture?</label>
          <select id="lf-capture" value={capture} onChange={(e) => setCapture(e.target.value)} aria-invalid={!!errors.capture}>
            <option value="">Choose…</option>
            {CAPTURES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {errors.capture && <span className="err">{errors.capture}</span>}
        </div>
        <button className="b primary lg" type="submit">
          Continue to SpatialSense
        </button>
        <p className="note">Nothing is sent from this page. You'll continue on spatialsense.app with these details filled in.</p>
      </form>
    </div>
  );
}
