export interface Envelope {
  min: Float32Array;
  max: Float32Array;
  rms: Float32Array;
  columns: number;
}

/** Min / max / RMS envelope of an AudioBuffer for `columns` pixels (visual only). */
export function computeEnvelope(buffer: AudioBuffer, columns: number): Envelope {
  const cols = Math.max(1, Math.floor(columns));
  const min = new Float32Array(cols);
  const max = new Float32Array(cols);
  const rms = new Float32Array(cols);
  const chans = Math.min(2, buffer.numberOfChannels);
  const data = Array.from({ length: chans }, (_, c) => buffer.getChannelData(c));
  const len = buffer.length;
  const per = len / cols;
  for (let x = 0; x < cols; x++) {
    const s = Math.floor(x * per);
    const e = Math.min(len, Math.max(s + 1, Math.floor((x + 1) * per)));
    let mn = 1;
    let mx = -1;
    let sq = 0;
    let n = 0;
    // Stride for very long files keeps this O(columns × ~2k) at most.
    const stride = Math.max(1, Math.floor((e - s) / 2048));
    for (let i = s; i < e; i += stride) {
      let v = 0;
      for (let c = 0; c < chans; c++) v += data[c][i];
      v /= chans;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
      sq += v * v;
      n++;
    }
    min[x] = mn;
    max[x] = mx;
    rms[x] = Math.sqrt(sq / Math.max(1, n));
  }
  return { min, max, rms, columns: cols };
}
