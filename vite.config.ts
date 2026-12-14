import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'AURA DSP — Local Vocal Engine',
        short_name: 'AURA DSP',
        description:
          'Procesamiento vocal inteligente 100% local: análisis de timbre, afinación, dinámica, delay y reverb adaptativos.',
        theme_color: '#0E1117',
        background_color: '#0E1117',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        categories: ['music', 'productivity'],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything: app shell, AudioWorklet bundles, analysis worker and local fonts.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,woff,woff2}'],
        // AI models and runtimes are large and optional: they are downloaded on demand into their own cache.
        globIgnores: ['models/**', '**/*.wasm'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
      },
    }),
  ],
  worker: {
    format: 'es',
  },
  // Cross-origin isolation enables multi-threaded WebAssembly (SharedArrayBuffer) for the AI models.
  server: { headers: CROSS_ORIGIN_ISOLATION },
  preview: { headers: CROSS_ORIGIN_ISOLATION },
  build: {
    target: 'es2022',
  },
});
