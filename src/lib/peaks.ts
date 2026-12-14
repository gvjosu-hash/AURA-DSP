/** Min/max envelope of an AudioBuffer for `columns` pixels (interleaved [min0,max0,min1,max1,…]). */
export function computePeaks(buffer: AudioBuffer, columns: number): Float32Array {
  const cols = Math.max(1, Math.floor(columns));
  const out = new Float32Array(cols * 2);
  const chans = Math.min(2, buffer.numberOfChannels);
  const data = Array.from({ length: chans }, (_, c) => buffer.getChannelData(c));
  const len = buffer.length;
  const per = len / cols;
  for (let x = 0; x < cols; x++) {
    const s = Math.floor(x * per);
    const e = Math.min(len, Math.max(s + 1, Math.floor((x + 1) * per)));
    let mn = 1;
    let mx = -1;
    // Stride for very long files keeps this O(columns × ~2k) at most.
    const stride = Math.max(1, Math.floor((e - s) / 2048));
    for (let i = s; i < e; i += stride) {
      let v = 0;
      for (let c = 0; c < chans; c++) v += data[c][i];
      v /= chans;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    out[2 * x] = mn;
    out[2 * x + 1] = mx;
  }
  return out;
}
