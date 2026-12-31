// The formatted text editor is a page of its own, with an address and a policy of its own.
import { defineConfig } from 'vite';
export default defineConfig({ root: 'editor', base: './', build: { outDir: '../dist-editor', emptyOutDir: true, chunkSizeWarningLimit: 1500 } });
