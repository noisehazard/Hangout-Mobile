import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/contact.ts', 'src/legal.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  clean: true,
  target: 'es2020',
  outExtension: ({ format }) => ({ js: format === 'esm' ? '.mjs' : '.js' }),
});
