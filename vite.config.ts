import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from any subpath (GitHub Pages, itch.io).
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 6000,
    sourcemap: false,
  },
  server: { port: 5173, strictPort: false },
});
