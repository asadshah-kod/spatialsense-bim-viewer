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

function keyFor(src: SceneSource): string {
  return src.kind === 'file' ? `file:${src.file.name}:${src.file.size}:${src.file.lastModified}` : `url:${src.url}`;
}

/**
 * Session-only library of opened scenes. Keeps the File objects in memory so a scene can be
 * reopened without picking it again; nothing is persisted or uploaded.
 */
export function useSceneLibrary() {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);

  const remember = useCallback((src: SceneSource): string => {
    const key = keyFor(src);
    setEntries((prev) => {
      const existing = prev.find((e) => e.key === key);
      let format: FormatId | null = null;
      try {
        format = formatForName(sourceName(src)).id;
      } catch {
        format = null;
      }
      const entry: LibraryEntry = existing
        ? { ...existing, openedAt: Date.now() }
        : { key, name: sourceName(src), sizeBytes: sourceSize(src), format, source: src, thumbnail: null, openedAt: Date.now(), elementCount: null };
      return [entry, ...prev.filter((e) => e.key !== key)].slice(0, 12);
    });
    return key;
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

  return { entries, remember, update, forget, keyFor };
}
