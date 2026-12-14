import type { AudioTrackChannel } from './AudioTrackChannel';

export type TransportState = 'stopped' | 'playing' | 'paused';

/**
 * Sample-accurate transport (play / pause / seek / loop) driven by AudioContext time.
 * Owns no audio nodes; it tells tracks when to start their clips. Phase 2 extends this to a timeline
 * with per-clip offsets.
 */
export class Transport {
  private _state: TransportState = 'stopped';
  private startCtxTime = 0; // ctx time at which `startOffset` was playing
  private startOffset = 0;
  private pausedAt = 0;
  private _loop = false;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private readonly ctx: AudioContext,
    private readonly tracks: () => AudioTrackChannel[],
    private readonly duration: () => number,
  ) {}

  get state(): TransportState {
    return this._state;
  }

  get loop(): boolean {
    return this._loop;
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  /** Current play position in seconds (wrapped when looping). */
  get position(): number {
    const dur = this.duration();
    if (this._state !== 'playing') return Math.min(this.pausedAt, dur);
    let pos = this.startOffset + (this.ctx.currentTime - this.startCtxTime);
    if (this._loop && dur > 0) pos = pos % dur;
    return Math.min(pos, dur);
  }

  play(from?: number): void {
    const dur = this.duration();
    if (dur <= 0) return;
    let offset = from ?? (this._state === 'paused' ? this.pausedAt : this.position);
    if (offset >= dur - 0.01) offset = 0;
    this.stopSources();
    const when = this.ctx.currentTime + 0.03;
    for (const t of this.tracks()) {
      t.pitch.reset();
      t.startSource(when, offset, this._loop);
    }
    this.startCtxTime = when;
    this.startOffset = offset;
    this._state = 'playing';
    this.scheduleEnd();
    this.emit();
  }

  pause(): void {
    if (this._state !== 'playing') return;
    this.pausedAt = this.position;
    this.stopSources();
    this._state = 'paused';
    this.emit();
  }

  stop(): void {
    this.stopSources();
    this.pausedAt = 0;
    this._state = 'stopped';
    this.emit();
  }

  toggle(): void {
    if (this._state === 'playing') this.pause();
    else this.play();
  }

  seek(sec: number): void {
    const dur = this.duration();
    const t = Math.max(0, Math.min(sec, dur));
    if (this._state === 'playing') this.play(t);
    else {
      this.pausedAt = t;
      if (this._state === 'stopped' && t > 0) this._state = 'paused';
      this.emit();
    }
  }

  setLoop(loop: boolean): void {
    if (this._loop === loop) return;
    // Re-anchor so position() stays continuous when toggling loop mid-playback.
    if (this._state === 'playing') {
      const pos = this.position;
      this.startOffset = pos;
      this.startCtxTime = this.ctx.currentTime;
    }
    this._loop = loop;
    for (const t of this.tracks()) t.setSourceLoop(loop);
    this.scheduleEnd();
    this.emit();
  }

  private scheduleEnd(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    if (this._state !== 'playing' || this._loop) return;
    const remaining = this.duration() - this.position;
    this.endTimer = setTimeout(
      () => {
        if (this._state === 'playing' && !this._loop) this.stop();
      },
      Math.max(0, remaining * 1000 + 60),
    );
  }

  private stopSources(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    for (const t of this.tracks()) t.stopSource();
  }

  dispose(): void {
    this.stopSources();
    this.listeners.clear();
  }
}
