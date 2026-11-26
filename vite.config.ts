import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: { port: 5200, strictPort: true },
  preview: { port: 5200, strictPort: true },
  // the IFC converter worker imports @thatopen/fragments (and web-ifc): bundle it as a module
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
