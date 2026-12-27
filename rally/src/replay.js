import { HZ, Race } from './race.js';

// Версия общая для физики, трассы, кодировки кнопок и формата повтора.
export const VERSION = 1;
export { HZ };
export const MAX_TICKS = HZ * 300;
const BUTTONS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const INTERVAL = HZ / 20;
const FIELDS = ['x', 'y', 'z', 'h', 'p', 'q', 'gy', 'st', 'dist', 'v'];
const STRIDE = FIELDS.length + 1;

export function encodeInput(input, recover = false) {
  return BUTTONS[
    (input.gas ? 1 : 0) |
      (input.brake ? 2 : 0) |
      (input.left ? 4 : 0) |
      (input.right ? 8 : 0) |
      (input.hand ? 16 : 0) |
      (recover ? 32 : 0)
  ];
}

export function validRecording(recording) {
  return (
    typeof recording === 'string' &&
    recording.length >= 30 * HZ &&
    recording.length <= MAX_TICKS &&
    /^[a-zA-Z0-9_-]+$/.test(recording)
  );
}

// Сервер рассчитывает весь заезд, включая соперников и столкновения.
// Каждые несколько миллисекунд освобождаем цикл событий для других запросов.
export async function verifyRun(recording, yieldThread) {
  if (!validRecording(recording)) return null;
  const race = new Race();
  const data = new Float32Array((Math.ceil(recording.length / INTERVAL) + 1) * STRIDE);
  let index = 0;
  function save(car, bits) {
    for (const k of FIELDS) data[index++] = car[k];
    data[index++] = bits & 31;
  }
  save(race.cars[0], 0);
  for (let i = 0; i < recording.length; i++) {
    const bits = BUTTONS.indexOf(recording[i]);
    if (bits & 32) race.recover();
    race.tick({
      gas: !!(bits & 1),
      brake: !!(bits & 2),
      left: !!(bits & 4),
      right: !!(bits & 8),
      hand: !!(bits & 16),
    });
    if (race.done) {
      // Допускаем расхождение в один шаг при округлении в разных движках JS.
      if (recording.length - race.frame > 1 || !Number.isFinite(race.time)) return null;
      save(race.sample(0, race.time), bits);
      return {
        ms: Math.round(race.time * 1000),
        place: race.place,
        peak: Math.round(race.topSpeed * 3.6),
        frames: data.subarray(0, index),
      };
    }
    if (race.frame % INTERVAL === 0) save(race.cars[0], bits);
    if (race.frame % 120 === 0) await yieldThread();
  }
  return null;
}

// На клиенте воспроизводим только координаты, проверенные сервером.
// Частота монитора и паузы не влияют на положение машины.
export function ghostTrack(data, ms) {
  const end = ms / 1000;
  const last = data.length / STRIDE - 1;
  if (
    !Number.isInteger(ms) ||
    ms < 30000 ||
    ms > (MAX_TICKS * 1000) / HZ ||
    !Number.isInteger(last) ||
    Math.abs(last - Math.ceil((end * HZ) / INTERVAL)) > 1 ||
    !data.every(Number.isFinite)
  )
    throw new Error('Повреждён повтор');
  return (time) => {
    const t = Math.max(0, Math.min(time, end));
    const i = Math.min(Math.floor((t * HZ) / INTERVAL), last - 1);
    const start = (i * INTERVAL) / HZ;
    const stop = i === last - 1 ? end : ((i + 1) * INTERVAL) / HZ;
    const mix = t >= end ? 1 : (t - start) / (stop - start);
    const offset = i * STRIDE;
    const point = { finished: time >= end };
    for (let k = 0; k < FIELDS.length; k++) {
      const a = data[offset + k],
        b = data[offset + STRIDE + k];
      point[FIELDS[k]] = a + (b - a) * mix;
    }
    point.buttons = data[offset + (mix >= 0.5 ? STRIDE : 0) + STRIDE - 1];
    return point;
  };
}
