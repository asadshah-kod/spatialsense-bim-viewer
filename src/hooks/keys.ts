import { useEffect, useRef } from 'react';

/** Shortcuts never fire while the visitor is typing. */
export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/**
 * Esc closes the top-most open layer (menu, card, panel): the one opened last. A single capture
 * listener handles it and stops the key there, so the same press never also cancels the
 * measuring tool or the load underneath.
 */
const stack: Array<() => void> = [];

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !stack.length) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  stack[stack.length - 1]!();
}

/** Register a closable layer; returns its removal. */
export function pushEscape(close: () => void): () => void {
  if (!stack.length) window.addEventListener('keydown', onKey, true);
  stack.push(close);
  return () => {
    const i = stack.indexOf(close);
    if (i >= 0) stack.splice(i, 1);
    if (!stack.length) window.removeEventListener('keydown', onKey, true);
  };
}

/** While `open`, Esc calls `close` (unless a layer opened later is on top). */
export function useEscape(open: boolean, close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => (open ? pushEscape(() => ref.current()) : undefined), [open]);
}
