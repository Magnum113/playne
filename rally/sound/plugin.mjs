import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const id = 'virtual:playne-engine-bank';

// Один и тот же звуковой банк для Vite, публикации и автономного HTML.
// Кэш адресован по исходникам, поэтому смена параметров всегда его обновляет.
export async function bank() {
  const hash = createHash('sha256');
  const files = [
    'generate.mjs',
    '../src/motors.js',
    ...readdirSync(join(root, 'engine'), { recursive: true })
      .sort()
      .filter((f) => f.endsWith('.js'))
      .map((f) => 'engine/' + f),
  ];
  for (const name of files) hash.update(readFileSync(resolve(root, name)));
  const dir = resolve(root, '../node_modules/.cache/playne');
  const path = join(dir, hash.digest('hex') + '.json');
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const { generate } = await import('./generate.mjs');
  const value = JSON.stringify(generate());
  mkdirSync(dir, { recursive: true });
  const temp = path + '.' + process.pid + '.tmp';
  writeFileSync(temp, value);
  renameSync(temp, path);
  return value;
}
export function engineBank() {
  return {
    name: 'playne-engine-bank',
    resolveId(s) {
      if (s === id) return '\0' + id;
    },
    async load(s) {
      if (s === '\0' + id) return 'export default ' + (await bank()) + ';';
    },
  };
}
