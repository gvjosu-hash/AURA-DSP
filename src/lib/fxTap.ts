/**
 * Tap grammar of the FX rack circles:
 *   • 1 tap on an inactive effect  → activate it and open its configuration
 *   • 1 tap on the open effect      → close the configuration (effect stays active)
 *   • 1 tap on an active, closed one → open its configuration
 *   • 2 quick taps                   → deactivate the effect (and close it if open)
 */
export const DOUBLE_TAP_MS = 280;

export interface FxTapResult {
  /** Effect whose configuration panel is open afterwards. */
  open: string | null;
  /** New enabled state, when it changes. */
  enable?: boolean;
}

export function singleTap(open: string | null, id: string, enabled: boolean): FxTapResult {
  if (!enabled) return { open: id, enable: true };
  if (open === id) return { open: null };
  return { open: id };
}

export function doubleTap(open: string | null, id: string): FxTapResult {
  return { open: open === id ? null : open, enable: false };
}

/**
 * Per-target single/double tap discriminator. The single tap is applied IMMEDIATELY (no waiting for the
 * double-tap window, so the effect responds at once); if a second tap lands inside the window it is
 * reported as a double tap, and the caller resolves it from the state saved before the first tap.
 */
export class TapDetector {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly onSingle: (id: string) => void,
    private readonly onDouble: (id: string) => void,
    private readonly windowMs = DOUBLE_TAP_MS,
  ) {}

  tap(id: string): void {
    const pending = this.timers.get(id);
    if (pending !== undefined) {
      clearTimeout(pending);
      this.timers.delete(id);
      this.onDouble(id);
      return;
    }
    this.onSingle(id);
    this.timers.set(
      id,
      setTimeout(() => this.timers.delete(id), this.windowMs),
    );
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
