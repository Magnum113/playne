"""Единая траектория для асфальта, декораций, ботов и серверного повтора."""

from math import hypot, sin, cos, atan2
from bisect import bisect_right
from pathlib import Path
import json

LAP = 2000
STEP = 2
# По часовой стрелке, x вправо, z к наблюдателю. Метры.
anchors = [
    (0, 0),
    (0, -105),
    (16, -191),
    (96, -244),
    (204, -225),
    (287, -287),
    (374, -290),
    (446, -224),
    (450, -110),
    (397, -29),
    (297, -14),
    (250, 48),
    (296, 118),
    (433, 146),
    (472, 215),
    (411, 276),
    (228, 276),
    (68, 280),
    (0, 208),
    (0, 105),
]


def cubic(i, t, k):
    a, b, c, d = [anchors[j % len(anchors)][k] for j in (i - 1, i, i + 1, i + 2)]
    return 0.5 * (
        2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * (b - c) + d - a) * t * t * t
    )


def rise(s, start, end):
    t = min(1, max(0, (s - start) / (end - start)))
    return t * t * (3 - 2 * t)


def elevation(s):
    return (
        3.2 * (rise(s, 210, 405) - rise(s, 516, 670))
        + 5.1 * (rise(s, 780, 952) - rise(s, 1014, 1180))
        + 10.5 * (rise(s, 1370, 1550) - rise(s, 1700, 1890))
    )


path = []
lengths = [0]
for i in range(len(anchors)):
    for j in range(120):
        p = (cubic(i, j / 120, 0), cubic(i, j / 120, 1))
        if path:
            lengths.append(lengths[-1] + hypot(p[0] - path[-1][0], p[1] - path[-1][1]))
        path.append(p)
lengths.append(lengths[-1] + hypot(*path[-1]))
path.append(path[0])
ratio = LAP / lengths[-1]


def sample(s):
    d = (s % LAP) / ratio
    i = bisect_right(lengths, d) - 1
    t = (d - lengths[i]) / (lengths[i + 1] - lengths[i])
    return tuple(ratio * ((1 - t) * path[i][k] + t * path[i + 1][k]) for k in (0, 1))


def line(s):
    x, z = sample(s)
    a = sample(s - 1.6)
    b = sample(s + 1.6)
    return (x, elevation(s % LAP), z, atan2(b[0] - a[0], a[1] - b[1]))


def point(s, d=0, h=0):
    x, y, z, theta = line(s)
    return x + d * cos(theta), y + h, z + d * sin(theta)


def bend(s):
    angle = line(s + 8)[3] - line(s - 8)[3]
    return atan2(sin(angle), cos(angle)) / 16


def export():
    rows = []
    for s in range(0, LAP, STEP):
        x, y, z, h = line(s)
        rows.append(
            [round(x, 4), round(y, 4), round(z, 4), round(cos(h), 6), round(sin(h), 6), round(bend(s), 6)]
        )
    (Path(__file__).resolve().parents[1] / "src/loop.json").write_text(
        "[\n" + ",\n".join(json.dumps(a, separators=(",", ":")) for a in rows) + "\n]\n"
    )


if __name__ == "__main__":
    for s in range(0, LAP, 100):
        print(s, [round(v, 1) for v in line(s)], round(bend(s), 4))
