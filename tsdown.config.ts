import { defineConfig } from 'tsdown'

// Host code runs under Node inside GenAI Platform; shared platform packages stay external so host singletons are reused.
export default defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outDir: 'lib',
  dts: true,
  clean: true,
  // Keep .js / .d.ts names; package.json exports point at them.
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
  external: [/^@deepseek-ai\//, /^node:/],
})
