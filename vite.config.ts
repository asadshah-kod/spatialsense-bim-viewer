import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

function sampleProxy() {
  return {
    target: 'https://storage.googleapis.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/samples\/kodifly/, '/spatialsense-kodifly/website-media'),
  };
}

export default defineConfig({
  plugins: [react()],
  // Kodifly's public sample bucket sends no CORS headers, so the browser can't fetch it
  // cross-origin. Proxy it same-origin in dev/preview (Range requests pass through).
  // Production: add a CORS rule to the bucket (see README) or serve samples via a CDN.
  server: { port: 5199, strictPort: true, proxy: { '/samples/kodifly': sampleProxy() } },
  preview: { port: 5199, strictPort: true, proxy: { '/samples/kodifly': sampleProxy() } },
  // Spark ships a ~5 MB ESM bundle with inlined WASM + worker sources; pre-bundling it is wasted work.
  optimizeDeps: { exclude: ['@sparkjsdev/spark'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
