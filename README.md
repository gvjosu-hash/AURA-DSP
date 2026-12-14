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
│   ├── ai/                Modelos de IA descargables (Web Workers, todo en el dispositivo)
│   │   ├── modelStore.ts         descarga con progreso → Cache Storage "aura-ai-models" (offline)
│   │   ├── AiProcessor.ts        lanza un worker por trabajo, cancelable
│   │   ├── denoise.worker.ts     DeepFilterNet3 (libDF en WebAssembly) a 48 kHz, retardo compensado
│   │   ├── separate.worker.ts    HT-Demucs vía onnxruntime-web (WebGPU o WASM multihilo)
│   │   ├── dfGlue.ts             glue mínimo del wasm de DeepFilterNet
│   │   └── resample.ts           remuestreo sinc enventanado de fase cero
│   ├── timing/            Modo Poeta: tiempo de la recitación
│   │   ├── timeline.ts           detección de frases, mapa de tiempo, plan WSOLA (puro, probado en Node)
│   │   ├── timing.worker.ts      plan + render en segundo plano
│   │   └── TimingProcessor.ts    fachada (un trabajo nuevo reemplaza al anterior)
│   ├── worklets/          Hilo de audio
│   │   ├── DenoiseWorklet.ts         reducción de ruido STFT (perfil aprendido + Ephraim-Malah)
│   │   ├── PitchCorrectorWorklet.ts  Módulo C: YIN + TD-PSOLA, latencia fija y compensada
│   │   ├── RecorderWorklet.ts        captura sin pérdidas del micrófono
│   │   └── *Protocol.ts              mensajes/constantes sin efectos secundarios
│   └── engine/            Motor DSP (sin React)
│       ├── AudioEngine.ts         fachada única para la UI (snapshot para useSyncExternalStore)
│       ├── AudioTrackChannel.ts   canal de pista: clip → entrada → DSPChain → fader
│       ├── DSPChain.ts            rack de inserts reordenable
│       ├── inserts/               Denoise · Pitch · Voice · Dynamics · Delay · Reverb (BaseInsert con bypass sin clics)
│       ├── compressorLatency.ts   mide el look-ahead del DynamicsCompressor del navegador
│       ├── AdaptiveSpaceChain.ts  Módulo D: timbre → parámetros (con explicación)
│       ├── PoetChain.ts           Modo Poeta: macros (Potencia, Claridad…) → parámetros de la cadena
│       ├── loudness.ts            LUFS integrados (BS.1770) + normalización con limitador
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
- **Afinación**: latencia fija (`pitchLatencySamples` = ⌈2,6·sr/70⌉+64, 1702 muestras a 44,1 kHz); el bypass ocurre dentro del worklet para que la latencia no cambie y la exportación la compense con precisión de muestra.

- **Comparación A/B**: cada pista tiene una rama "original" (la toma sin tocar) retrasada exactamente la latencia de la cadena; Original ↔ Con efectos cambia al instante y alineado a la muestra (atajo **B**, **Espacio** = play/pausa).
- **Latencia exacta**: denoise (1280 muestras) + afinación (1702 a 44,1 kHz) + look-ahead de los compresores, medido en el navegador. Bypass de cualquier módulo no cambia la latencia; la exportación queda alineada a la muestra.

- **Auto-Tune controlable** (`components/studio/AutoTuneModule.tsx`): apagado por defecto. Comparte un único `PitchCorrectorWorklet` con la Afinación automática (`tuneSettings`): cuando el Auto-Tune está activo tiene prioridad y la Afinación queda en pausa, así no se suma latencia. Añade: notas destino elegidas a mano, Retune Speed 0–200 ms (0 = robot), Humanize (retune más lento en notas sostenidas), Flex-Tune (solo corrige notas cantadas cerca del destino), transposición ±12 semitonos y vibrato sintético. Incluye estilos predefinidos (Robot, Pop, Natural, Vibrato, Octava −) y un trazo de afinación en vivo. Para desplazamientos grandes, las marcas PSOLA se alinean al pulso de cada periodo. La exportación sigue alineada al sample.
- **Rack de efectos táctil** (`components/studio/EffectsRack.tsx`, gramática en `lib/fxTap.ts`): círculos deslizables bajo la pista en orden de señal. 1 toque activa y abre la configuración · otro toque la cierra (el efecto sigue activo) · 2 toques seguidos lo desactivan. El anillo de cada círculo muestra la actividad en vivo (reducción de ruido, corrección de tono, compresión, mezcla). El doble toque se resuelve sin esperar: el primer toque se aplica al instante.
- **Intensidad** (Sutil · Equilibrado · Potente): escala los parámetros adaptativos (reducción, ratio y umbral de compresión, velocidad de afinación, mezclas de delay/reverb) a partir de los valores de referencia, sin acumularse al cambiar de nivel.

### Modo Poeta (voz hablada)
Selector **Canto · Poeta** arriba de la página. Poeta trabaja la voz hablada (poesía, recitación, spoken word) con
la misma cadena, otra lógica y su propio rack de círculos (misma gramática de toques):

| Círculo | Qué hace |
|---|---|
| **Potencia** | Compresión para voz (1.8:1 → 6:1), cuerpo de pecho (shelf 150 Hz), calidez/densidad (saturación en paralelo) y **volumen final al exportar**: Audiolibro −19, Podcast −16 o Redes −14 LUFS (BS.1770, limitador a −1.5 dBFS). |
| **Claridad** | Presencia a 3.2 kHz, quita la "caja" a 320 Hz, aire a 10 kHz, filtro bajo según tu tono, de-esser en tu frecuencia de eses, y quitar ruido (espectral o IA). |
| **Afinación** | Sin notas ni efecto robot: mueve el tono de toda la voz (±6 semitonos, conserva el timbre) y escala la entonación alrededor de tu tono medio (0 % monótona → 200 % expresiva). |
| **Tiempo** | Velocidad al hablar 75–130 % sin cambiar el tono (WSOLA), pausas entre frases 40–200 % con mínimo y máximo, recorte de silencios, y **frases al pulso** (BPM, ½ pulso a compás). Muestra el mapa de frases original → editado. |
| **Ambiente** | Cabina, Sala, Teatro o Catedral con cantidad ajustable. |

- **Estilos** de un toque: Natural, Narrador, Slam, Íntimo, Teatral (todo sigue editable).
- El nivel de entrada se calibra solo con la grabación (pasajes fuertes a −20 dBFS RMS), así cada macro se comporta igual en cualquier micrófono; el diagnóstico explica cada ajuste.
- **Tiempo** calcula un único plan de granos sobre la voz que procesa la cadena y lo aplica a la toma, a la voz aislada y a la voz limpiada por IA: todo queda alineado y el A/B sigue comparando a la muestra. Con valores neutros el audio sale idéntico (ventanas Hann al 50 % suman 1).
- Probado: la entonación y el tono se desplazan exactamente lo pedido (−2 st → −1.99 st por fotograma), la velocidad conserva el tono, las frases caen exactamente en la rejilla del BPM y la exportación llega al LUFS elegido (−16.0 / −14.0).

### IA en el dispositivo (opcional, se descarga una vez)
| Función | Modelo | Tamaño | Licencia |
|---|---|---|---|
| Ruido → modo **IA** | DeepFilterNet3 (Hendrik Schröter) en WebAssembly, servido desde `public/models/deepfilternet/` | 23 MB | MIT / Apache-2.0 |
| Fuente → **Aislar voz** | HT-Demucs (Meta) en ONNX, desde Hugging Face (`timcsy/demucs-web-onnx`) + ONNX Runtime Web | 209 MB | MIT |

- El audio nunca sale del dispositivo; los modelos quedan en Cache Storage y funcionan sin conexión. Se pueden eliminar desde el propio panel.
- Ambos procesan el clip completo en segundo plano (Web Worker) y se reproducen con fuentes alineadas a la muestra: la voz aislada sustituye a la toma como entrada de la cadena, y la voz limpiada por IA se mezcla con "Intensidad IA". En modo IA el reductor espectral queda en bypass sin cambiar la latencia.
- Medido en el navegador (Chromium sin GPU): DeepFilterNet3 sube el SI-SDR de una voz con ruido de 11,0 a 18,7 dB (espectral: 14,3 dB): 8,5 s de audio listos en ~5 s contando la descarga. HT-Demucs pasa de −8,6 a 12,9 dB sobre voz+música: ~40 s contando la descarga de 209 MB, solo CPU (WebGPU lo acelera cuando está disponible).
- `vercel.json` y `vite.config.ts` envían COOP/COEP (aislamiento entre orígenes) para habilitar WebAssembly multihilo. El archivo del modelo de DeepFilterNet se sirve como `.bin` para que ningún servidor lo descomprima por su cuenta.

### Iconos PWA
`NODE_PATH=$(npm root -g) node scripts/generate-icons.mjs` regenera los PNG desde `public/favicon.svg` (requiere Playwright instalado globalmente).
