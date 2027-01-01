import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  worker: { format: 'es' as const },
  build: { target: 'es2022', outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 1500 },
  // The screen of a virtual machine comes as a part that waits at its top, which the development server has to allow too.
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'] },
} as any);
