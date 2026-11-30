import { useCallback, useState } from 'react';

import { formatForName } from '../engine/loaders/formats';
import { sourceName, sourceSize } from '../engine/loaders/sceneSource';
import type { FormatId, SceneSource } from '../types/scene';

export interface LibraryEntry {
  key: string;
  name: string;
  sizeBytes: number | null;
  format: FormatId | null;
  source: SceneSource;
  thumbnail: string | null;
  openedAt: number;
  elementCount: number | null;
}

const MAX_ENTRIES = 12;

export function keyFor(src: SceneSource): string {
  return src.kind === 'file' ? `file:${src.file.name}:${src.file.size}:${src.file.lastModified}` : `url:${src.url}`;
}

/**
 * The library after a load settles. Only scenes that reached the screen are listed: a file
 * that failed is dropped (also when an earlier open of it had worked). A cancelled load never
 * settles, so it never adds an entry.
 */
export function afterLoad(prev: LibraryEntry[], src: SceneSource, outcome: 'ready' | 'error', now: number, elementCount: number | null = null): LibraryEntry[] {
  const key = keyFor(src);
  if (outcome === 'error') return prev.some((e) => e.key === key) ? prev.filter((e) => e.key !== key) : prev;
  const existing = prev.find((e) => e.key === key);
  let format: FormatId | null = null;
  try {
    format = formatForName(sourceName(src)).id;
  } catch {
    format = null;
  }
  const entry: LibraryEntry = existing
    ? { ...existing, openedAt: now, elementCount: elementCount ?? existing.elementCount }
    : { key, name: sourceName(src), sizeBytes: sourceSize(src), format, source: src, thumbnail: null, openedAt: now, elementCount };
  return [entry, ...prev.filter((e) => e.key !== key)].slice(0, MAX_ENTRIES);
}

/**
 * Session-only library of opened scenes. Keeps the File objects in memory so a scene can be
 * reopened without picking it again; nothing is persisted or uploaded.
 */
export function useSceneLibrary() {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);

  const settle = useCallback((src: SceneSource, outcome: 'ready' | 'error', elementCount: number | null = null) => {
    setEntries((prev) => afterLoad(prev, src, outcome, Date.now(), elementCount));
  }, []);

  const update = useCallback((key: string, patch: Partial<Pick<LibraryEntry, 'thumbnail' | 'elementCount'>>) => {
    setEntries((prev) => {
      const target = prev.find((e) => e.key === key);
      if (!target) return prev;
      const changed = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => target[k] !== patch[k]);
      // returning the same array keeps React from re-rendering (and from update loops)
      return changed ? prev.map((e) => (e.key === key ? { ...e, ...patch } : e)) : prev;
    });
  }, []);

  const forget = useCallback((key: string) => setEntries((prev) => prev.filter((e) => e.key !== key)), []);

  return { entries, settle, update, forget, keyFor };
}
