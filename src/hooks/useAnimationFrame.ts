import { useEffect, useRef } from 'react';

/** Runs `cb` on every animation frame while mounted (latest callback, no re-subscription). */
export function useAnimationFrame(cb: (dt: number) => void, active = true): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!active) return;
    let id = 0;
    let last = performance.now();
    const loop = (t: number) => {
      ref.current(t - last);
      last = t;
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [active]);
}
