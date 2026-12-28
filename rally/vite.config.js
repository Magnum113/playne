import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { modelAssets } from './model-pack.mjs';

export default defineConfig({
  root: 'src',
  plugins: [modelAssets()],
  base: './',
  build: {
    target: 'es2022',
    outDir: resolve(import.meta.dirname, 'site'),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules\/three\// }],
        },
      },
    },
  },
});
