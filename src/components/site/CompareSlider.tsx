import { useState } from 'react';

/** Before/after slider over two real renders of the same camera pose. */
export function CompareSlider({
  left,
  right,
  leftLabel,
  rightLabel,
  leftNote,
  rightNote,
  alt,
}: {
  left: string;
  right: string;
  leftLabel: string;
  rightLabel: string;
  leftNote?: string;
  rightNote?: string;
  alt: string;
}) {
  const [split, setSplit] = useState(50);
  return (
    <div className="compare" style={{ ['--split' as string]: `${split}%` }}>
      <img src={left} alt={`${alt}: ${leftLabel}`} loading="lazy" />
      <img className="top" src={right} alt={`${alt}: ${rightLabel}`} loading="lazy" />
      <div className="handle" aria-hidden />
      <span className="label l">
        {leftLabel}
        {leftNote && <small>{leftNote}</small>}
      </span>
      <span className="label r">
        {rightLabel}
        {rightNote && <small>{rightNote}</small>}
      </span>
      <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label={`Compare ${leftLabel} and ${rightLabel}`} />
    </div>
  );
}
