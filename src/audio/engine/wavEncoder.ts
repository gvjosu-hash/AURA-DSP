import type { BitDepth } from '../../types/audio';

/**
 * PCM WAV (RIFF) encoder. 16-bit output uses TPDF dither; 24-bit is written as packed little-endian.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: BitDepth): ArrayBuffer {
  const numCh = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let off = 44;
  if (bitDepth === 16) {
    const lsb = 1 / 32768;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < numCh; c++) {
        const dither = (Math.random() - Math.random()) * lsb; // TPDF, ±1 LSB
        const s = Math.max(-1, Math.min(1, channels[c][i] + dither));
        view.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
        off += 2;
      }
    }
  } else {
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i]));
        let v = s < 0 ? Math.round(s * 8388608) : Math.round(s * 8388607);
        if (v < 0) v += 0x1000000;
        view.setUint8(off, v & 0xff);
        view.setUint8(off + 1, (v >> 8) & 0xff);
        view.setUint8(off + 2, (v >> 16) & 0xff);
        off += 3;
      }
    }
  }
  return buffer;
}

/** Trigger a local download (works on desktop, Android Chrome and iOS Safari ≥ 13). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
