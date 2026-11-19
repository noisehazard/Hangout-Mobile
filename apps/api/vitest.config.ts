import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/** Unit + e2e tests: no database needed. Integration tests (*.int.test.ts) run via `npm run test:int`. */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/*.int.test.ts'],
    globals: false,
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
