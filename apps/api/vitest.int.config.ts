import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/** Integration tests: need the local Supabase stack (`npx supabase start`). */
export default defineConfig({
  test: {
    name: 'int',
    include: ['test/**/*.int.test.ts'],
    globalSetup: ['test/int.global-setup.ts'],
    globals: false,
    testTimeout: 20000,
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
