/**
 * AudioEngine — the single façade the UI talks to. Owns the real-time AudioContext, master bus, the vocal
 * AudioTrackChannel, transport, recorder, metronome and analyser. Exposes an immutable snapshot for
 * React (useSyncExternalStore) plus direct analyser taps for 60 fps canvas drawing.
 */
import type { BitDepth, ChainParams, MonitorMode, PitchReadout, TimbreProfile } from '../../types/audio';
import type { DenoiseReadout } from '../worklets/denoiseProtocol';
import { TimbreAnalyzer } from '../analysis/TimbreAnalyzer';
import { AudioTrackChannel } from './AudioTrackChannel';
import { DEFAULT_BPM, DEFAULT_PARAMS } from './defaults';
import { MasterBus } from './MasterBus';
import { Metronome } from './Metronome';
import { MicRecorder } from './MicRecorder';
import { renderOffline, type ExportResult } from './OfflineRenderer';
import { synthesizeTestVoice } from './TestVoiceSynth';
import { Transport, type TransportState } from './Transport';
import { downloadBlob } from './wavEncoder';

export type EngineStatus = 'idle' | 'starting' | 'ready' | 'error';
export type RecordState = 'idle' | 'countin' | 'recording' | 'finishing';

export interface EngineSnapshot {
  status: EngineStatus;
  error: string | null;
  transport: TransportState;
  loop: boolean;
  duration: number;
  clipName: string | null;
  clipVersion: number;
  analyzing: boolean;
  profile: TimbreProfile | null;
  record: RecordState;
  countInBeat: number;
  exporting: boolean;
  sampleRate: number;
  /** A/B monitor: untouched take vs processed chain. */
  monitor: MonitorMode;
}

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

function setAudioSession(type: 'playback' | 'play-and-record'): void {
  const nav = navigator as AudioSessionNavigator;
  try {
    if (nav.audioSession) nav.audioSession.type = type; // iOS 16.4+: play even with the silent switch on
  } catch {
    /* unsupported */
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: MasterBus | null = null;
  private track: AudioTrackChannel | null = null;
  private transport: Transport | null = null;
  private recorder: MicRecorder | null = null;
  private metronome: Metronome | null = null;
  private readonly analyzer = new TimbreAnalyzer();
  private initPromise: Promise<void> | null = null;
  private params: ChainParams = DEFAULT_PARAMS;
  private bpm = DEFAULT_BPM;
  private listeners = new Set<() => void>();

  /** Live pitch readout written by the worklet (read by the UI in rAF, never triggers React renders). */
  readonly pitchReadout: PitchReadout = { detectedMidi: null, targetMidi: null, outputMidi: null, confidence: 0 };
  /** Live readout of the controllable Auto-Tune insert. */
  readonly autotuneReadout: PitchReadout = { detectedMidi: null, targetMidi: null, outputMidi: null, confidence: 0 };
  /** Live noise-reduction readout (rAF-read). */
  readonly denoiseReadout: DenoiseReadout = { reductionDb: 0, learned: false };

  private snap: EngineSnapshot = {
    status: 'idle',
    error: null,
    transport: 'stopped',
    loop: false,
    duration: 0,
    clipName: null,
    clipVersion: 0,
    analyzing: false,
    profile: null,
    record: 'idle',
    countInBeat: 0,
    exporting: false,
    sampleRate: 0,
    monitor: 'processed',
  };

  // ── Store API (useSyncExternalStore) ──
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = (): EngineSnapshot => this.snap;

  private update(patch: Partial<EngineSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  // ── Lifecycle ──
  /** Must be called from a user gesture the first time (autoplay policies, iOS). */
  init(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.initPromise ?? Promise.resolve();
    }
    this.update({ status: 'starting', error: null });
    setAudioSession('playback');
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    void ctx.resume();
    this.initPromise = (async () => {
      try {
        this.master = new MasterBus(ctx);
        this.track = await AudioTrackChannel.create(ctx, this.params, { report: true, bpm: this.bpm, abMonitor: true });
        this.track.output.connect(this.master.input);
        this.track.setMonitor(this.snap.monitor);
        this.track.pitch.onReadout((r) => Object.assign(this.pitchReadout, r));
        this.track.autotune.onReadout((r) => Object.assign(this.autotuneReadout, r));
        this.track.denoise.onReadout((r) => Object.assign(this.denoiseReadout, r));
        this.transport = new Transport(
          ctx,
          () => (this.track ? [this.track] : []),
          () => this.track?.clip?.duration ?? 0,
        );
        this.transport.subscribe(() =>
          this.update({ transport: this.transport!.state, loop: this.transport!.loop }),
        );
        this.metronome = new Metronome(ctx, ctx.destination);
        this.metronome.setBpm(this.bpm);
        this.update({ status: 'ready', sampleRate: ctx.sampleRate });
      } catch (err) {
        this.update({ status: 'error', error: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    })();
    return this.initPromise;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  // ── Clip loading ──
  async loadFile(file: File): Promise<void> {
    await this.init();
    const data = await file.arrayBuffer();
    let buffer: AudioBuffer;
    try {
      buffer = await this.ctx!.decodeAudioData(data);
    } catch {
      throw new Error(`No se pudo decodificar "${file.name}". Formatos: WAV, MP3, OGG, M4A.`);
    }
    await this.loadBuffer(buffer, file.name);
  }

  async loadTestVoice(): Promise<void> {
    await this.init();
    const sr = this.ctx!.sampleRate;
    const data = synthesizeTestVoice(sr);
    const buffer = this.ctx!.createBuffer(1, data.length, sr);
    buffer.copyToChannel(data, 0);
    await this.loadBuffer(buffer, 'voz-de-prueba.wav');
  }

  async loadBuffer(buffer: AudioBuffer, name: string): Promise<TimbreProfile | null> {
    await this.init();
    this.transport?.stop();
    this.track?.setClip(buffer);
    this.track?.setNoiseProfile(null);
    this.update({
      clipName: name,
      duration: buffer.duration,
      clipVersion: this.snap.clipVersion + 1,
      analyzing: true,
      profile: null,
    });
    try {
      const profile = await this.analyzer.analyze(buffer);
      this.track?.setNoiseProfile(profile.noise);
      this.update({ profile, analyzing: false });
      return profile;
    } catch (err) {
      this.update({ analyzing: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  }

  get clip(): AudioBuffer | null {
    return this.track?.clip ?? null;
  }

  // ── A/B monitor ──
  setMonitor(mode: MonitorMode): void {
    this.track?.setMonitor(mode);
    if (this.snap.monitor !== mode) this.update({ monitor: mode });
  }

  /** Play (or keep playing) while listening to `mode`; toggles pause if already playing that mode. */
  playAs(mode: MonitorMode): void {
    const same = this.snap.monitor === mode;
    this.setMonitor(mode);
    if (this.snap.transport === 'playing' && same) this.pause();
    else if (this.snap.transport !== 'playing') this.play();
  }

  // ── Transport ──
  play(from?: number): void {
    void this.ctx?.resume();
    this.transport?.play(from);
  }
  pause(): void {
    this.transport?.pause();
  }
  stop(): void {
    this.transport?.stop();
  }
  toggle(): void {
    void this.ctx?.resume();
    this.transport?.toggle();
  }
  seek(sec: number): void {
    this.transport?.seek(sec);
  }
  setLoop(loop: boolean): void {
    this.transport?.setLoop(loop);
  }
  /** Playhead position (s), compensated for processing + output latency so it matches what you hear. */
  get position(): number {
    if (!this.transport || !this.ctx) return 0;
    const pos = this.transport.position;
    if (this.transport.state !== 'playing') return pos;
    const track = this.track;
    const processing = track
      ? (track.latencySamples + MasterBus.LOOKAHEAD_STAGES * track.compressorLookahead) / this.ctx.sampleRate
      : 0;
    const lat = processing + (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    return Math.max(0, pos - lat);
  }

  // ── Parameters ──
  applyParams(params: ChainParams): void {
    this.params = params;
    this.track?.applyParams(params);
  }

  setBpm(bpm: number): void {
    this.bpm = bpm;
    this.metronome?.setBpm(bpm);
    this.track?.setBpm(bpm, this.params);
  }

  // ── Meters ──
  get inputAnalyser(): AnalyserNode | null {
    return this.recorder?.analyser ?? this.track?.inputAnalyser ?? null;
  }
  get outputAnalyser(): AnalyserNode | null {
    return this.master?.meter ?? null;
  }
  get spectrumAnalyser(): AnalyserNode | null {
    return this.master?.spectrum ?? null;
  }
  get compressorReductionDb(): number {
    return this.track?.dynamics.reductionDb ?? 0;
  }
  get deEsserReductionDb(): number {
    return this.track?.dynamics.deEssReductionDb ?? 0;
  }

  // ── Recording ──
  async startRecording(opts: { metronome: boolean; countIn: boolean }): Promise<void> {
    await this.init();
    if (this.snap.record !== 'idle') return;
    const ctx = this.ctx!;
    this.transport?.stop();
    setAudioSession('play-and-record');
    this.recorder = new MicRecorder(ctx);
    const beat = 60 / this.bpm;
    const t0 = ctx.currentTime + 0.15;
    const countIn = opts.metronome && opts.countIn ? 4 * beat : 0;
    try {
      await this.recorder.start(t0 + countIn);
    } catch (err) {
      this.recorder.release();
      this.recorder = null;
      setAudioSession('playback');
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Permiso de micrófono denegado.'
          : 'No se pudo acceder al micrófono.';
      this.update({ error: msg });
      throw new Error(msg);
    }
    // getUserMedia may have taken a while (permission prompt): re-anchor the count-in.
    const start = Math.max(t0, ctx.currentTime + 0.1);
    this.recorder.setStartTime(start + countIn);
    if (opts.metronome && this.metronome) {
      this.metronome.onBeat = (b) => {
        if (countIn > 0 && b < 4) this.update({ countInBeat: 4 - b, record: 'countin' });
        else if (this.snap.record === 'countin') this.update({ countInBeat: 0, record: 'recording' });
      };
      this.metronome.start(start);
    }
    this.update({ record: countIn > 0 ? 'countin' : 'recording', countInBeat: countIn > 0 ? 4 : 0, error: null });
  }

  async stopRecording(): Promise<void> {
    if (!this.recorder || this.snap.record === 'idle') return;
    this.update({ record: 'finishing' });
    this.metronome?.stop();
    if (this.metronome) this.metronome.onBeat = null;
    const buffer = await this.recorder.stop();
    this.recorder = null;
    setAudioSession('playback');
    this.update({ record: 'idle', countInBeat: 0 });
    if (buffer) {
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
      await this.loadBuffer(buffer, `toma-${stamp}.wav`);
    } else {
      this.update({ error: 'La grabación quedó vacía.' });
    }
  }

  // ── Export ──
  async exportWav(bitDepth: BitDepth): Promise<ExportResult | null> {
    const clip = this.clip;
    if (!clip || this.snap.exporting) return null;
    this.update({ exporting: true });
    try {
      const res = await renderOffline(clip, this.params, {
        bitDepth,
        bpm: this.bpm,
        sampleRate: 44100,
        noiseProfile: this.snap.profile?.noise ?? null,
      });
      const base = (this.snap.clipName ?? 'aura').replace(/\.[^.]+$/, '');
      downloadBlob(res.blob, `${base}-aura-${bitDepth}bit.wav`);
      return res;
    } catch (err) {
      this.update({ error: `Exportación fallida: ${err instanceof Error ? err.message : String(err)}` });
      return null;
    } finally {
      this.update({ exporting: false });
    }
  }

  reportError(message: string): void {
    this.update({ error: message });
  }

  clearError(): void {
    this.update({ error: null });
  }

  async dispose(): Promise<void> {
    this.transport?.dispose();
    this.recorder?.release();
    this.metronome?.dispose();
    this.track?.dispose();
    this.master?.dispose();
    this.analyzer.dispose();
    await this.ctx?.close();
    this.ctx = null;
    this.initPromise = null;
    this.listeners.clear();
  }
}

/** App-wide engine singleton. */
export const engine = new AudioEngine();
