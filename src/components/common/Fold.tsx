import type { ReactNode } from 'react';

/** Native disclosure that starts folded: "Show details", "Show all", "Advanced". */
export function Fold({ label, openLabel = label, className = '', children }: { label: string; openLabel?: string; className?: string; children: ReactNode }) {
  return (
    <details className={`fold ${className}`}>
      <summary>
        <span className="when-closed">{label}</span>
        <span className="when-open">{openLabel}</span>
      </summary>
      {children}
    </details>
  );
}
