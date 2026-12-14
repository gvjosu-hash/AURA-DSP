/** Helpers for click-free AudioParam automation that work on both AudioContext and OfflineAudioContext. */

/** True while the graph is not rendering yet: values can be set instantly without zipper noise. */
function isIdle(ctx: BaseAudioContext): boolean {
  return ctx.state !== 'running' || ctx.currentTime === 0;
}

/**
 * Smoothly move an AudioParam to `value`.
 * Future events are cancelled first so rapid slider drags never pile up automation events (memory).
 */
export function setParam(ctx: BaseAudioContext, param: AudioParam, value: number, timeConstant = 0.015): void {
  if (!Number.isFinite(value)) return;
  const v = Math.min(param.maxValue, Math.max(param.minValue, value));
  if (isIdle(ctx)) {
    param.cancelScheduledValues(0);
    param.value = v;
    return;
  }
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setTargetAtTime(v, now, timeConstant);
}

/** Linear-gain value for dB. */
export const dbToGain = (db: number): number => Math.pow(10, db / 20);

/**
 * Automatic make-up gain (dB) that the Web Audio DynamicsCompressor algorithm applies on its own
 * (spec / Chromium / WebKit / Gecko: (1 / fullRangeGain)^0.6). We cancel it so that our explicit
 * make-up parameter is the only gain stage the user hears — and the de-esser never boosts sibilance.
 */
export function compressorAutoMakeupDb(thresholdDb: number, ratio: number): number {
  const fullRangeGainDb = thresholdDb * (1 - 1 / Math.max(1, ratio)); // output dB for a 0 dBFS input
  return -0.6 * fullRangeGainDb;
}

/** Disconnect a list of nodes, ignoring nodes that were never connected. */
export function disconnectAll(nodes: Iterable<AudioNode>): void {
  for (const n of nodes) {
    try {
      n.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}
