import { useSyncExternalStore } from 'react';
import { engine, type EngineSnapshot } from '../audio/engine/AudioEngine';

export function useEngineSnapshot(): EngineSnapshot {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
}

export { engine };
