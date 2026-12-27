import { mod } from './spec.js';

// Straight Mode, adapted from the FIA 2026 circuit maps to the game's
// centre lines. Metres from the timing line: dry activation, low-grip
// activation (null = dry only), closure before the next braking zone.
// An end below the start crosses the lap line. Port is a fictional course.
const points = {
  monza: [
    [5200, 5270, 545],
    [1400, 1440, 1745],
    [2740, 2800, 3550],
    [3960, 4010, 4730],
  ],
  spa: [
    [6860, 6960, 165],
    [385, 440, 840],
    [1195, 1495, 2200],
    [5200, 5250, 5980],
    [6160, 6190, 6505],
  ],
  silverstone: [
    [5710, 5760, 225],
    [1170, 1230, 1740],
    [2425, null, 2875],
    [4130, 4190, 4800],
  ],
  spielberg: [
    [3990, 4040, 245],
    [440, 500, 1180],
    [1360, 1430, 2000],
    [3200, 3250, 3590],
  ],
  suzuka: [
    [5510, 5610, 385],
    [3860, 3930, 4680],
  ],
  interlagos: [
    [3685, 3930, 225],
    [710, 760, 1310],
  ],
  austin: [
    [5160, 5220, 245],
    [2380, 2450, 3370],
  ],
  melbourne: [
    [4830, 4880, 260],
    [520, 545, 980],
    [1510, 1550, 1745],
    [2255, null, 3190],
    [3475, null, 4010],
  ],
  shanghai: [
    [5145, 5195, 340],
    [970, 1010, 1365],
    [2640, 2680, 2950],
    [3470, 3540, 4570],
  ],
  miami: [
    [5240, 5310, 165],
    [1790, null, 2910],
    [3530, 3590, 4670],
  ],
  montreal: [
    [4080, 4140, 235],
    [1460, 1520, 2025],
    [2220, null, 2690],
    [2945, 3035, 3900],
  ],
  monaco: [],
  barcelona: [
    [4320, 4360, 630],
    [1260, 1300, 1540],
    [2105, 2105, 2360],
    [2865, 2915, 3280],
  ],
  hungaroring: [
    [3945, 4005, 275],
    [495, 565, 770],
    [1110, 1140, 1470],
    [2920, 2950, 3180],
  ],
  zandvoort: [
    [3850, 3910, 230],
    [2520, 2590, 2950],
  ],
  madrid: [
    [5095, 5125, 120],
    [450, 500, 1130],
  ],
  baku: [
    [4690, 5000, 155],
    [710, 760, 1380],
  ],
  sepang: [
    [4940, 4960, 255],
    [910, 950, 1220],
    [2460, 2490, 2800],
    [4000, 4015, 4760],
  ],
  singapore: [
    [4710, 4770, 220],
    [925, null, 1595],
    [2155, 2205, 2455],
    [3050, 3100, 3400],
    [3780, 3800, 4140],
  ],
  mexico: [
    [3900, 3980, 760],
    [1145, 1225, 1615],
    [2800, 2880, 3220],
  ],
  vegas: [
    [5225, 5275, 90],
    [625, 675, 1370],
    [3220, 3260, 4950],
  ],
  lusail: [
    [4800, 4860, 410],
    [1125, 1185, 1380],
    [2980, null, 3440],
    [4330, 4370, 4630],
  ],
  yasmarina: [
    [5065, 5085, 195],
    [930, null, 1260],
    [1440, 1490, 2425],
    [2850, 2910, 3440],
  ],
  port: [[1400, null, 1590]],
};

const zones = new WeakMap();
export const lowGrip = (water) => water >= 0.2;
export function straightZones(track, water = 0) {
  let profiles = zones.get(track);
  if (!profiles) {
    profiles = [0, 1].map((grip) =>
      points[track.key]
        .filter((z) => z[grip] != null)
        .map((z) => ({
          start: z[grip],
          length: mod(z[2] - z[grip], track.length),
        })),
    );
    zones.set(track, profiles);
  }
  return profiles[+lowGrip(water)];
}
export function zoneAt(track, s, water) {
  for (const zone of straightZones(track, water))
    if (mod(s - zone.start, track.length) < zone.length) return zone;
  return null;
}
export function wingBlock(r, c) {
  if (r.sc) return 'SC';
  if (r.time < r.yellow) return 'Флаг';
  if (c.pitting || c.dnf || c.finish) return 'Боксы';
  if (c.front >= 0.72 || c.rear >= 0.72) return 'Урон';
  if (c.water >= 0.76) return 'Ливень';
  if (c.v < 0 || Math.abs(c.d) > r.track.width / 2 + 0.35 || Math.abs(c.yaw) > 0.24) return 'Вне трассы';
  return '';
}
// Brake and gas are the effective pedal positions (including the Club aid).
// A held or early Shift must not silently arm the next zone.
export function wings(r, c, toggle, automatic = false) {
  if (!c.single || c.brake > 0 || c.gas < 0.4 || wingBlock(r, c) || !zoneAt(r.track, c.s, c.water))
    c.drs = false;
  else if (automatic) c.drs = !c.recorded || c.recordedWings;
  else if (toggle) c.drs = !c.drs;
  return c.drs;
}
export function wingInfo(r) {
  const { track: t, me: c } = r;
  const list = straightZones(t, c.water);
  if (!list.length) return { state: 'none', label: 'Нет зон', metres: 0 };
  const problem = wingBlock(r, c);
  if (problem) return { state: 'blocked', label: problem, metres: 0 };
  const zone = zoneAt(t, c.s, c.water);
  if (!zone) {
    let next = t.length;
    for (const z of list) next = Math.min(next, mod(z.start - c.s, t.length));
    return { state: 'next', label: 'До зоны', metres: Math.ceil(next) };
  }
  const metres = Math.ceil(zone.length - mod(c.s - zone.start, t.length));
  if (c.brake || c.gas < 0.4) return { state: 'idle', label: c.brake ? 'Тормоз' : 'Дайте газ', metres };
  return c.drs
    ? { state: 'open', label: lowGrip(c.water) ? 'Переднее' : 'Открыто', metres }
    : { state: 'ready', label: 'Доступно', metres };
}
