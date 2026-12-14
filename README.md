# AURA DSP — Fase 1 (MVP Vocal)

PWA de procesamiento vocal inteligente que corre **100 % en el navegador**: sin backend, sin subir audio, funciona offline tras la primera carga (Android, iOS y escritorio).

```bash
npm install
npm run dev       # desarrollo
npm run build     # tsc -b && vite build → dist/ (listo para Vercel)
npm run preview
```

## Arquitectura

```
src/
├── audio/
│   ├── analysis/          Módulo B — análisis de timbre (Web Worker)
│   │   ├── yin.ts             YIN F0 (compartido con el worklet)
│   │   ├── fft.ts             FFT radix-2
│   │   ├── timbreCore.ts      F0/tesitura, centroide, energía >3 kHz, sibilancia, dinámica, tonalidad (Krumhansl)
│   │   ├── timbre.worker.ts
│   │   └── TimbreAnalyzer.ts  fachada (worker + fallback en hilo principal)
│   ├── worklets/          Hilo de audio
│   │   ├── DenoiseWorklet.ts         reducción de ruido STFT (perfil aprendido + Ephraim-Malah)
│   │   ├── PitchCorrectorWorklet.ts  Módulo C: YIN + TD-PSOLA, latencia fija y compensada
│   │   ├── RecorderWorklet.ts        captura sin pérdidas del micrófono
│   │   └── *Protocol.ts              mensajes/constantes sin efectos secundarios
│   └── engine/            Motor DSP (sin React)
│       ├── AudioEngine.ts         fachada única para la UI (snapshot para useSyncExternalStore)
│       ├── AudioTrackChannel.ts   canal de pista: clip → entrada → DSPChain → fader
│       ├── DSPChain.ts            rack de inserts reordenable
│       ├── inserts/               Denoise · Pitch · Dynamics · Delay · Reverb (BaseInsert con bypass sin clics)
│       ├── compressorLatency.ts   mide el look-ahead del DynamicsCompressor del navegador
│       ├── AdaptiveSpaceChain.ts  Módulo D: timbre → parámetros (con explicación)
│       ├── impulseResponse.ts     IR estéreo procedural (determinista)
│       ├── MasterBus.ts           limitador de seguridad + analizadores
│       ├── Transport.ts · Metronome.ts · MicRecorder.ts
│       ├── OfflineRenderer.ts     Módulo E: OfflineAudioContext → WAV 16/24-bit @ 44.1 kHz
│       └── TestVoiceSynth.ts      voz sintetizada (desafinada a propósito) para pruebas
├── components/{ui,studio}/   UI (Tailwind v4, canvas 60 fps)
└── types/audio.ts            tipos de dominio compartidos
```

### Decisiones clave
- **Inserts agnósticos del contexto**: la misma clase corre en `AudioContext` (monitoreo) y en `OfflineAudioContext` (exportación) → lo que oyes es lo que exportas.
- **Fase 2 (DAW)**: `AudioTrackChannel` + `DSPChain` están listos para instanciarse N veces; `Transport` solo coordina el arranque de clips.
- **Sin fugas**: cada insert registra sus nodos y los desconecta en `dispose()`; las fuentes de un solo uso se liberan en `onended`; los worklets cierran su `MessagePort`.
- **Compresores honestos**: se cancela la ganancia de compensación automática del `DynamicsCompressorNode` (spec: `(1/g)^0.6`), así el de-esser nunca realza sibilancia y el make-up es explícito.
- **Afinación**: latencia fija (`pitchLatencySamples`, 2048 muestras ≤ 48 kHz); el bypass ocurre dentro del worklet para que la latencia no cambie y la exportación la compense con precisión de muestra.

- **Comparación A/B**: cada pista tiene una rama "original" (la toma sin tocar) retrasada exactamente la latencia de la cadena; Original ↔ Con efectos cambia al instante y alineado a la muestra (atajo **B**, **Espacio** = play/pausa).
- **Latencia exacta**: denoise (1280 muestras) + afinación (≥ 2048) + look-ahead de los compresores, medido en el navegador. Bypass de cualquier módulo no cambia la latencia; la exportación queda alineada a la muestra.

- **Auto-Tune controlable** (`components/studio/AutoTuneModule.tsx`): segundo insert de afinación, independiente de la Afinación automática y apagado por defecto. Usa el mismo `PitchCorrectorWorklet` (`PitchInsert` con `autoTuneSettings`) y añade: notas destino elegidas a mano, Retune Speed 0–200 ms (0 = robot), Humanize (retune más lento en notas sostenidas), Flex-Tune (solo corrige notas cantadas cerca del destino), transposición ±12 semitonos y vibrato sintético. Incluye estilos predefinidos (Robot, Pop, Natural, Vibrato, Octava −) y un trazo de afinación en vivo. Para desplazamientos grandes, las marcas PSOLA se alinean al pulso de cada periodo. La latencia de la pista suma este worklet, así que la exportación sigue alineada al sample.
- **Rack de efectos táctil** (`components/studio/EffectsRack.tsx`, gramática en `lib/fxTap.ts`): círculos deslizables bajo la pista en orden de señal. 1 toque activa y abre la configuración · otro toque la cierra (el efecto sigue activo) · 2 toques seguidos lo desactivan. El anillo de cada círculo muestra la actividad en vivo (reducción de ruido, corrección de tono, compresión, mezcla).

### Iconos PWA
`NODE_PATH=$(npm root -g) node scripts/generate-icons.mjs` regenera los PNG desde `public/favicon.svg` (requiere Playwright instalado globalmente).
