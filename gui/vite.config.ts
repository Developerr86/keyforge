import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite config tuned for Tauri: fixed dev port, no screen-clearing (so Rust logs
// stay visible), and a build target the WebView2/WebKit runtimes support.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Don't let Vite's file watcher follow the Rust build dir — watching
    // target/ races Cargo's writes and crashes the dev server (EBUSY) on Windows.
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2021',
    minify: false,
    sourcemap: true,
  },
});
