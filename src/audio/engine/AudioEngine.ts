/**
 * AudioEngine — the single façade the UI talks to. Owns the real-time AudioContext, master bus, the vocal
 * AudioTrackChannel, transport, recorder, metronome and analyser. Exposes an immutable snapshot for
 * React (useSyncExternalStore) plus direct analyser taps for 60 fps canvas drawing.
 */
import type { BitDepth, ChainParams, MonitorMode, PitchReadout, TimbreProfile } from '../../types/audio';
import type { DenoiseReadout } from '../worklets/denoiseProtocol';
import { TimbreAnalyzer } from '../analysis/TimbreAnalyzer';
import { denoiseWithAi, separateVoice, type AiRun } from '../ai/AiProcessor';
import { deleteModel, downloadModel, isModelReady, type ModelId } from '../ai/modelStore';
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

export type ModelStatus = 'checking' | 'absent' | 'downloading' | 'ready' | 'error';
export type AiJobStatus = 'idle' | 'waiting' | 'running' | 'ready' | 'error';

export interface AiState {
  models: Record<ModelId, { status: ModelStatus; progress: number }>;
  /** DeepFilterNet3 pass over the current clip. */
  denoise: { status: AiJobStatus; progress: number };
  /** HT-Demucs vocal isolation of the current clip. */
  separate: { status: AiJobStatus; progress: number; backend?: string };
  /** The user wants the chain to work on the isolated voice. */
  isolate: boolean;
}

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
  ai: AiState;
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
    ai: {
      models: { denoise: { status: 'checking', progress: 0 }, separate: { status: 'checking', progress: 0 } },
      denoise: { status: 'idle', progress: 0 },
      separate: { status: 'idle', progress: 0 },
      isolate: false,
    },
  };

  // ── AI pre-processing state (per clip) ──
  private vocals: { clip: number; buffer: AudioBuffer } | null = null;
  private aiClean: { key: string; buffer: AudioBuffer } | null = null;
  private denoiseRun: { key: string; run: AiRun<{ buffer: AudioBuffer }> } | null = null;
  private separateRun: { clip: number; run: AiRun<{ buffer: AudioBuffer; backend?: string }> } | null = null;
  private downloads = new Map<ModelId, AbortController>();

  constructor() {
    for (const id of ['denoise', 'separate'] as ModelId[]) {
      void isModelReady(id).then((ok) => this.setModel(id, { status: ok ? 'ready' : 'absent', progress: ok ? 1 : 0 }));
    }
  }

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
        this.track.pitch.onReadout((r) => {
          Object.assign(this.pitchReadout, r);
          Object.assign(this.autotuneReadout, r);
        });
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
    this.resetAiForNewClip();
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
      this.refreshAi();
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
    const prev = this.params.denoise;
    this.params = params;
    this.track?.applyParams(params);
    const d = params.denoise;
    if (d.mode !== prev.mode || d.enabled !== prev.enabled) this.refreshAi();
  }

  // ── AI models & pre-processing ──
  private setModel(id: ModelId, m: { status: ModelStatus; progress: number }): void {
    this.update({ ai: { ...this.snap.ai, models: { ...this.snap.ai.models, [id]: m } } });
  }
  private setAi(patch: Partial<AiState>): void {
    this.update({ ai: { ...this.snap.ai, ...patch } });
  }

  async downloadModel(id: ModelId): Promise<void> {
    if (this.downloads.has(id) || this.snap.ai.models[id].status === 'ready') return;
    const ctrl = new AbortController();
    this.downloads.set(id, ctrl);
    this.setModel(id, { status: 'downloading', progress: 0 });
    let last = 0;
    try {
      await downloadModel(
        id,
        (p) => {
          if (p - last >= 0.005 || p === 1) {
            last = p;
            this.setModel(id, { status: 'downloading', progress: p });
          }
        },
        ctrl.signal,
      );
      this.setModel(id, { status: 'ready', progress: 1 });
      this.refreshAi();
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      this.setModel(id, { status: aborted ? 'absent' : 'error', progress: 0 });
      if (!aborted) this.update({ error: `No se pudo descargar el modelo: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      this.downloads.delete(id);
    }
  }

  cancelDownload(id: ModelId): void {
    this.downloads.get(id)?.abort();
  }

  async removeModel(id: ModelId): Promise<void> {
    await deleteModel(id);
    this.setModel(id, { status: 'absent', progress: 0 });
    if (id === 'denoise') {
      this.denoiseRun?.run.cancel();
      this.aiClean = null;
      this.setAi({ denoise: { status: 'idle', progress: 0 } });
    } else {
      this.separateRun?.run.cancel();
      this.vocals = null;
      this.setAi({ separate: { status: 'idle', progress: 0 } });
    }
    this.pushAiSources();
  }

  /** Work on the AI-isolated voice (HT-Demucs) instead of the full take. */
  setIsolateVoice(on: boolean): void {
    if (this.snap.ai.isolate === on) return;
    this.setAi({ isolate: on });
    this.refreshAi();
    void this.reanalyze();
  }

  private resetAiForNewClip(): void {
    this.denoiseRun?.run.cancel();
    this.separateRun?.run.cancel();
    this.denoiseRun = null;
    this.separateRun = null;
    this.vocals = null;
    this.aiClean = null;
    this.setAi({ denoise: { status: 'idle', progress: 0 }, separate: { status: 'idle', progress: 0 } });
  }

  /** The buffer the chain processes: the isolated voice when available and wanted, else the take. */
  private processingBase(): { buffer: AudioBuffer; key: string } | null {
    const clip = this.clip;
    if (!clip) return null;
    const v = this.snap.ai.isolate && this.vocals?.clip === this.snap.clipVersion ? this.vocals.buffer : null;
    return { buffer: v ?? clip, key: `${this.snap.clipVersion}:${v ? 'voz' : 'toma'}` };
  }

  private pushAiSources(): void {
    const base = this.processingBase();
    const vocals = base && base.buffer !== this.clip ? base.buffer : null;
    const clean = base && this.aiClean?.key === base.key ? this.aiClean.buffer : null;
    const changed = this.track?.setAiSources(vocals, clean) ?? false;
    // Sources are one-shot: restart in place so the change is heard immediately.
    if (changed && this.transport?.state === 'playing') this.transport.seek(this.transport.position);
  }

  /** Start / cancel the AI jobs the current state calls for. */
  private refreshAi(): void {
    const clip = this.clip;
    const ai = this.snap.ai;
    if (!clip) return;
    const version = this.snap.clipVersion;

    // 1. Vocal isolation
    if (ai.isolate && ai.models.separate.status === 'ready' && this.vocals?.clip !== version && this.separateRun?.clip !== version) {
      this.separateRun?.run.cancel();
      const run = separateVoice(clip, (p, backend) =>
        this.setAi({ separate: { status: 'running', progress: p, backend } }),
      );
      this.separateRun = { clip: version, run };
      this.setAi({ separate: { status: 'running', progress: 0 } });
      run.promise
        .then(({ buffer, backend }) => {
          if (this.snap.clipVersion !== version) return;
          this.vocals = { clip: version, buffer };
          this.separateRun = null;
          this.setAi({ separate: { status: 'ready', progress: 1, backend } });
          this.pushAiSources();
          this.refreshAi();
          void this.reanalyze();
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          this.separateRun = null;
          this.setAi({ separate: { status: 'error', progress: 0 } });
          this.update({ error: `Separación de voz fallida: ${err instanceof Error ? err.message : String(err)}` });
        });
    }

    // 2. DeepFilterNet3 on the processing base (waits for the isolated voice when it is coming).
    const d = this.params.denoise;
    const wantAi = d.enabled && d.mode === 'ia' && ai.models.denoise.status === 'ready';
    const waitingVoice = ai.isolate && ai.models.separate.status === 'ready' && this.vocals?.clip !== version;
    const base = this.processingBase();
    if (!wantAi || !base) {
      if (this.denoiseRun) {
        this.denoiseRun.run.cancel();
        this.denoiseRun = null;
        this.setAi({ denoise: { status: 'idle', progress: 0 } });
      }
    } else if (waitingVoice) {
      this.setAi({ denoise: { status: 'waiting', progress: 0 } });
    } else if (this.aiClean?.key !== base.key && this.denoiseRun?.key !== base.key) {
      this.denoiseRun?.run.cancel();
      const key = base.key;
      const run = denoiseWithAi(base.buffer, (p) => this.setAi({ denoise: { status: 'running', progress: p } }));
      this.denoiseRun = { key, run };
      this.setAi({ denoise: { status: 'running', progress: 0 } });
      run.promise
        .then(({ buffer }) => {
          if (this.denoiseRun?.key !== key) return;
          this.denoiseRun = null;
          this.aiClean = { key, buffer };
          this.setAi({ denoise: { status: 'ready', progress: 1 } });
          this.pushAiSources();
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          this.denoiseRun = null;
          this.setAi({ denoise: { status: 'error', progress: 0 } });
          this.update({ error: `Reducción de ruido IA fallida: ${err instanceof Error ? err.message : String(err)}` });
        });
    } else if (this.aiClean?.key === base.key && ai.denoise.status !== 'ready') {
      this.setAi({ denoise: { status: 'ready', progress: 1 } });
    }
    this.pushAiSources();
  }

  /** Re-run the timbre analysis on what the chain processes (isolated voice or take). */
  private async reanalyze(): Promise<void> {
    const base = this.processingBase();
    if (!base) return;
    const version = this.snap.clipVersion;
    this.update({ analyzing: true });
    try {
      const profile = await this.analyzer.analyze(base.buffer);
      if (this.snap.clipVersion !== version) return;
      this.track?.setNoiseProfile(profile.noise);
      this.update({ profile, analyzing: false });
    } catch {
      this.update({ analyzing: false });
    }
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
        aiBase: this.exportAiBase(),
        aiClean: this.exportAiClean(),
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

  private exportAiBase(): AudioBuffer | null {
    const base = this.processingBase();
    return base && base.buffer !== this.clip ? base.buffer : null;
  }
  private exportAiClean(): AudioBuffer | null {
    const base = this.processingBase();
    return base && this.aiClean?.key === base.key ? this.aiClean.buffer : null;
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
