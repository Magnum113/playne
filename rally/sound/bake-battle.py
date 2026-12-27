"""Bake mono SFX from the original Playne foley takes. No runtime audio dependencies.

Usage: python bake-battle.py path/to/wavs      (numpy, scipy)
The engine recordings use the same signed logarithmic sample format.
"""
import base64
import json
import sys
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

source = Path(sys.argv[1])
dest = Path(__file__).parent
bank = {}
cache = {}


def cut(name, take, begin, end, fade=35, attack=1, bass=62, treble=14500):
    if take not in cache:
        rate, samples = wavfile.read(source / (take + ".wav"))
        assert rate == 48000 and samples.dtype == np.int16
        cache[take] = samples.astype(float).mean(axis=1) / 32768
    clip = cache[take][48 * begin:48 * end]
    band = signal.butter(2, [bass, treble], "bandpass", fs=48000, output="sos")
    clip = signal.resample_poly(signal.sosfilt(band, clip), 2, 3)
    clip[:32 * attack] *= np.linspace(0, 1, 32 * attack)
    clip[-32 * fade:] *= np.linspace(1, 0, 32 * fade) ** 2
    clip *= 0.99 / np.abs(clip).max()
    # Protect low-level mechanical details and soft tails without storing 16-bit PCM.
    code = np.rint(128 + 127 * np.sign(clip) * np.log1p(127 * np.abs(clip)) / np.log(128))
    bank[name] = base64.b64encode(code.astype(np.uint8)).decode("ascii")


def save(name):
    (dest / (name + ".json")).write_text(json.dumps(bank, indent=2) + "\n")
    bank.clear()


# Deformation, tearing metal, shattering and light contact in every GT race.
cut("panelA", "plate", 264, 548, 82)
cut("panelB", "plate", 2267, 2622, 93)
cut("panelC", "plate", 4374, 4782, 102)
cut("crunch", "wreck", 209, 825, 130, bass=35)
cut("scrape", "scrape", 582, 1492, 182, bass=94)
cut("glass", "glass", 316, 1040, 125, bass=220)
cut("shards", "glass", 416, 1050, 103, 8, 820)
save("contacts")

# Isolate individual pulses. The physics clock determines the cadence, even on a slow frame.
cut("rifleA", "rifle", 1287, 1560, 94, bass=55)
cut("rifleB", "rifle", 1780, 2048, 80, bass=56)
cut("chainA", "cannon", 301, 375, 22)
cut("chainB", "cannon", 377, 452, 22)
cut("chainC", "cannon", 455, 536, 29)
cut("chainEnd", "cannon", 615, 920, 105)
cut("tube", "lob", 1180, 1550, 86, bass=46)
cut("launch", "launch", 26, 810, 215, bass=39)
cut("motor", "thrust", 254, 1196, 233, 22, 107)
cut("zip", "pass", 306, 718, 142, 8, 356)
cut("ping", "pass", 407, 959, 204, 6, 540)
cut("boom", "detonation", 228, 1910, 412, bass=34)
cut("debris", "wreck", 810, 2130, 286, 21, 148)
cut("mag", "bolt", 598, 927, 33, bass=180)
cut("click", "bolt", 2282, 2438, 24, bass=146)
save("combat")
