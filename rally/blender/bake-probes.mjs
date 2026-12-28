// Run from rally with Chrome and Playwright installed for baking only.
//   node blender/bake-probes.mjs [port snow monza ...]
import { createServer } from 'vite';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { tracks } from '../src/gp/tracks.js';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const out = process.env.PROBE_OUTPUT || join(root, 'src/assets');
const routes = ['port', 'snow', ...tracks.map((t) => t.key)];
const keys = process.argv.length > 2 ? process.argv.slice(2) : routes;
for (const key of keys)
  if (!routes.includes(key) && !['Crown', 'Needles', 'Spruce'].includes(key)) throw Error(key);
await mkdir(out, { recursive: true });
const cacheDir = await mkdtemp(join(tmpdir(), 'playne-bake-'));
const server = await createServer({
  root,
  cacheDir,
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  optimizeDeps: { entries: ['blender/probe-page.js'] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  for (const key of keys) {
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.route('**/bake', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas>' }),
    );
    await page.goto(server.resolvedUrls.local[0] + 'bake');
    const start = Date.now();
    const { image, count } = await page.evaluate(
      async (key) => (await import('/blender/probe-page.js')).bake(key),
      key,
    );
    if (errors.length) throw Error(errors.join('\n'));
    const bytes = Buffer.from(image.split(',')[1], 'base64');
    if (!image.startsWith('data:image/webp') || bytes.length < 3000) throw Error('Empty panorama ' + key);
    const asset = routes.includes(key) ? 'light-' + key : 'stand-' + key.toLowerCase();
    await writeFile(join(out, asset + '.webp'), bytes);
    console.log(key, count, bytes.length, (Date.now() - start) / 1000);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
