import { useState } from 'react';

import { track } from '../../growth/events';
import { leadHandoffUrl } from '../../growth/links';

export const OFFERS = [
  { id: 'walkthrough', title: 'Get a SpatialSense walkthrough', body: 'A 30-minute tour of capture, sharing, BIM overlay and progress tracking.' },
  { id: 'process-sample', title: 'Process a sample of your project', body: 'Send a capture and see it cleaned, streamed and measurable in SpatialSense.' },
  { id: 'bim-capture', title: 'Explore BIM and site workflows', body: 'Overlay your model on a real site capture and compare built against designed.' },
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

  const check = (field: string, value: string): string => {
    if (field === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim()) ? '' : 'Enter a work email, like name@company.com.';
    if (field === 'company') return value.trim() ? '' : 'Enter your company name.';
    if (field === 'role') return value ? '' : 'Choose the role closest to yours.';
    return value ? '' : 'Choose what you capture.';
  };
  // inline, but never while typing: a field is checked when the visitor leaves it, and an error clears as soon as it is fixed
  const onBlur = (field: string) => (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.target.value) setErrors((prev) => ({ ...prev, [field]: check(field, e.target.value) }));
  };
  const onFix = (field: string, value: string) => {
    if (errors[field] && !check(field, value)) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const values: Record<string, string> = { email, company, role, capture };
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(values)) {
      const msg = check(k, v);
      if (msg) next[k] = msg;
    }
    setErrors(next);
    if (Object.keys(next).length) {
      document.getElementById(`lf-${Object.keys(next)[0]}`)?.focus();
      return;
    }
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
        <p className="note">All fields are required.</p>
        <div className="field">
          <label htmlFor="lf-email">Work email</label>
          <input id="lf-email" type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => (setEmail(e.target.value), onFix('email', e.target.value))} onBlur={onBlur('email')} aria-invalid={!!errors.email} aria-describedby={errors.email ? 'lf-email-err' : undefined} data-ph-mask />
          {errors.email && <span className="err" id="lf-email-err">{errors.email}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-company">Company</label>
          <input id="lf-company" autoComplete="organization" required value={company} onChange={(e) => (setCompany(e.target.value), onFix('company', e.target.value))} onBlur={onBlur('company')} aria-invalid={!!errors.company} aria-describedby={errors.company ? 'lf-company-err' : undefined} data-ph-mask />
          {errors.company && <span className="err" id="lf-company-err">{errors.company}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-role">Your role</label>
          <select id="lf-role" required value={role} onChange={(e) => (setRole(e.target.value), onFix('role', e.target.value))} aria-invalid={!!errors.role} aria-describedby={errors.role ? 'lf-role-err' : undefined}>
            <option value="">Choose…</option>
            {ROLES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {errors.role && <span className="err" id="lf-role-err">{errors.role}</span>}
        </div>
        <div className="field">
          <label htmlFor="lf-capture">What do you capture?</label>
          <select id="lf-capture" required value={capture} onChange={(e) => (setCapture(e.target.value), onFix('capture', e.target.value))} aria-invalid={!!errors.capture} aria-describedby={errors.capture ? 'lf-capture-err' : undefined}>
            <option value="">Choose…</option>
            {CAPTURES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {errors.capture && <span className="err" id="lf-capture-err">{errors.capture}</span>}
        </div>
        <button className="b primary lg" type="submit">
          Continue to SpatialSense
        </button>
        <p className="note">Nothing is sent from this page. You'll continue on spatialsense.app with these details filled in.</p>
      </form>
    </div>
  );
}
