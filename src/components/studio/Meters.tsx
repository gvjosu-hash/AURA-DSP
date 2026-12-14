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

const SEG = 3; // CSS px per LED segment (incl. 1 px gap)

function segColor(db: number, lit: boolean): string {
  if (db > -1) return lit ? '#F43F5E' : 'rgba(244,63,94,0.12)';
  if (db > -9) return lit ? '#FBBF24' : 'rgba(251,191,36,0.10)';
  return lit ? '#10B981' : 'rgba(16,185,129,0.09)';
}

function drawBar(g: CanvasRenderingContext2D, x: number, w: number, h: number, st: MeterState) {
  const barH = h - 16;
  // Recessed track
  g.fillStyle = '#0A0D12';
  g.beginPath();
  g.roundRect(x - 2, -1, w + 4, barH + 3, 4);
  g.fill();
  g.strokeStyle = 'rgba(48,54,61,0.9)';
  g.lineWidth = 1;
  g.stroke();

  const n = Math.floor(barH / SEG);
  const level = norm(st.rms) * n;
  const peakSeg = Math.round(norm(st.peak) * n);
  for (let i = 0; i < n; i++) {
    const db = MIN_DB + ((i + 0.5) / n) * (MAX_DB - MIN_DB);
    const y = barH - (i + 1) * SEG + 1;
    const lit = i < level;
    g.fillStyle = segColor(db, lit);
    g.fillRect(x, y, w, SEG - 1);
  }
  // Glow on the lit column
  if (level > 0) {
    const top = barH - level * SEG;
    const glow = g.createLinearGradient(0, barH, 0, top);
    glow.addColorStop(0, 'rgba(16,185,129,0)');
    glow.addColorStop(1, st.rms > -9 ? 'rgba(251,191,36,0.25)' : 'rgba(16,185,129,0.22)');
    g.fillStyle = glow;
    g.fillRect(x - 2, top, w + 4, barH - top);
  }
  // Peak-hold segment
  if (peakSeg > 0 && st.peak > MIN_DB) {
    const y = barH - Math.min(n, peakSeg) * SEG + 1;
    g.fillStyle = st.peak > -1 ? '#FB7185' : '#F8FAFC';
    g.shadowColor = st.peak > -1 ? '#F43F5E' : '#F8FAFC';
    g.shadowBlur = 6;
    g.fillRect(x, y, w, SEG - 1);
    g.shadowBlur = 0;
  }
  // Clip LED
  const clip = performance.now() < st.clipUntil;
  const cx = x + w / 2;
  const cy = h - 7;
  const led = g.createRadialGradient(cx - 1, cy - 1, 0.5, cx, cy, 4.5);
  led.addColorStop(0, clip ? '#FFE4E6' : '#3B4350');
  led.addColorStop(1, clip ? '#F43F5E' : '#1C222B');
  g.fillStyle = led;
  g.beginPath();
  g.arc(cx, cy, 4, 0, Math.PI * 2);
  g.fill();
  if (clip) {
    g.shadowColor = '#F43F5E';
    g.shadowBlur = 10;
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
    const barW = Math.min(14, (w - scaleW - 16) / 2);
    const gap = 9;
    const x0 = scaleW + 4;
    const barH = h - 16;
    // dB scale
    g.font = '9px "JetBrains Mono", monospace';
    g.textAlign = 'right';
    for (const db of [0, -6, -12, -24, -36, -48]) {
      const y = barH - norm(db) * barH;
      g.fillStyle = db === 0 ? '#FB7185' : '#64748B';
      g.fillText(String(db), scaleW - 2, y + 3);
      g.fillStyle = '#30363D';
      g.fillRect(x0 - 6, Math.round(y), 3, 1);
    }
    drawBar(g, x0, barW, h, st.current[0]);
    drawBar(g, x0 + barW + gap, barW, h, st.current[1]);
  });

  return (
    <div className="flex h-full flex-col items-center gap-1">
      <canvas ref={canvasRef} className={`w-[84px] ${compact ? 'h-28' : 'h-full min-h-40'}`} aria-label="Medidores de entrada y salida" role="img" />
      <div className="grid w-[84px] grid-cols-2 gap-1 pl-[20px] text-center font-mono text-[8px] leading-tight tracking-wider text-aura-muted">
        <div className="aura-screen rounded-md py-0.5">
          IN
          <br />
          <span ref={inText} className="text-[9px] text-aura-text tabular">-∞</span>
        </div>
        <div className="aura-screen rounded-md py-0.5">
          OUT
          <br />
          <span ref={outText} className="text-[9px] text-aura-text tabular">-∞</span>
        </div>
      </div>
    </div>
  );
}
