import { createContext, useContext, useEffect, useState } from 'react';

import type { EngineEvents, BimViewerEngine } from '../engine/fragments/BimViewerEngine';
import type { FrameStatsSnapshot } from '../types/scene';

export const EngineContext = createContext<BimViewerEngine | null>(null);

export function useEngine(): BimViewerEngine | null {
  return useContext(EngineContext);
}

/** Subscribe to one coarse engine event (load state, quality, view…). Never per-frame. */
export function useEngineEvent<K extends keyof EngineEvents>(engine: BimViewerEngine | null, type: K, initial: () => EngineEvents[K] | null): EngineEvents[K] | null {
  const [value, setValue] = useState<EngineEvents[K] | null>(initial);
  useEffect(() => {
    if (!engine) return;
    setValue(initial());
    return engine.on(type, setValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, type]);
  return value;
}

/**
 * Poll frame stats at a low rate. Only the component that calls this re-renders; camera
 * motion itself never touches React state.
 */
export function useFrameStats(engine: BimViewerEngine | null, intervalMs: number, enabled = true): FrameStatsSnapshot | null {
  const [stats, setStats] = useState<FrameStatsSnapshot | null>(null);
  useEffect(() => {
    if (!engine || !enabled) return;
    setStats(engine.getStats());
    const id = window.setInterval(() => setStats(engine.getStats()), intervalMs);
    return () => window.clearInterval(id);
  }, [engine, intervalMs, enabled]);
  return stats;
}
