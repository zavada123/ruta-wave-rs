import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import tauriConfig from './src-tauri/tauri.conf.json' with { type: 'json' };

// The same content policy the app runs under, so a preview breaks where the app would.
const contentPolicy = Object.entries(tauriConfig.app.security.csp)
  .map(([directive, sources]) => `${directive} ${sources}`)
  .join('; ');

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] },
  },
  preview: { headers: { 'Content-Security-Policy': contentPolicy } },
  build: {
    target: 'es2024',
    // Keeps every asset a file of its own, so the page's content policy needs no `data:` source.
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'happy-dom',
    // Wide enough for the sidebar to stay open.
    environmentOptions: { happyDOM: { width: 1280, height: 800 } },
    include: ['src/**/*.test.{ts,tsx}', 'player/**/*.test.ts'],
    restoreMocks: true,
  },
});
