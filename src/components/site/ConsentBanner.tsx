import { useEffect, useState } from 'react';

import { type Consent, getConsent, onConsentChange, setConsent } from '../../growth/analytics';

/**
 * Small, non-blocking consent card. Until a choice is made, analytics are anonymous and
 * cookieless; "Accept" turns on cookies and session replay.
 */
export function ConsentBanner() {
  const [consent, setState] = useState<Consent>(getConsent);
  useEffect(() => onConsentChange(setState), []);
  if (consent !== 'pending') return null;
  return (
    <div className="consent glass" role="region" aria-label="Cookie consent" data-testid="consent">
      <p>
        We use cookies and session recordings to understand how the viewer is used and make it better. Your IFC models are never recorded or uploaded.
      </p>
      <div className="row">
        <button className="b primary sm" onClick={() => setConsent(true)}>
          Accept
        </button>
        <button className="b ghost sm" onClick={() => setConsent(false)}>
          Decline
        </button>
      </div>
    </div>
  );
}
