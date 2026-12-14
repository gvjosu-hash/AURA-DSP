import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine } from '../../hooks/useEngine';

const F_MIN = 20;
const F_MAX = 20000;
const DB_MIN = -100;
const DB_MAX = -10;
const AXIS = 14; // CSS px reserved for the frequency labels

/** Shaded bands with Spanish names (purely decorative). */
const BANDS: { from: number; to: number; label: string }[] = [
  { from: 20, to: 250, label: 'GRAVES' },
  { from: 250, to: 2000, label: 'MEDIOS' },
  { from: 2000, to: 8000, label: 'AGUDOS' },
  { from: 8000, to: 20000, label: 'AIRE' },
];

const COLORS = {
  processed: { a: '#3B82F6', b: '#8B5CF6', glow: '#6366F1' },
  original: { a: '#10B981', b: '#34D399', glow: '#10B981' },
} as const;

/** Real-time log-frequency spectrum of the output: smooth glowing curve, gradient body, peak-hold. */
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

    const plotH = h - AXIS;
    const xOf = (f: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * w;
    const yOf = (db: number) =>
      4 + (plotH - 4) - ((Math.max(DB_MIN, Math.min(DB_MAX, db)) - DB_MIN) / (DB_MAX - DB_MIN)) * (plotH - 4);
    const scheme = COLORS[engine.getSnapshot().monitor];

    // Bands
    g.font = '600 8px "JetBrains Mono", monospace';
    g.textBaseline = 'top';
    BANDS.forEach((b, i) => {
      const x0 = xOf(b.from);
      const x1 = xOf(b.to);
      if (i % 2 === 1) {
        g.fillStyle = 'rgba(255,255,255,0.018)';
        g.fillRect(x0, 0, x1 - x0, plotH);
      }
      g.fillStyle = 'rgba(148,163,184,0.35)';
      g.fillText(b.label, x0 + 5, 6);
    });

    // Grid
    g.textBaseline = 'alphabetic';
    g.font = '9px "JetBrains Mono", monospace';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const x = Math.round(xOf(f)) + 0.5;
      g.fillStyle = 'rgba(48,54,61,0.45)';
      g.fillRect(x, 0, 1, plotH);
      g.fillStyle = '#64748B';
      g.textAlign = 'center';
      g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, h - 3);
    }
    g.textAlign = 'right';
    for (const db of [-30, -50, -70, -90]) {
      const y = Math.round(yOf(db)) + 0.5;
      g.setLineDash([2, 5]);
      g.strokeStyle = 'rgba(48,54,61,0.7)';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = 'rgba(100,116,139,0.8)';
      g.fillText(`${db}`, w - 4, y - 3);
    }
    g.textAlign = 'left';
    g.fillStyle = '#30363D';
    g.fillRect(0, plotH, w, 1);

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

    // Resample bins to ~1 point per 3 CSS px on a log axis (max of covered bins).
    const pts: [number, number][] = [];
    const step = 3;
    for (let x = 0; x <= w + step; x += step) {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, x / w);
      const f1 = F_MIN * Math.pow(F_MAX / F_MIN, (x + step) / w);
      const k0 = Math.max(1, Math.floor((f0 / sr) * 2 * bins));
      const k1 = Math.min(bins - 1, Math.max(k0, Math.floor((f1 / sr) * 2 * bins)));
      let m = -200;
      for (let k = k0; k <= k1; k++) {
        if (d[k] > m) m = d[k];
        pk[k] = Math.max(d[k], pk[k] - decay);
      }
      pts.push([Math.min(x, w), yOf(m)]);
    }

    // Smooth path through the points (quadratic midpoints).
    const trace = (path: CanvasRenderingContext2D) => {
      path.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2;
        path.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const last = pts[pts.length - 1];
      path.lineTo(last[0], last[1]);
    };

    // Body
    g.beginPath();
    g.moveTo(0, plotH);
    g.lineTo(pts[0][0], pts[0][1]);
    trace(g);
    g.lineTo(w, plotH);
    g.closePath();
    const fill = g.createLinearGradient(0, 0, 0, plotH);
    fill.addColorStop(0, `${scheme.a}66`);
    fill.addColorStop(0.6, `${scheme.b}22`);
    fill.addColorStop(1, `${scheme.b}00`);
    g.fillStyle = fill;
    g.fill();

    // Glowing stroke
    const stroke = g.createLinearGradient(0, 0, w, 0);
    stroke.addColorStop(0, scheme.a);
    stroke.addColorStop(1, scheme.b);
    g.beginPath();
    trace(g);
    g.strokeStyle = stroke;
    g.lineWidth = 1.75;
    g.lineJoin = 'round';
    g.shadowColor = scheme.glow;
    g.shadowBlur = 12;
    g.stroke();
    g.shadowBlur = 0;

    // Peak-hold trace
    g.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const f = F_MIN * Math.pow(F_MAX / F_MIN, x / w);
      const k = Math.min(bins - 1, Math.max(1, Math.round((f / sr) * 2 * bins)));
      const y = yOf(pk[k]);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(248,250,252,0.22)';
    g.lineWidth = 1;
    g.stroke();
  });

  return (
    <div className="aura-screen relative h-full min-h-44 w-full overflow-hidden rounded-2xl">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label="Espectro de frecuencias en tiempo real"
      />
    </div>
  );
}
