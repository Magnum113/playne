import { teams } from './teams.js';
import { vehicles } from '../vehicles.js';
import { LAP, EDGE, road, curve } from '../circuit.js';
import {
  tracks,
  point,
  pitOffset,
  pitProgress,
  barrier,
  outerBarrier,
  PIT_WALL_START,
  PIT_WALL_END,
} from './tracks.js';

export const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export const mix = (a, b, f) => a + (b - a) * f;
export const mod = (x, n) => x - Math.floor(x / n) * n;
export const ease = (x, a, b) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const angle = (x) => x - Math.round(x / (2 * Math.PI)) * 2 * Math.PI;
export const HZ = 60,
  DT = 1 / HZ;
export const port = {
  key: 'port',
  name: 'Порт Аврора',
  country: 'Городская трасса',
  length: LAP,
  width: EDGE * 2,
};
export const rounds = Object.fromEntries(tracks.map((t) => [t.key, t.laps]));
export const surfaces = ['dry', 'mixed', 'rain'];
export const weatherNames = ['Сухо', 'Переменно', 'Ливень'];
export const circuits = [port, ...tracks];
// Диапазоны, сцепление и ресурс — настройки игры, а не телеметрия команд.
// В коротком Гран-при срок службы комплектов тоже сжат.
export const compounds = {
  S: { name: 'Мягкие', color: '#ff425a', grip: 1.055, ideal: 96, life: 0.54, theta: 1.2 },
  M: { name: 'Средние', color: '#ffdc50', grip: 1, ideal: 101, life: 0.8, theta: 1 },
  H: { name: 'Жёсткие', color: '#f9faff', grip: 0.961, ideal: 108, life: 1.06, theta: 0.82 },
  I: { name: 'Промежуточные', color: '#36e599', grip: 0.9, ideal: 75, life: 0.68, theta: 1 },
  W: { name: 'Дождевые', color: '#459dff', grip: 0.8, ideal: 62, life: 0.85, theta: 0.95 },
};
export const types = Object.keys(compounds);
export const wetTyre = (t) => t === 'I' || t === 'W';
export const compoundFor = (water, dry = 'M') => (water > 0.66 ? 'W' : water > 0.2 ? 'I' : dry);
export const wetness = (weather, fraction) =>
  weather === 'rain'
    ? 0.91
    : weather === 'mixed'
      ? 0.53 * ease(fraction, 0.2, 0.43) * (1 - ease(fraction, 0.63, 0.88))
      : 0;
export const defaultTyre = (weather) => (weather === 'rain' ? 'W' : 'M');
export const sameClass = (a, b) => (a >= 11 ? b >= 11 : b < 11);
export const labelCar = (vehicle) =>
  vehicle >= 11 ? teams[vehicle - 11].name + ' ' + teams[vehicle - 11].car : vehicles[vehicle].name;
export const sample = (track, s, d = 0) => {
  if (track !== port) return point(track, s, d);
  const a = road(s, d);
  return { ...a, h: Math.round(a.angle * 1e8) / 1e8, grade: a.slope, curvature: curve(s) };
};
export function wall(track, s, side, pitOpen = true) {
  if (track === port) return EDGE + 0.56;
  if (side === track.pitSide) {
    const at = pitProgress(track, s);
    if ((pitOpen && at < PIT_WALL_START) || at >= PIT_WALL_END) return outerBarrier(track, s, side);
  }
  return barrier(track, s, side);
}
export const lane = (track, s) => (track === port ? 0 : pitOffset(track, s));
export const distanceLabel = (x) => (x / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 }) + ' км';
export const lapLabel = (x) =>
  x +
  ' ' +
  (x % 10 === 1 && x % 100 !== 11
    ? 'круг'
    : x % 10 > 1 && x % 10 < 5 && (x % 100 < 12 || x % 100 > 14)
      ? 'круга'
      : 'кругов');
export const clock = (seconds) => {
  if (!Number.isFinite(seconds)) return '—';
  const ms = Math.round(seconds * 1000),
    pad = (n) => String(n).padStart(2, '0');
  return (
    pad(Math.floor(ms / 60000)) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
};
export function settings(input = {}) {
  const formula = input.mode !== 'asphalt';
  const list = formula ? tracks : circuits;
  const track = list.find((t) => t.key === input.track) ?? tracks[0];
  const vehicle =
    Number.isInteger(input.vehicle) &&
    input.vehicle >= (formula ? 11 : 1) &&
    input.vehicle < 11 + teams.length
      ? input.vehicle
      : formula
        ? 11
        : 1;
  const laps = formula ? ([1, 3, 5, rounds[track.key]].includes(input.laps) ? input.laps : 3) : 2;
  const weather = formula && surfaces.includes(input.weather) ? input.weather : 'dry';
  return {
    mode: formula ? 'formula' : 'asphalt',
    track: track.key,
    vehicle,
    laps,
    weather,
    tyre: formula && types.includes(input.tyre) ? input.tyre : defaultTyre(weather),
    manual: input.manual === true,
    pro: input.pro === true,
  };
}
export function leaderboardKey(c) {
  return [c.mode, c.track, c.laps, c.weather, c.pro ? 'pro' : 'club', c.vehicle >= 11 ? 'single' : 'gt'].join(
    '-',
  );
}
