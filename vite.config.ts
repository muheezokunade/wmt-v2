/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // Service worker (F-04): precaches the app shell so it opens offline and installs as an app.
    // The manifest is our own public/manifest.webmanifest (DS-02), so the plugin does not write one.
    VitePWA({
      manifest: false,
      registerType: 'autoUpdate',
      // D-16: registered by src/app/appUpdate.ts, which checks for a new version every minute.
      injectRegister: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest}'],
        // The Opus encoder (~180 KB compressed) loads only when someone records, never at install.
        // Synthetic preview routes load on demand. Keep the member routes in the offline shell.
        globIgnores: ['splash/**', 'img/website/**', '**/*.map', '**/encoderWorker*', 'assets/*Preview-*'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // D-08: push and notification clicks (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // D-16: with injectRegister false the plugin no longer turns these on for autoUpdate, so a new
        // worker sat in "waiting" until every tab was closed. Take over at once; appUpdate.ts reloads.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'workers/**/*.test.ts', 'scripts/**/*.test.mjs'],
    setupFiles: ['src/test/setup.ts'],
  },
});
