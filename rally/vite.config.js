import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { engineBank } from './sound/plugin.mjs';

export default defineConfig({
  root: 'src',
  plugins: [engineBank()],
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
          groups: [
            { name: 'three', test: /node_modules\/three\// },
            { name: 'motors', test: /playne-engine-bank/ },
          ],
        },
      },
    },
  },
});
