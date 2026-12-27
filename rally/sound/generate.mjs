// Синтезируем при сборке, мобильный браузер смешивает только кольцевые дорожки.
// Сторонний DSP и его лицензия находятся в ./engine, ревизия указана в LICENSES.txt.
import { EngineDSP, STEMS } from './engine/engine-worklet.js';
import { layoutParams, presetParams } from './engine/presets.js';
import { motors, sampleRate as rate } from '../src/motors.js';

// Исходная акустика, компоновка, диаметр и ход поршня, длина первичной и
// общей трубы, доля механического звука, раскат, яркость выхлопа.
const tunes = {
  rally: ['honda-s2000', 'I4', 86, 86, 0.65, 1.56, 0.22, 0.67, 0.32],
  ferrari: ['ferrari-458', 'V8flat', 94, 81, 1.07, 1.87, 0.12, 0.65, 0.84],
  bmw: ['nissan-skyline-r34', 'I6', 87, 91, 0.79, 2.77, 0.23, 0.7, 0.63],
  mercedes: ['ford-mustang-gt', 'V8cross', 83, 92, 0.49, 2.49, 0.08, 0.77, 0.24],
  lamborghini: ['lexus-lfa', 'V10', 84, 93, 0.84, 1.48, 0.15, 0.63, 0.89],
  porsche: ['porsche-911-gt3', 'B6', 91, 76, 0.54, 1.31, 0.18, 0.7, 0.49],
  mclaren: ['ferrari-458', 'V8flat', 93, 70, 0.43, 1.16, 0.19, 0.81, 0.74],
  audi: ['lexus-lfa', 'V10', 84, 93, 0.51, 0.91, 0.26, 0.88, 0.98],
  viper: ['lexus-lfa', 'V10', 103, 101, 0.94, 1.98, 0.1, 0.9, 0.16],
  nissan: ['nissan-skyline-r34', 'I6', 86, 74, 0.6, 2.55, 0.12, 0.68, 0.56],
  formula: ['lexus-lfa', 'V10', 98, 40, 0.38, 0.65, 0.29, 0.93, 1],
};
function settings(spec) {
  const { key, idle, redline, turbo, brightness } = spec;
  const [preset, layout, bore, stroke, primary, pipe, mechanical, punch, scream] = tunes[key];
  const p = {
    ...presetParams(preset),
    ...layoutParams(layout),
    'engine.layout': layout,
    'engine.idle': idle,
    'engine.redline': redline,
    'engine.limiter': redline + 175,
    'engine.bore': bore,
    'engine.stroke': stroke,
    'engine.mechanical': mechanical,
    'engine.punch': punch,
    'engine.cylLevels': '',
    'engine.idleWobble': 6,
    'engine.basePitch': 45 + 62 * brightness,
    'engine.headerSpread': (1 - brightness) * 0.48,
    'engine.heat': 12 + brightness * 6,
    'engine.vtecRPM': 0,
    'exhaust.primaryLen': primary,
    'exhaust.pipeLen': pipe,
    'exhaust.scream': scream,
    'exhaust.muffler': 0.5 * (1 - brightness),
    'exhaust.straight': brightness > 0.9,
    'turbo.enabled': turbo > 0,
    'turbo.twin': turbo > 0 && key !== 'rally',
    'turbo.level': turbo * 0.54,
    'supercharger.enabled': false,
    'mix.transmission': -12,
    'mix.chassis': -60,
  };
  if (key === 'bmw')
    Object.assign(p, { 'exhaust.resonatorGain': 4, 'exhaust.resonatorFreq': 420, 'mix.intake': 1 });
  if (key === 'mercedes')
    Object.assign(p, {
      'exhaust.profile': '',
      'exhaust.orderMix': 0,
      'exhaust.cross': 'h',
      'mix.exhaust': 2,
    });
  if (key === 'mclaren')
    Object.assign(p, { 'exhaust.profile': '', 'exhaust.orderMix': 0, 'exhaust.mufflerType': 'none' });
  if (key === 'viper')
    Object.assign(p, {
      'engine.intervals': '54,90,54,90,54,90,54,90,54,90',
      'exhaust.merge': false,
      'exhaust.cross': 'none',
      'exhaust.bankDelay': 1.4,
      'mix.exhaust': 3,
    });
  if (key === 'formula')
    Object.assign(p, {
      'engine.idleRough': 0.8,
      'exhaust.mufflerType': 'none',
      'exhaust.noise': 0.34,
      'mix.intake': 0,
      'engine.harmonics': 0.86,
    });
  return p;
}
const block = 128;
function loop(params, rpm, load, duration, seed) {
  // Длина кратна четырёхтактному циклу. Одинаковая фаза на стыке и
  // косинусное окно убирают щелчок, в том числе при медленном разгоне.
  const cycle = (rate * 120) / rpm;
  const count = Math.round(Math.max(3, Math.round((duration * rate) / cycle)) * cycle);
  const fade = Math.min(Math.round(rate * 0.087), Math.floor(count * 0.33));
  const pad = block * 72;
  const wave = new Float32Array(count + fade);
  const dsp = new EngineDSP(rate, { params, rpm, throttle: load, seed, gear: 2 });
  const outputs = STEMS.map(() => [new Float32Array(block), new Float32Array(block)]);
  const levels = STEMS.map((s) =>
    s === 'chassis' || s === 'pops' ? 0 : 0.5 * 10 ** ((params['mix.' + s] || 0) / 20),
  );
  for (let offset = -pad; offset < wave.length; offset += block) {
    dsp.render(outputs, block, [rpm], [load]);
    if (offset < 0) continue;
    for (let i = 0; i < levels.length; i++) {
      const left = outputs[i][0],
        right = outputs[i][1],
        gain = levels[i];
      if (gain === 0) continue;
      for (let j = 0; j < Math.min(block, wave.length - offset); j++)
        wave[offset + j] += (left[j] + right[j]) * gain;
    }
  }
  for (let i = 0; i < fade; i++) {
    const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    wave[i] = wave[count + i] * (1 - t) + wave[i] * t;
  }
  let mean = 0,
    energy = 0;
  for (let i = 0; i < count; i++) mean += wave[i] / count;
  for (let i = 0; i < count; i++) energy += (wave[i] - mean) ** 2 / count;
  if (!(energy > 1e-10 && Number.isFinite(energy))) throw Error('Пустой звуковой профиль ' + seed);
  const data = Buffer.alloc(count);
  const gain = 0.265 / Math.sqrt(energy);
  for (let i = 0; i < count; i++) {
    const sample = Math.tanh((wave[i] - mean) * gain);
    data[i] =
      128 + Math.round((Math.sign(sample) * Math.log1p(127 * Math.abs(sample)) * 127) / Math.log(128));
  }
  return [rpm, data.toString('base64')];
}
export function generate() {
  return motors.map((spec, id) => {
    const params = settings(spec);
    const t = [
      spec.idle,
      Math.max(spec.idle * 1.48, spec.redline * 0.335),
      spec.redline * 0.54,
      spec.redline * 0.752,
      spec.redline * 0.965,
    ];
    return t.map((rpm, i) =>
      loop(
        params,
        Math.round(rpm),
        [0.069, 0.46, 0.74, 0.92, 1][i],
        [0.493, 0.4, 0.35, 0.32, 0.294][i],
        2301 + id * 110 + i,
      ),
    );
  });
}
