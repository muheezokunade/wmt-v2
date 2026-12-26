/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { cspPlugin } from './scripts/security/csp';
import { screenPreload } from './scripts/build/screenPreload';

// TODAY-FAST: the parts of supabase-js this app doesn't use, and what stands in for them.
const unusedSupabase = ['@supabase/realtime-js', '@supabase/storage-js', '@supabase/functions-js'];

// OFFLINE: the same for passkeys and crypto wallets inside the sign-in library (4 KB of what Today loads first), which this
// app has no button for. Only with offline on: with it off, the sign-in code is byte for byte what it was.
const unusedSignIn = {
  name: 'wmt-unused-sign-in',
  enforce: 'pre' as const,
  resolveId(source: string, importer?: string) {
    if (process.env.VITE_OFFLINE !== 'true' || !importer?.includes('/@supabase/auth-js/')) return null;
    return /^\.\/lib\/(?:webauthn|web3\/ethereum)$/.test(source) ? fileURLToPath(new URL('./src/lib/signInUnused.ts', import.meta.url)) : null;
  },
};

let looksEnabled = false;
let buildEnv: Record<string, string | undefined> = {};

export default defineConfig({
  plugins: [
    unusedSignIn,
    react(),
    {
      name: 'wmt-looks-flag',
      configResolved(config) {
        looksEnabled = config.env.VITE_LOOKS === 'true';
        buildEnv = { ...config.env, CSP_MODE: process.env.CSP_MODE };
      },
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => html.replace('__WMT_LOOKS_ON__', String(looksEnabled)),
      },
    },
    // ONE-RELEASE (Reviewer, #830 25 Dec 23:15): the commit goes into index.html, never into the JavaScript, so the same
    // source built from a new commit keeps every file's name (and phones keep what they have). src/lib/release.ts reads it.
    {
      name: 'wmt-release-meta',
      transformIndexHtml() {
        const release = (process.env.VITE_RELEASE ?? '').replace(/[^0-9a-zA-Z._-]/g, '');
        return release ? [{ tag: 'meta', attrs: { name: 'wmt-release', content: release }, injectTo: 'head' as const }] : [];
      },
    },
    // Cloudflare previews also send X-Robots-Tag. Keep the HTML itself explicitly
    // non-indexable for staging builds, never for the production build.
    {
      name: 'wmt-staging-noindex',
      transformIndexHtml() {
        return process.env.VITE_WMT_BUILD === 'staging'
          ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' as const }]
          : [];
      },
    },
    screenPreload(),
    cspPlugin(() => buildEnv),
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
        globIgnores: ['assets/404.html', 'og-image.png', 'splash/**', 'img/website/**', '**/*.map', '**/encoderWorker*'],
        navigateFallback: '/index.html',
        // A link to a real file (the .ics calendar invite, a PDF) must reach the file, not the app page.
        navigateFallbackDenylist: [/\/[^/?]+\.[a-z0-9]+$/i],
        // OFFLINE-2: the sky behind Today in Dawn and Dusk (6 to 17 KB) is kept once it's been shown. Not in the list above:
        // each phone needs only its own.
        ...(process.env.VITE_OFFLINE === 'true' && {
          runtimeCaching: [{ urlPattern: /\/img\/(?:theme\/|sign-in-)[^/]+\.webp$/, handler: 'StaleWhileRevalidate' as const, options: { cacheName: 'wmt-sky' } }],
        }),
        cleanupOutdatedCaches: true,
        // D-08: push and notification clicks (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // D-16: with injectRegister false the plugin no longer turns these on for autoUpdate, so a new
        // worker sat in "waiting" until every tab was closed. Take over at once; appUpdate.ts then offers Refresh.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  resolve: {
    alias: unusedSupabase.map((find) => ({ find, replacement: fileURLToPath(new URL('./src/lib/supabaseUnused.ts', import.meta.url)) })),
  },
  build: {
    target: 'es2022',
    // Vite 8's CSS minifier drops prefixes and writes newer syntax unless it's told which phones to keep working.
    cssTarget: ['es2022', 'safari15', 'ios15'],
    sourcemap: true,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'workers/**/*.test.ts', 'scripts/**/*.test.mjs'],
    setupFiles: ['src/test/setup.ts'],
  },
});
