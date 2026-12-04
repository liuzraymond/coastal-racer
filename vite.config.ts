import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build works from any folder (such as a GitHub Pages project site).
  base: './',
  // The physics engine ships as one large WebAssembly blob; that is expected.
  build: { chunkSizeWarningLimit: 6000 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
