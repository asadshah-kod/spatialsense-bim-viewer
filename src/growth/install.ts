import { useSyncExternalStore } from 'react';

import { track } from './events';

/**
 * Installable app. No custom install popup: the browser keeps its own install option, and the
 * "…" menu gets an "Install app" item only where the browser offers `beforeinstallprompt`
 * (Chrome/Edge on Android and desktop). iOS has no such event: the Controls card explains
 * Add to Home Screen instead.
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function initInstall(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    // keeps Chrome's mini-infobar from popping up on its own; the address-bar install stays
    e.preventDefault();
    deferred = e as InstallEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
    track('app_installed');
  });
  // the app shell only (see public/sw.js); local files are never fetched, so never cached
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
  }
}

/** The "Install app" action, or null where the browser doesn't offer one. */
export function useInstall(): (() => void) | null {
  const available = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => deferred != null,
    () => false,
  );
  if (!available) return null;
  return () => {
    const e = deferred;
    deferred = null;
    emit();
    void e?.prompt();
  };
}
