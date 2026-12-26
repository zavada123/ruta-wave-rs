import { defineConfig } from 'vite';

// The player page's script: one file that runs by itself, committed so that the Rust side
// builds without the JavaScript tools.
export default defineConfig({
  publicDir: false,
  build: {
    target: 'es2024',
    outDir: 'src-tauri/player',
    emptyOutDir: true,
    minify: false,
    lib: {
      entry: 'player/main.ts',
      formats: ['iife'],
      name: 'rwPlayer',
      fileName: () => 'bridge.js',
    },
  },
});
