import { analyzeTimbre } from './timbreCore';

export interface TimbreWorkerRequest {
  id: number;
  channels: Float32Array[];
  sampleRate: number;
}

interface WorkerScope {
  onmessage: ((e: MessageEvent<TimbreWorkerRequest>) => void) | null;
  postMessage(message: unknown): void;
}
const scope = self as unknown as WorkerScope;

scope.onmessage = (e: MessageEvent<TimbreWorkerRequest>) => {
  const { id, channels, sampleRate } = e.data;
  try {
    const profile = analyzeTimbre(channels, sampleRate);
    scope.postMessage({ id, profile });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
