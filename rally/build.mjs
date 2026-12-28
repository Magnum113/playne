import { build } from 'vite';
import { modelAssets } from './model-pack.mjs';
import { resolve } from 'node:path';
import { readFile, writeFile, readdir } from 'node:fs/promises';

const licenses = (await readdir('src/assets')).filter((n) => n.endsWith('LICENSE.txt'));
const credits = (
  await Promise.all(
    licenses.map(async (name) => name + '\n' + (await readFile('src/assets/' + name, 'utf8'))),
  )
).join('\n');
if (!process.argv.includes('--offline')) {
  const playne = process.argv.includes('--playne');
  if (playne) process.env.VITE_PLAYNE_RACE = '1';
  const outDir = resolve(import.meta.dirname, playne ? '../dist/race' : 'site');
  // The integrated Vite build clears dist/race. Include the same card media
  // served by the main site's development server, only for the Playne build.
  await build({
    ...(playne ? { publicDir: resolve(import.meta.dirname, '../public/race') } : {}),
    build: { outDir },
  });
  await writeFile(resolve(outDir, 'LICENSES.txt'), credits);
  if (playne) {
    // Match ops/naglaz/naglaz-deploy.sh before uploading a release.
    const assets = await readdir(resolve(outDir, 'assets'));
    const extra = assets.find((name) => !/^[\w-]+-[\w-]{8}\.(js|css|glb|hdr|webp|png|woff2)$/.test(name));
    if (extra) throw Error('Формат файла не поддерживается на Playne — ' + extra);
    if (assets.length > 96) throw Error(`У гонок ${assets.length} файлов. На Playne доступно до 96.`);
    const entry = resolve(outDir, 'index.html');
    const page = await readFile(entry, 'utf8');
    await writeFile(
      entry,
      page.replace(
        '</head>',
        `<link rel="canonical" href="https://playne.ru/race/" />
    <meta property="og:url" content="https://playne.ru/race/" />
    <meta property="og:title" content="Гонки — Формула 1, асфальт и снежное ралли | Playne" />
    <meta property="og:description" content="Выберите болид и трассу. Гран-при на 23 автодромах, городская гонка в Порту Аврора или ралли на Северном перевале. Соревнуйтесь с призраками лучших пилотов." />
    <meta property="og:site_name" content="Playne" />
  </head>`,
      ),
    );
  }
}
if (!process.argv.includes('--site')) {
  // С теми же исходниками собираем автономную копию для file://.
  const result = await build({
    configFile: false,
    plugins: [modelAssets(true)],
    root: 'src',
    base: './',
    logLevel: 'warn',
    build: {
      target: 'es2022',
      write: false,
      assetsInlineLimit: () => true,
      modulePreload: false,
      cssCodeSplit: false,
      chunkSizeWarningLimit: 20000,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const files = result.output;
  const js = files.find((f) => f.type === 'chunk').code;
  const css = files.find((f) => f.fileName.endsWith('.css')).source;
  const page = files.find((f) => f.fileName === 'index.html').source;
  const html = page
    .replace(
      /<script type="module"[^>]+><\/script>/,
      () => '<script type="module">' + js.replace(/<\/script/gi, '<\\/script') + '</script>',
    )
    .replace(/<link rel="stylesheet"[^>]+>/, () => '<style>' + css + '</style>')
    .replace('</body>', () => '<!--\n' + credits + '\n--></body>');
  if (files.length !== 3 || !html.includes('<style>') || !html.includes('<script type="module">'))
    throw Error('Проверьте состав автономной сборки');
  await writeFile('index.html', html);
}
