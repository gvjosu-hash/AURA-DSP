import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine } from '../../hooks/useEngine';

const F_MIN = 20;
const F_MAX = 20000;
const DB_MIN = -100;
const DB_MAX = -10;

/** Real-time log-frequency spectrum of the processed output with peak-decay trace. */
export function SpectrumView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvas(canvasRef);
  const data = useRef<Float32Array<ArrayBuffer> | null>(null);
  const peak = useRef<Float32Array | null>(null);

  useAnimationFrame((dt) => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    const { width: w, height: h, dpr } = size.current;
    if (!canvas || !g || w < 2) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const xOf = (f: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * w;
    const yOf = (db: number) => h - ((Math.max(DB_MIN, Math.min(DB_MAX, db)) - DB_MIN) / (DB_MAX - DB_MIN)) * h;

    // Grid
    g.font = '9px "JetBrains Mono", monospace';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const x = Math.round(xOf(f)) + 0.5;
      g.fillStyle = '#30363D66';
      g.fillRect(x, 0, 1, h);
      g.fillStyle = '#94A3B8aa';
      g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 3, h - 4);
    }
    for (const db of [-30, -50, -70, -90]) {
      const y = Math.round(yOf(db)) + 0.5;
      g.fillStyle = '#30363D55';
      g.fillRect(0, y, w, 1);
    }

    const an = engine.spectrumAnalyser;
    if (!an) return;
    const bins = an.frequencyBinCount;
    if (!data.current || data.current.length !== bins) {
      data.current = new Float32Array(bins);
      peak.current = new Float32Array(bins).fill(DB_MIN);
    }
    an.getFloatFrequencyData(data.current);
    const sr = an.context.sampleRate;
    const d = data.current;
    const pk = peak.current!;
    const decay = dt * 0.03;

    // Resample bins to ~1 point per 2 CSS px on a log axis (max of covered bins).
    const pts: [number, number][] = [];
    const step = 2;
    for (let x = 0; x <= w; x += step) {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, x / w);
      const f1 = F_MIN * Math.pow(F_MAX / F_MIN, (x + step) / w);
      const k0 = Math.max(1, Math.floor((f0 / sr) * 2 * bins));
      const k1 = Math.min(bins - 1, Math.max(k0, Math.floor((f1 / sr) * 2 * bins)));
      let m = -200;
      for (let k = k0; k <= k1; k++) {
        if (d[k] > m) m = d[k];
        pk[k] = Math.max(d[k], pk[k] - decay);
      }
      pts.push([x, yOf(m)]);
    }

    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#2563EB');
    grad.addColorStop(1, '#7C3AED');
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of pts) g.lineTo(x, y);
    g.lineTo(w, h);
    g.closePath();
    const fill = g.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, '#2563EB55');
    fill.addColorStop(1, '#7C3AED08');
    g.fillStyle = fill;
    g.fill();
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = grad;
    g.lineWidth = 1.5;
    g.stroke();

    // Peak trace
    g.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const f = F_MIN * Math.pow(F_MAX / F_MIN, x / w);
      const k = Math.min(bins - 1, Math.max(1, Math.round((f / sr) * 2 * bins)));
      const y = yOf(pk[k]);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = '#F8FAFC33';
    g.lineWidth = 1;
    g.stroke();
  });

  return (
    <canvas
      ref={canvasRef}
      className="h-full min-h-40 w-full rounded-xl bg-aura-bg ring-1 ring-aura-border"
      role="img"
      aria-label="Espectro de frecuencias en tiempo real"
    />
  );
}
