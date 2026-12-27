// Выполнить после formula26.py. Для .blend с упакованными ливреями запустить
// formula26.py повторно. Нужен Playwright с установленным Chromium или Chrome.
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const { chromium } = await import(process.argv[2] ? resolve(process.argv[2]) : 'playwright');
const root = resolve(import.meta.dirname, '../src');
const scenes = resolve(process.env.PLAYNE_SCENES ?? join(import.meta.dirname, 'scenes'));
const out = join(scenes, 'gp26-paint');
await mkdir(out, { recursive: true });
const server = await createServer({
  root,
  configFile: false,
  cacheDir: join(scenes, 'cache'),
  server: { host: '127.0.0.1', hmr: false, watch: null },
  plugins: [
    {
      name: 'formula26-atelier',
      configureServer(s) {
        s.middlewares.use('/atlas', (_, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(
            '<!doctype html><link rel="icon" href="data:,"><script type=module src="/entry-gp.js"></script>',
          );
        });
      },
      resolveId(id) {
        if (id === '/entry-gp.js') return id;
      },
      load(id) {
        if (id === '/entry-gp.js')
          return `
      import * as T from "three";
      import { loadCars,createCar } from "/gp/cars.js";
      import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
      import hdrUrl from "/assets/lagoon.hdr?url";
      import { livery,rubber } from "/gp/coats.js";
      import { teams } from "/gp/teams.js";
      await loadCars();
      const sky=await new HDRLoader().loadAsync(hdrUrl);
      Object.assign(window,{T,createCar,livery,rubber,teams,sky});
    `;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, headless: true });
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error));
  await page.goto(server.resolvedUrls.local[0] + 'atlas');
  await page.waitForFunction(() => window.teams);
  const portraits = process.env.PLAYNE_GP_PORTRAITS;
  const { webp, coats, photos } = await page.evaluate((renderPortraits) => {
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(-2.87, 2.87, 1.228, -1.228, 0.1, 24);
    sky.mapping = T.EquirectangularReflectionMapping;
    scene.environment = sky;
    scene.environmentIntensity = 0.29;
    const sun = new T.DirectionalLight(0xffefd7, 3.45);
    sun.position.set(-5, 9, 5);
    scene.add(sun, new T.HemisphereLight(0xe4ecff, 0xdac6c2, 2.15));
    const rim = new T.DirectionalLight(0xc9d2fa, 1.7);
    rim.position.set(6, 5, -4);
    scene.add(rim);
    camera.position.set(-6, 2.58, -3.15);
    camera.lookAt(0, 0.41, -0.09);
    renderer.setSize(1080, 462);
    const sheet = document.createElement('canvas');
    sheet.width = 360;
    sheet.height = 154 * teams.length;
    const ctx = sheet.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const photos = [];
    const card = document.createElement('canvas');
    card.width = 720;
    card.height = 308;
    const context = card.getContext('2d');
    context.imageSmoothingQuality = 'high';
    for (let i = 0; i < teams.length; i++) {
      const car = createCar(i);
      scene.add(car.root);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, 0, i * 154, 360, 154);
      if (renderPortraits) {
        context.clearRect(0, 0, 720, 308);
        context.drawImage(renderer.domElement, 0, 0, 720, 308);
        photos.push(card.toDataURL('image/png'));
      }
      car.dispose();
    }
    sky.dispose();
    renderer.dispose();
    const coats = teams.map((team, i) => livery(i, team.numbers[0], false).toDataURL());
    coats.push(rubber('M').toDataURL());
    return { webp: sheet.toDataURL('image/webp', 0.94), coats, photos };
  }, !!portraits);
  const image = (s) => Buffer.from(s.split(',')[1], 'base64');
  if (!webp.startsWith('data:image/webp')) throw new Error('В браузере нет кодека WebP');
  if (portraits) {
    const { default: sharp } = await import(process.argv[3] ? resolve(process.argv[3]) : 'sharp');
    await mkdir(portraits, { recursive: true });
    for (const [i, png] of photos.entries()) {
      await sharp(image(png))
        .png({ palette: true, colours: 256, dither: 0.4, compressionLevel: 9 })
        .toFile(join(portraits, 'gp' + i + '.png'));
    }
  }
  await writeFile(join(root, 'assets', 'gp26-cars.webp'), image(webp));
  await Promise.all(coats.map((s, i) => writeFile(join(out, i + '.png'), image(s))));
} finally {
  await browser?.close();
  await server.close();
}
