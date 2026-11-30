/**
 * One pass over an IFC (STEP) file's bytes to catch the damage web-ifc can't recover from.
 * Given a body that ends mid-entity (a cut-off download or copy) or a string that never
 * closes, web-ifc's parser runs on for 10 s or more and then aborts. Both show up here in
 * milliseconds, so a damaged file fails before the converter starts.
 *
 * Deliberately narrow: only a body that cannot be complete is rejected. Unbalanced brackets or
 * dangling references inside otherwise complete entities are left to the converter, which
 * reads around them.
 */
export type StepProblem = 'truncated' | 'unterminated-string' | 'unterminated-comment';

const QUOTE = 0x27; // '
const SLASH = 0x2f; // /
const STAR = 0x2a; // *
const SEMI = 0x3b; // ;
const END = new TextEncoder().encode('END-ISO-10303-21');

function isBlank(b: number): boolean {
  return b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0x00;
}

function matchesAt(bytes: Uint8Array, i: number, word: Uint8Array): boolean {
  if (i + word.length > bytes.length) return false;
  for (let k = 0; k < word.length; k++) if (bytes[i + k] !== word[k]) return false;
  return true;
}

export function stepStructureProblem(bytes: Uint8Array): StepProblem | null {
  let inString = false;
  let inComment = false;
  // something other than whitespace since the last statement ended
  let pending = false;
  const n = bytes.length;
  for (let i = 0; i < n; i++) {
    const b = bytes[i]!;
    if (inComment) {
      if (b === STAR && bytes[i + 1] === SLASH) {
        inComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      // a doubled quote ('') closes and reopens, which leaves the state right
      if (b === QUOTE) inString = false;
      continue;
    }
    if (b === QUOTE) {
      inString = true;
      pending = true;
    } else if (b === SLASH && bytes[i + 1] === STAR) {
      inComment = true;
      i++;
    } else if (b === SEMI) {
      pending = false;
    } else if (!isBlank(b)) {
      // the end marker closes the file: anything after it (padding, signatures) is ignored
      if (!pending && matchesAt(bytes, i, END)) return null;
      pending = true;
    }
  }
  if (inString) return 'unterminated-string';
  if (inComment) return 'unterminated-comment';
  return pending ? 'truncated' : null;
}
