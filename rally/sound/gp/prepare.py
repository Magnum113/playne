"""Пересборка банка из локальных файлов с Wikimedia Commons.

Загрузите оригиналы из gp-engines-LICENSE.txt в один каталог, сохранив
указанные имена. Запустите python sound/gp/prepare.py <этот каталог>.
Зависимости и μ-law кодирование общие с sound/bake.py.
"""
from pathlib import Path
import gzip
import json
import sys

import numpy as np
from scipy import signal

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bake import RATE, read_source, align, loop, pack


RECORDINGS = {
    'S': ('2021_Russian_Grand_Prix_-_start_for_warm-up.webm',
          '8753e91fc7daec2dab706a0f0d4416146424f9a6100953cc4b9b433f3020c37c'),
    'A': ('Formula_1_Turkish_GP_2021.ogg',
          '621ceb6c35310a8caff99dd0e10d7c36a0b42fa84259d90d0f2f40e22887f25a'),
    'B': ('Formula_1_Turkish_GP_2021_-_2.ogg',
          '6573005bce43e211659a85cae8cb86b38abf2f080a235e7f468264edf3051934'),
    'P': ('Red_Bull_Racing_Pit_Stop_Practice.webm',
          '40cb0b01054ed93ad9411b29f7aaa565149e22af23c4e668d0892980cc7b2f43'),
}

# Обороты после обработки, источник, секунда, частота вспышек (Гц),
# наиболее читаемая гармоника, ускорение (Гц/с), длина окна (с).
# Плюс обозначает тягу, минус обозначает накат. Интервалы определены
# по видео и спектрограмме, в микрофон попадает несколько машин.
PROFILES = {
    'Ferrari': [
        (3600, 'S', 2.00, 263, 1, -6, .65),
        (6200, 'B', 7.87, 425, 1.5, 37, .68),
        (8400, 'A', 8.59, 465, 1, 13, .43),
        (10300, 'A', 9.26, 515, 1, 77, .52),
        (12400, 'A', 53.55, 533, 1.5, 82, .76),
        (-6600, 'A', 39.68, 431, 1, -8, .66),
        (-11100, 'A', 54.30, 497, 1.5, 28, .42),
        (0, 'A', 9.53, .16),
    ],
    'Mercedes': [
        (3600, 'S', 14.29, 354, 1, 7, .69),
        (6200, 'B', 4.12, 405, 1, 79, .69),
        (8400, 'A', 5.19, 433, 1.5, 60, .70),
        (10300, 'A', 20.86, 505, 1, 58, .78),
        (12400, 'A', 67.33, 476, 1, 42, .69),
        (-6600, 'A', 16.91, 388, 1, -6, .65),
        (-11100, 'A', 17.45, 486, 1, 56, .64),
        (0, 'A', 21.37, .15),
    ],
    'Honda': [
        (3600, 'S', 15.26, 378, 1, 42, .73),
        (6200, 'A', 24.00, 430, 1, 54, .72),
        (8400, 'A', 24.47, 459, 1, 70, .62),
        (10300, 'A', 25.22, 511, 1, 66, .64),
        (12400, 'A', 11.52, 496, 1.5, 55, .66),
        (-6600, 'B', 13.56, 379, 1.5, 30, .60),
        (-11100, 'A', 10.96, 466, 1, 48, .63),
        (0, 'A', 25.53, .14),
    ],
    'Red Bull Ford': [
        (3600, 'S', 3.11, 289, 1, 0, .66),
        (6200, 'B', 6.37, 392, 1.5, 30, .64),
        (8400, 'A', 7.35, 445, 1, 90, .54),
        (10300, 'A', 7.97, 539, 1, 185, .46),
        (12400, 'A', 25.27, 515, 1.5, 66, .54),
        (-6600, 'A', 6.46, 451, 1, 45, .41),
        (-11100, 'B', 6.74, 405, 1, 42, .51),
        (0, 'A', 8.25, .15),
    ],
    'Audi': [
        (3600, 'S', 13.61, 354, 1, 39, .66),
        (6200, 'A', 46.45, 482, 1, 34, .67),
        (8400, 'A', 48.97, 499, 1, 58, .61),
        (10300, 'A', 49.61, 526, 1.5, 46, .71),
        (12400, 'A', 53.09, 493, 1, 73, .67),
        (-6600, 'A', 52.38, 447, 1, 64, .62),
        (-11100, 'A', 50.96, 458, 1, 42, .46),
        (0, 'A', 50.09, .16),
    ],
}


def motor_cycle(audio, rpm, center, frequency, order, slope, seconds):
    target = abs(rpm) / 20  # три вспышки на оборот для V6
    samples = align(audio, center, frequency, order, slope, seconds, target)
    cycle = loop(samples, target, 6, .43 if rpm > 0 else .34, .67)
    # Убираем свист дальних машин между порядками двигателя.
    f = np.fft.rfftfreq(len(cycle), 1/RATE)
    spec = np.fft.rfft(cycle)
    delta = f - np.round(2*f/target)*target/2
    weight = np.exp(-.5*(delta/(10+.018*f))**2)
    spec *= np.interp(f/target,[0,.33,.68,1.4,2.4,5],[.55,.61,.16,.13,.28,.59]) + .85*weight
    # Стадионный микрофон обычно ловит одну резкую гармонику.
    # Возвращаем слышимость нижнего регистра и шумов выхлопа.
    spec *= np.interp(f/target, [0, .35, .55, .85, 1.6, 2, 6, 14],
                      [6, 6, 3.1, .53, .58, 1.4, 1.9, 2.4])
    if rpm < 0:
        spec *= np.interp(f/target, [0, 1, 1.5, 2.1, 3.8, 5.2], [1, 1.4, .9, .7, .32, .64])
    x = np.fft.irfft(spec, n=len(cycle))
    x = np.tanh(.64*x/np.std(x))
    return .94*.224*x/np.std(x)


def transient(audio, start, duration, tool=False):
    x = audio[round(RATE*start):round(RATE*(start+duration))]
    if tool:
        # Изолируем короткий звук пневматического ключа от фона трибун.
        for f in [350, 390, 440, 470, 590, 700, 930, 1170, 1400]:
            x = signal.filtfilt(*signal.iirnotch(f, 9, RATE), x)
    band = [210 if tool else 95, 11600 if tool else 7800]
    if not tool:
        # Из ступеньки на смене передачи оставляем широкополосную атаку.
        y = np.fft.rfft(x)
        cap = np.quantile(np.abs(y), .86)
        y *= np.minimum(1, cap / np.maximum(1e-10, np.abs(y)))
        x = np.fft.irfft(y, n=len(x))
    x = signal.sosfiltfilt(signal.butter(4, band, fs=RATE, btype='bandpass', output='sos'), x)
    taper = signal.windows.tukey(len(x), .11 if tool else .16)
    if not tool:
        taper *= np.linspace(1., .08, len(x))
    return .9 * np.tanh(.29*x/np.std(x)) * taper


def main(folder):
    src = {k: read_source(folder, {'file': file, 'sha256': sha}) for k, (file, sha) in RECORDINGS.items()}
    result = {'rate': RATE, 'motors': {}, 'tools': [
        pack(transient(src['P'], 20.925, .703, True)),
        pack(transient(src['P'], 24.167, .738, True)),
    ]}
    for name, profile in PROFILES.items():
        samples = []
        for rpm, key, *params in profile:
            x = motor_cycle(src[key], rpm, *params) if rpm else transient(src[key], *params)
            samples.append([rpm, pack(x)])
        result['motors'][name] = samples
    data = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    size = len(gzip.compress(data))
    print(f'{len(data)} байт, gzip {size} байт')
    if size >= 500000:
        raise ValueError('Превышен бюджет банка')
    Path(__file__).with_name('field.json').write_bytes(data)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
