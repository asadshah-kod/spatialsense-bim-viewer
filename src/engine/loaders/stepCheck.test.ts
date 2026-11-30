import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { stepStructureProblem } from './stepCheck';

const box = readFileSync(new URL('../../../scripts/fixtures/box-10x6m.ifc', import.meta.url), 'latin1');
const damaged = readFileSync(new URL('../../../scripts/fixtures/damaged-truncated.ifc', import.meta.url), 'latin1');
const check = (s: string) => stepStructureProblem(new TextEncoder().encode(s));

describe('STEP structure check', () => {
  it('passes complete files', () => {
    expect(check(box)).toBeNull();
    // strings holding quotes, semicolons and comment markers; comments holding quotes
    expect(check(`ISO-10303-21;\nDATA;\n#1=IFCLABEL('it''s; /* not a comment');\n/* it's a comment; */\nENDSEC;\nEND-ISO-10303-21;\n`)).toBeNull();
  });

  it('ignores anything after the end marker', () => {
    expect(check(`${box}\0\0\0 trailing signature 'unclosed`)).toBeNull();
  });

  it('leaves a file cut at a line boundary to the converter, which reads it', () => {
    const lines = box.split('\n');
    expect(check(lines.slice(0, 40).join('\n'))).toBeNull();
  });

  it('catches a body that ends mid-entity (the QA fixture)', () => {
    expect(check(damaged)).toBe('truncated');
    expect(check(box.slice(0, 3000))).toBe('truncated');
  });

  it('catches a string or comment that never closes', () => {
    const lines = box.split('\n');
    lines[40] = "#40=IFCCARTESIANPOINT(('unterminated,0.));";
    expect(check(lines.join('\n'))).toBe('unterminated-string');
    expect(check(`${box.slice(0, 200)}\n/* note`)).toBe('unterminated-comment');
  });
});
