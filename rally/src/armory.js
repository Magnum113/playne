// Все игровые величины заданы в шагах симуляции (120 Гц), метрах и единицах брони.
// Идентификаторы входят в записи заездов. Не менять их при обновлении витрины.
export const weapons = [
  {
    id: 0,
    name: 'АК-47',
    type: 'Автомат',
    text: 'Точная очередь',
    size: 36,
    refill: 18,
    interval: 14,
    damage: 9,
    speed: 210,
    range: 84,
  },
  {
    id: 1,
    name: 'Вулкан',
    type: 'Пулемёт',
    text: 'Плотный огонь',
    size: 80,
    refill: 40,
    interval: 6,
    damage: 5,
    speed: 184,
    range: 66,
  },
  {
    id: 2,
    name: 'Спарка',
    type: 'Парные автоматы',
    text: 'Два выстрела сразу',
    size: 48,
    refill: 24,
    interval: 17,
    damage: 8,
    speed: 168,
    range: 56,
  },
  {
    id: 3,
    name: 'Базука',
    type: 'Реактивное',
    text: 'Мощный прямой удар',
    size: 3,
    refill: 1,
    interval: 155,
    damage: 76,
    speed: 132,
    range: 92,
    blast: 5.6,
  },
  {
    id: 4,
    name: 'Ракетница',
    type: 'Ракеты',
    text: 'Быстрые пуски',
    size: 6,
    refill: 2,
    interval: 73,
    damage: 56,
    speed: 120,
    range: 98,
    blast: 4.2,
  },
  {
    id: 5,
    name: 'Гранатомёт',
    type: 'Навесное',
    text: 'Взрыв по площади',
    size: 4,
    refill: 2,
    interval: 128,
    damage: 62,
    speed: 78,
    range: 63,
    blast: 8.8,
    lob: true,
  },
];
export const defaultKit = [1, 4];
export const kitCode = ([gun, heavy]) => gun * 3 + (heavy - 3);
export const kitFromCode = (code) => [Math.floor(code / 3), 3 + (code % 3)];
export const validKit = (kit) =>
  Array.isArray(kit) &&
  kit.length === 2 &&
  [0, 1].every((i) => Number.isInteger(kit[i]) && kit[i] >= i * 3 && kit[i] < i * 3 + 3);

// Опоры следуют профилю крыши, на болиде крепятся за кокпитом.
export const mounts = [
  [1.5, -0.02],
  [1.23, 0.12],
  [1.39, 0.34],
  [1.28, 0.38],
  [1.17, 0.15],
  [1.31, 0.34],
  [1.18, 0.18],
  [1.2, 0.15],
  [1.26, 0.38],
  [1.34, 0.36],
  [1.22, 0.56],
];
export const slotX = (slot, vehicle) => (slot ? 1 : -1) * (vehicle === 10 ? 0.54 : 0.608);
export const weaponScale = [1.48, 1.56, 1.56, 1.68, 1.55, 1.77];
export const gunHeight = (slot) => (slot ? 0.56 : 0.48);
export const rebootTicks = 300;
export const protectionTicks = 300;
