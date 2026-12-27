import { HZ, Race } from './race.js';
import { CityRace } from './city-race.js';
import { ManualRace } from './manual.js';
import { vehicles } from './vehicles.js';
import { panels } from './panels.js';

// Версия общая для физики, трассы, кодировки кнопок и формата повтора.
export const VERSION = 1;
export const CITY_VERSION = 2;
// Сохранённые заезды с подруливанием не участвуют в новых рейтингах.
export const SNOW_MANUAL = 3;
export const CITY_MANUAL = 4;
export const SNOW_SUSPENSION = 5;
export const CITY_SUSPENSION = 6;
export const SNOW_CONTACT = 7;
export const CITY_CONTACT = 8;
export const versions = [
  VERSION,
  CITY_VERSION,
  SNOW_MANUAL,
  CITY_MANUAL,
  SNOW_SUSPENSION,
  CITY_SUSPENSION,
  SNOW_CONTACT,
  CITY_CONTACT,
];
export const editions = (version) => versions.filter((v) => v <= version && v % 2 === version % 2);
export const legacy = (version) =>
  versions.includes(version) ? (version % 2 ? VERSION : CITY_VERSION) : version;
export { HZ };
export const MAX_TICKS = HZ * 300;
const BUTTONS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const INTERVAL = HZ / 20;
const FIELDS = ['x', 'y', 'z', 'h', 'p', 'q', 'gy', 'st', 'dist', 'v'];
const CITY_FIELDS = [...FIELDS, 's', 'd', 'damage', 'brake'];
const MANUAL_FIELDS = [...CITY_FIELDS, 'rollFL', 'rollFR', 'rollRL', 'rollRR', 'sl', 'skid'];
const SUSPENSION_FIELDS = [...MANUAL_FIELDS, 'travelFL', 'travelFR', 'travelRL', 'travelRR', ...panels];
const frameFields = (version) =>
  version === VERSION
    ? FIELDS
    : version === CITY_VERSION
      ? CITY_FIELDS
      : version >= SNOW_SUSPENSION
        ? SUSPENSION_FIELDS
        : MANUAL_FIELDS;

export function validSetup(version, vehicle) {
  return (
    versions.includes(version) &&
    Number.isInteger(vehicle) &&
    vehicle >= (legacy(version) === CITY_VERSION ? 1 : 0) &&
    vehicle < vehicles.length
  );
}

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
export async function verifyRun(recording, yieldThread, version = VERSION, vehicle = 0) {
  if (!validRecording(recording) || !validSetup(version, vehicle)) return null;
  const race =
    version === VERSION
      ? new Race(vehicle)
      : version === CITY_VERSION
        ? new CityRace(vehicle)
        : new ManualRace(
            legacy(version) === CITY_VERSION,
            vehicle,
            version >= SNOW_CONTACT ? 'contact' : version >= SNOW_SUSPENSION ? 'suspension' : 'manual',
          );
  const fields = frameFields(version);
  const data = new Float32Array((Math.ceil(recording.length / INTERVAL) + 1) * (fields.length + 1));
  let index = 0;
  function save(car, bits) {
    for (const k of fields) data[index++] = car[k];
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
export function ghostTrack(data, ms, version = VERSION) {
  const fields = frameFields(version);
  const stride = fields.length + 1;
  const end = ms / 1000;
  const last = data.length / stride - 1;
  if (
    !versions.includes(version) ||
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
    const offset = i * stride;
    const point = { finished: time >= end };
    for (let k = 0; k < fields.length; k++) {
      const a = data[offset + k],
        b = data[offset + stride + k];
      point[fields[k]] = a + (b - a) * mix;
    }
    point.buttons = data[offset + (mix >= 0.5 ? stride : 0) + stride - 1];
    return point;
  };
}
