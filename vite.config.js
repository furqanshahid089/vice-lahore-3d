import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Serve the small dependency graph directly in development. This also avoids
  // optimizer access errors in restricted Windows workspaces.
  optimizeDeps: { noDiscovery: true, include: [] },
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
});
