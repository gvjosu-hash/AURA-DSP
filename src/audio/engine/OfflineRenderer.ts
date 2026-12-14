/**
 * Offline export: rebuilds the exact same AudioTrackChannel + MasterBus on an OfflineAudioContext,
 * renders faster than real time, compensates the fixed chain latency (denoise + pitch) and encodes a WAV.
 */
import type { BitDepth, ChainParams, NoiseProfile } from '../../types/audio';
import { AudioTrackChannel } from './AudioTrackChannel';
import { delayTimeSec } from './inserts/DelayInsert';
import { integratedLoudness, normalizeLoudness } from './loudness';
import { MasterBus } from './MasterBus';
import { encodeWav } from './wavEncoder';

export interface ExportOptions {
  sampleRate?: number;
  bitDepth: BitDepth;
  bpm: number;
  noiseProfile?: NoiseProfile | null;
  /** AI pre-processing results (see AudioTrackChannel.setAiSources). */
  aiBase?: AudioBuffer | null;
  aiClean?: AudioBuffer | null;
  /** Normalise the result to this integrated loudness (LUFS), peak-limited at −1.5 dBFS. */
  loudnessLufs?: number | null;
}

export interface ExportResult {
  blob: Blob;
  durationSec: number;
  peakDb: number;
  /** Integrated loudness of the exported file (LUFS). */
  lufs: number;
}

/** How long the effects ring out after the clip ends (s). */
function tailSeconds(p: ChainParams, bpm: number): number {
  let tail = 0.1;
  if (p.reverb.enabled && p.reverb.mix > 0) tail = Math.max(tail, p.reverb.decaySec * 1.15 + p.reverb.preDelayMs / 1000);
  if (p.delay.enabled && p.delay.mix > 0 && p.delay.feedback > 0.01) {
    const t = delayTimeSec(p.delay, bpm);
    const repeats = Math.log(0.001) / Math.log(Math.min(0.92, p.delay.feedback)); // until −60 dB
    tail = Math.max(tail, t * (repeats + 1));
  }
  return Math.min(8, tail);
}

export async function renderOffline(clip: AudioBuffer, params: ChainParams, opts: ExportOptions): Promise<ExportResult> {
  const sr = opts.sampleRate ?? 44100;
  const tail = tailSeconds(params, opts.bpm);
  // Fixed latency is independent of the content; the context length is grown by a safe upper bound.
  const maxLatency = Math.ceil(0.25 * sr);
  const length = Math.ceil((clip.duration + tail) * sr) + maxLatency;

  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: sr });
  const master = new MasterBus(ctx);
  const track = await AudioTrackChannel.create(ctx, params, {
    report: false,
    bpm: opts.bpm,
    name: 'export',
    noiseProfile: opts.noiseProfile ?? null,
  });
  // Track latency + master limiter look-ahead.
  const latency = track.latencySamples + MasterBus.LOOKAHEAD_STAGES * track.compressorLookahead;
  track.output.connect(master.input);
  track.setClip(clip);
  track.setAiSources(opts.aiBase ?? null, opts.aiClean ?? null);
  track.startSource(0, 0, false);

  let rendered: AudioBuffer;
  try {
    rendered = await ctx.startRendering();
  } finally {
    track.dispose();
    master.dispose();
  }

  // Compensate latency and trim trailing silence (keep 50 ms).
  const L = rendered.getChannelData(0);
  const R = rendered.getChannelData(1);
  const threshold = Math.pow(10, -90 / 20);
  let end = L.length;
  while (end > latency && Math.abs(L[end - 1]) < threshold && Math.abs(R[end - 1]) < threshold) end--;
  end = Math.min(L.length, end + Math.floor(0.05 * sr));
  const out = [L.slice(latency, end), R.slice(latency, end)];
  const lufs =
    opts.loudnessLufs != null ? normalizeLoudness(out, sr, opts.loudnessLufs).lufs : integratedLoudness(out, sr);

  let peak = 0;
  for (const ch of out) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));

  const wav = encodeWav(out, sr, opts.bitDepth);
  return {
    blob: new Blob([wav], { type: 'audio/wav' }),
    durationSec: out[0].length / sr,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    lufs,
  };
}
