import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  worker: { format: 'es' as const },
  build: { target: 'es2022', outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 1500 },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'] },
} as any);
