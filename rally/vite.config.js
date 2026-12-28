import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { modelAssets } from './model-pack.mjs';

// Keep the three entry tracks independent. Pair small and large maps so
// only one extra compressed map travels with a circuit, never the whole set.
const panoramaGroups = [
  'baku|monaco',
  'vegas|interlagos',
  'spa|spielberg',
  'silverstone|hungaroring',
  'miami|zandvoort',
  'suzuka|montreal',
  'madrid|mexico',
  'shanghai|barcelona',
  'sepang|yasmarina',
  'austin|lusail',
  'melbourne|singapore',
].map((keys, index) => ({
  name: 'panoramas-' + index,
  test: new RegExp('/assets/light-(' + keys + ')\\.webp'),
}));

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
          groups: [
            { name: 'three', test: /node_modules\/three\// },
            {
              name: 'course-data',
              includeDependenciesRecursively: false,
              test: /\/src\/(battle-course|gp\/(tracks|spec|pickers|pit|teams|venues|routes))\.js(on)?$/,
            },
            {
              name: 'venue',
              includeDependenciesRecursively: false,
              test: /\/src\/(battle-venue|gp\/(scenery|signs|districts|detail|paving|surface|landmarks))\.js(on)?$/,
            },
            ...panoramaGroups,
          ],
        },
      },
    },
  },
});
