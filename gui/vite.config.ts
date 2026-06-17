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
  },
  build: {
    target: 'es2021',
    minify: false,
    sourcemap: true,
  },
});
