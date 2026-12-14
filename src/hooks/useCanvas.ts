import { useEffect, useRef, type RefObject } from 'react';

export interface CanvasSize {
  width: number; // CSS px
  height: number; // CSS px
  dpr: number;
  version: number;
}

/**
 * Keeps a canvas' backing store in sync with its CSS size × devicePixelRatio (crisp on retina phones).
 * Returns a mutable size ref (read it inside draw loops) — resizes never trigger React renders.
 */
export function useCanvas(canvasRef: RefObject<HTMLCanvasElement | null>): RefObject<CanvasSize> {
  const size = useRef<CanvasSize>({ width: 0, height: 0, dpr: 1, version: 0 });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const apply = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      size.current = { width: w, height: h, dpr, version: size.current.version + 1 };
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [canvasRef]);
  return size;
}
