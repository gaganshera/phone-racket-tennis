import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// `--mode online` builds the version for the internet, which has a page that turns a phone into the racket.
export default defineConfig(({ mode }) => ({
  root: 'web',
  build: {
    outDir: mode === 'online' ? '../dist-online' : '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1000,
    ...(mode === 'online' ? { rollupOptions: { input: ['index.html', 'racket.html'].map((page) => resolve(import.meta.dirname, 'web', page)) } } : {}),
  },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
}));
