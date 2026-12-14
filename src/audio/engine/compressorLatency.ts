/**
 * Every DynamicsCompressorNode delays its signal by a fixed look-ahead (6 ms in Chromium/WebKit/Gecko,
 * but the spec leaves it to the implementation). We measure it once per sample rate by rendering an
 * impulse offline, so latency compensation is exact on every engine.
 */
const cache = new Map<number, Promise<number>>();

export function measureCompressorLatency(sampleRate: number): Promise<number> {
  let p = cache.get(sampleRate);
  if (!p) {
    p = (async () => {
      try {
        const len = Math.ceil(sampleRate * 0.05);
        const ctx = new OfflineAudioContext(1, len, sampleRate);
        const buf = ctx.createBuffer(1, len, sampleRate);
        buf.getChannelData(0)[0] = 0.5;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = 0;
        comp.ratio.value = 1;
        comp.knee.value = 0;
        src.connect(comp).connect(ctx.destination);
        src.start();
        const out = (await ctx.startRendering()).getChannelData(0);
        let idx = 0;
        for (let i = 1; i < out.length; i++) if (Math.abs(out[i]) > Math.abs(out[idx])) idx = i;
        return idx;
      } catch {
        return Math.round(0.006 * sampleRate);
      }
    })();
    cache.set(sampleRate, p);
  }
  return p;
}

/** A neutral compressor: same look-ahead delay as a real one, no gain change. Used to align paths. */
export function createNeutralCompressor(ctx: BaseAudioContext): DynamicsCompressorNode {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = 0;
  c.ratio.value = 1;
  c.knee.value = 0;
  return c;
}
