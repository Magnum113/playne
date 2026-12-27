import { readFileSync, readdirSync } from 'node:fs';

const dir = 'server/assets/race/';
export const raceAssets = JSON.stringify(
  Object.fromEntries(
    readdirSync(dir)
      .filter((name) => /\.(png|ttf)$/.test(name))
      .map((name) => [name, readFileSync(dir + name).toString('base64')]),
  ),
);
export const raceCredits = ['unbounded', 'garage', 'gp-cars']
  .map((name) => readFileSync(`rally/src/assets/${name}-LICENSE.txt`, 'utf8'))
  .join('\n');
