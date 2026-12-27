import { recordingTicks, reader, MAX_TICKS, recordedKit } from './recording.js';
export { MAX_TICKS, MAX_RECORDING, recordingTicks, validRecording, encodeInput } from './recording.js';
import { HZ, Race } from './race.js';
import { CityRace } from './city-race.js';
import { BattleRace } from './battle.js';
import { battleCircuits, byVersion } from './battle-routes.js';
export { battleCircuits, byCircuit, byVersion } from './battle-routes.js';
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
// Независимая ветка физики боя. 9 и следующие свободны для обычных гонок.
export const SNOW_BATTLE = 101;
export const CITY_BATTLE = 102;
export const isBattle = (v) => v === SNOW_BATTLE || v === CITY_BATTLE || !!byVersion(v);
export const versions = [
  VERSION,
  CITY_VERSION,
  SNOW_MANUAL,
  CITY_MANUAL,
  SNOW_SUSPENSION,
  CITY_SUSPENSION,
  SNOW_CONTACT,
  CITY_CONTACT,
  SNOW_BATTLE,
  CITY_BATTLE,
  ...battleCircuits.map(c => c.version),
];
export const editions = (version) =>
  isBattle(version) ? [version] : versions.filter((v) => !isBattle(v) && v <= version && v % 2 === version % 2);
export const legacy = (version) =>
  byVersion(version) ? CITY_VERSION : versions.includes(version) ? (version % 2 ? VERSION : CITY_VERSION) : version;
export { HZ };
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

// Сервер рассчитывает весь заезд, включая соперников и столкновения.
// Каждые несколько миллисекунд освобождаем цикл событий для других запросов.
export async function verifyRun(recording, yieldThread, version = VERSION, vehicle = 0, rivals = []) {
  const ticks = recordingTicks(recording);
  if (!ticks || !validSetup(version, vehicle)) return null;
  if (version < SNOW_CONTACT && (recording[0] === '!' || rivals.length)) return null;
  if (recording.startsWith('!B') !== isBattle(version) || (isBattle(version) && rivals.length)) return null;
  const read = reader(recording);
  const venue = byVersion(version);
  const circuit = venue ? (await import('./battle-course.js')).battleCourse(venue.key) : undefined;
  const race = isBattle(version)
    ? new BattleRace(version !== SNOW_BATTLE, vehicle, {
        circuit,
        manual: recording[2] === 'M',
        kit: recordedKit(recording),
      })
    : version === VERSION
      ? new Race(vehicle)
      : version === CITY_VERSION
        ? new CityRace(vehicle)
        : new ManualRace(
            legacy(version) === CITY_VERSION,
            vehicle,
            version >= SNOW_CONTACT ? 'contact' : version >= SNOW_SUSPENSION ? 'suspension' : 'manual',
            { manual: recording.startsWith('!M'), rivals },
          );
  const fields = frameFields(version);
  const data = new Float32Array((Math.ceil(ticks / INTERVAL) + 1) * (fields.length + 1));
  let index = 0;
  function save(car, bits) {
    for (const k of fields) data[index++] = car[k];
    data[index++] = bits & 31;
  }
  save(race.cars[0], 0);
  for (let i = 0; i < ticks; i++) {
    const input = read(i);
    const bits = input.bits;
    if (input.recover) race.recover();
    race.tick(input);
    if (race.done) {
      // Допускаем расхождение в один шаг при округлении в разных движках JS.
      if (ticks - race.frame > 1 || !Number.isFinite(race.time)) return null;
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
  return interpolate(data, ms, version, frameFields(version));
}

// У соперников подвеска, повреждения и колёса рассчитываются заново.
// Передаём только нужные для движения поля проверенной сервером записи.
const lineFields = ['x', 'z', 's', 'd', 'h', 'v', 'st', 'skid'];
const lineOffsets = [...lineFields.map((k) => SUSPENSION_FIELDS.indexOf(k)), SUSPENSION_FIELDS.length];
export function raceLine(frames) {
  const stride = SUSPENSION_FIELDS.length + 1;
  if (frames.length % stride) throw Error('Неверные данные заезда');
  const line = new Float32Array((frames.length / stride) * lineOffsets.length);
  let at = 0;
  for (let i = 0; i < frames.length; i += stride) for (const k of lineOffsets) line[at++] = frames[i + k];
  return line;
}
export function rivalTrack(data, ms, version) {
  if (version !== CITY_CONTACT && version !== SNOW_CONTACT) throw Error('Трасса изменилась');
  return interpolate(data, ms, version, lineFields);
}
function interpolate(data, ms, version, fields) {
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
