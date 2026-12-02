import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// PostHog via same-origin /ingest (mirrors vercel.json), only used with VITE_POSTHOG_DEV=1.
const ingestProxy = {
  '/ingest/static': { target: 'https://us-assets.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/ingest/, '') },
  '/ingest/array': { target: 'https://us-assets.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/ingest/, '') },
  '/ingest': { target: 'https://us.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/ingest/, '') },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5200, strictPort: true, proxy: ingestProxy },
  preview: { port: 5200, strictPort: true, proxy: ingestProxy },
  // the IFC converter worker imports @thatopen/fragments (and web-ifc): bundle it as a module
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
