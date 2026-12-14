import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine } from '../../hooks/useEngine';

const MIN_DB = -60;
const MAX_DB = 3;

interface MeterState {
  rms: number; // smoothed dB
  peak: number; // held dB
  peakHoldUntil: number;
  clipUntil: number;
}

const toDb = (v: number) => (v > 1e-6 ? 20 * Math.log10(v) : -120);
const norm = (db: number) => Math.max(0, Math.min(1, (db - MIN_DB) / (MAX_DB - MIN_DB)));

/** Reads an analyser and returns instantaneous [peak, rms] in linear units. */
function readLevels(an: AnalyserNode, buf: Float32Array<ArrayBuffer>): [number, number] {
  an.getFloatTimeDomainData(buf);
  let pk = 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > pk) pk = a;
    sum += buf[i] * buf[i];
  }
  return [pk, Math.sqrt(sum / buf.length)];
}

function drawBar(g: CanvasRenderingContext2D, x: number, w: number, h: number, st: MeterState) {
  // Track
  g.fillStyle = '#0E1117';
  g.fillRect(x, 0, w, h - 16);
  const barH = h - 16;
  // Gradient fill: mint → amber → rose near 0 dBFS
  const grad = g.createLinearGradient(0, barH, 0, 0);
  grad.addColorStop(0, '#10B981');
  grad.addColorStop(norm(-12), '#10B981');
  grad.addColorStop(norm(-6), '#EAB308');
  grad.addColorStop(norm(-1), '#F43F5E');
  grad.addColorStop(1, '#F43F5E');
  const rh = norm(st.rms) * barH;
  g.fillStyle = grad;
  g.fillRect(x, barH - rh, w, rh);
  // Peak hold
  const py = barH - norm(st.peak) * barH;
  g.fillStyle = st.peak > -1 ? '#F43F5E' : '#F8FAFC';
  g.fillRect(x, Math.max(0, py - 1), w, 2);
  // Clip LED
  const clip = performance.now() < st.clipUntil;
  g.fillStyle = clip ? '#F43F5E' : '#30363D';
  g.beginPath();
  g.arc(x + w / 2, h - 7, 4, 0, Math.PI * 2);
  g.fill();
  if (clip) {
    g.shadowColor = '#F43F5E';
    g.shadowBlur = 8;
    g.fill();
    g.shadowBlur = 0;
  }
}

/** Stereo-agnostic IN / OUT VU meters with peak hold and clip indicators (canvas, 60 fps). */
export function Meters({ compact = false }: { compact?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvas(canvasRef);
  const buf = useRef(new Float32Array(2048));
  const st = useRef<MeterState[]>([
    { rms: -120, peak: -120, peakHoldUntil: 0, clipUntil: 0 },
    { rms: -120, peak: -120, peakHoldUntil: 0, clipUntil: 0 },
  ]);
  const inText = useRef<HTMLSpanElement>(null);
  const outText = useRef<HTMLSpanElement>(null);

  useAnimationFrame((dt) => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    const { width: w, height: h, dpr } = size.current;
    if (!canvas || !g || w < 2) return;
    const now = performance.now();
    const analysers = [engine.inputAnalyser, engine.outputAnalyser];
    analysers.forEach((an, i) => {
      const s = st.current[i];
      let pk = 0;
      let rms = 0;
      if (an) [pk, rms] = readLevels(an, buf.current);
      const pkDb = toDb(pk);
      const rmsDb = toDb(rms);
      // Ballistics: instant attack, 24 dB/s RMS fall, 900 ms peak hold then 30 dB/s fall.
      s.rms = rmsDb > s.rms ? rmsDb : Math.max(rmsDb, s.rms - dt * 0.024);
      if (pkDb >= s.peak) {
        s.peak = pkDb;
        s.peakHoldUntil = now + 900;
      } else if (now > s.peakHoldUntil) {
        s.peak = Math.max(pkDb, s.peak - dt * 0.03);
      }
      if (pk >= 0.999) s.clipUntil = now + 1500;
    });
    if (inText.current) inText.current.textContent = st.current[0].peak > -100 ? st.current[0].peak.toFixed(1) : '-∞';
    if (outText.current) outText.current.textContent = st.current[1].peak > -100 ? st.current[1].peak.toFixed(1) : '-∞';

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const scaleW = 22;
    const barW = Math.min(18, (w - scaleW - 12) / 2);
    const gap = 8;
    const x0 = scaleW + 4;
    const barH = h - 16;
    // dB scale
    g.font = '9px "JetBrains Mono", monospace';
    g.textAlign = 'right';
    for (const db of [0, -6, -12, -24, -36, -48]) {
      const y = barH - norm(db) * barH;
      g.fillStyle = '#94A3B8';
      g.fillText(String(db), scaleW, y + 3);
      g.fillStyle = '#30363D';
      g.fillRect(x0 - 3, Math.round(y), 2, 1);
    }
    drawBar(g, x0, barW, h, st.current[0]);
    drawBar(g, x0 + barW + gap, barW, h, st.current[1]);
  });

  return (
    <div className="flex h-full flex-col items-center gap-1">
      <canvas ref={canvasRef} className={`w-[72px] ${compact ? 'h-28' : 'h-full min-h-40'}`} aria-label="Medidores de entrada y salida" role="img" />
      <div className="grid w-[72px] grid-cols-2 pl-[22px] text-center font-mono text-[9px] leading-tight text-aura-muted">
        <div>
          IN
          <br />
          <span ref={inText} className="text-aura-text">-∞</span>
        </div>
        <div>
          OUT
          <br />
          <span ref={outText} className="text-aura-text">-∞</span>
        </div>
      </div>
    </div>
  );
}
