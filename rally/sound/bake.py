"""Подготовка циклов из полевых записей. В сборке игры Python не участвует."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from scipy import signal, ndimage
import imageio_ffmpeg


RATE = 32000
ROOT = Path(__file__).resolve().parent


def read_source(folder, source):
    path = folder / source["file"]
    if hashlib.sha256(path.read_bytes()).hexdigest() != source["sha256"]:
        raise ValueError(f"Другая версия записи {path}")
    audio = subprocess.check_output([
        imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-i", str(path),
        "-vn", "-ar", str(RATE), "-ac", "1", "-f", "s16le", "-"
    ])
    return np.frombuffer(audio, dtype="<i2").astype(np.float64) / 32768


def align(audio, center, frequency, order, slope, length, target):
    """Следим за фазой выделенной гармоники. Убираем разгон и доплеровский сдвиг."""
    half = int(RATE * length * .5)
    middle = int(RATE * center)
    samples = audio[middle-half:middle+half]
    t = np.arange(-half, half) / RATE
    # Работаем с амплитудой и фазой реальной записи. Никаких синтезированных волн.
    turns = frequency * t + .5 * slope * t ** 2
    for _ in range(2):
        band = samples * np.exp(-2j * np.pi * turns * order)
        width = min(23., max(9., frequency * .095))
        env = signal.sosfiltfilt(signal.butter(3, width, fs=RATE, output='sos'), band)
        deviation = np.unwrap(np.angle(env)) / (2 * np.pi * order)
        correction = np.gradient(deviation) * RATE
        cap = min(25. / order, frequency * .075)
        turns += np.cumsum(np.clip(correction, -cap, cap)) / RATE
    if np.min(np.diff(turns)) <= 0:
        raise ValueError(f"Проверьте начальную частоту {center}")
    times = (turns - turns[half]) * RATE / target
    # Перед повышением тона отсекаем компоненты за новой границей Найквиста.
    cutoff = min(11700, 13700 * frequency / target)
    low = max(29, min(112, frequency * .21))
    sos = signal.butter(4, [low,cutoff], fs=RATE, btype="bandpass", output="sos")
    samples = signal.sosfiltfilt(sos,samples)
    radius = int(min(-times[0], times[-1])) - 3
    return np.interp(np.arange(-radius,radius), times, samples)


def loop(samples, target, cylinders, limit, quiet):
    # Полные циклы мотора, включая неравномерный порядок вспышек в банках V8/V10.
    period = cylinders * RATE / target
    length = max(1, round((min(limit * RATE, len(samples) * .75)) / period))
    n = round(period * length)
    if n > len(samples) * .92:
        n = round(period * .5 * max(1, int(len(samples) * 1.56 / period)))
    if n >= len(samples) or n < RATE*.12:
        raise ValueError(f"Слишком короткий фрагмент {len(samples)/RATE:.2f} с для {target:.1f} Гц")
    cross = min(len(samples) - n, round(n * .4))
    start = (len(samples) - n - cross)//2
    x = samples[start:start+n+cross].copy()
    # Сглаживаем изменение расстояния до микрофона при проезде.
    energy = ndimage.uniform_filter1d(x*x, min(len(x),round(.075*RATE)))
    x /= np.sqrt(np.maximum(energy, np.mean(energy)*.14)+1e-10)
    a = .5 - .5*np.cos(np.linspace(0,np.pi,cross))
    x[:cross] = x[:cross] * a + x[n:] * (1-a)
    x = x[:n]
    # Сохраняем широкополосное шипение впуска, ослабляем ветер и дальний фон.
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1/RATE)
    harm = f/target
    proximity = abs(harm - np.round(harm*2)*.5)*target
    weight = np.exp(-.5 * (proximity / (8+f*.009))**2)
    spec *= quiet + (1-quiet)*weight
    spec *= np.minimum(1, f/55)
    x = np.fft.irfft(spec,n=n)
    # Выравнивание громкости разных микрофонов и мягкое ограничение пиков.
    x /= np.sqrt(np.mean(x*x))
    return .94*np.tanh(x*.254)


def pack(x):
    y = np.sign(x)*np.log1p(127*np.abs(x))/np.log(128)
    return base64.b64encode(np.round(np.clip(y,-1,1)*127+128).astype('u1')).decode('ascii')


def make_motor(spec, recordings):
    result = []
    for rpm, key, time, freq, order, slope, dur, level in spec["segments"]:
        target = abs(rpm)*spec["cylinders"]/120
        x = align(recordings[key],time,freq,order,slope,dur,target)
        result.append([rpm, pack(loop(x,target,spec["cylinders"],.43 if rpm>0 else .34,level))])
    # Подлинный переходный процесс выхлопа с мягкими краями для однократного воспроизведения.
    key, time, duration = spec["cut"]
    y = recordings[key][int(time*RATE):int((time+duration)*RATE)]
    y = signal.sosfiltfilt(signal.butter(3,[90,8700],btype='bandpass',fs=RATE,output='sos'),y)
    y = .92 * np.tanh(.37*y/np.std(y))
    y *= signal.windows.tukey(len(y),.17) * np.linspace(1,.12,len(y))**.87
    result.append([0,pack(y)])
    return result


def main(folder):
    archive = json.loads((ROOT / "sources.json").read_text())
    out = ROOT / "recordings"
    out.mkdir(exist_ok=True)
    for motor, spec in archive["motors"].items():
        if sys.argv[2:] and motor not in sys.argv[2:]:
            continue
        keys = {line[1] for line in spec["segments"]} | {spec["cut"][0]}
        data = {k: read_source(folder,archive["sources"][k]) for k in keys}
        samples = make_motor(spec,data)
        (out / f"{motor}.json").write_text(json.dumps(samples,separators=(',',':'))+"\n")
        print(motor,[len(base64.b64decode(v)) for _,v in samples])


if __name__ == "__main__":
    main(Path(sys.argv[1]))
