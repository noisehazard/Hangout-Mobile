import { createRequire } from 'node:module';
import path from 'node:path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      // Tests run outside React Server Components, where the real module throws on import; Next maps it the same way.
      'server-only': path.join(path.dirname(createRequire(__filename).resolve('server-only')), 'empty.js'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    restoreMocks: true,
  },
});
