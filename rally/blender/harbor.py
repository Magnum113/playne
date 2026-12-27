"""Порт Аврора. Построение трассы, набережной и библиотеки объектов в Blender.
Координаты в метрах. В движке Y вверх, фасад модуля смотрит по +Z.
"""

import json, math, sys, os, random, subprocess
from math import sin, cos, pi, tau
from pathlib import Path
from mathutils import Vector
import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from route import LAP, STEP, point, line, export

random.seed(725)
pick = random.choice
uniform = random.uniform
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/assets"
SCENES = Path(os.environ.get("PLAYNE_SCENES", ROOT / "blender/scenes"))
SCENES.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
export()


def mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bs = next(q for q in nodes if q.type == "BSDF_PRINCIPLED")
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Tint"
    m.node_tree.links.new(tint.outputs[0], bs.inputs["Base Color"])
    return m


main = mat("Aurora")


def rgb(h):
    if isinstance(h, str):
        return tuple(int(h[i : i + 2], 16) / 255 for i in [0, 2, 4])
    return h


def shade(h, s):
    return tuple(min(1, v * s) for v in rgb(h))


models = {}


class Shape:
    def __init__(self):
        self.v = []
        self.f = []
        self.colors = []
        self.uvs = []

    def face(self, points, color, uv=None):
        n = len(self.v)
        self.v.extend([(a, -c, b) for a, b, c in points])
        self.f.append(tuple(range(n, n + len(points))))
        if isinstance(color, list):
            self.colors.extend([rgb(c) + (1,) for c in color])
        else:
            self.colors.extend([rgb(color) + (1,)] * len(points))
        if uv:
            self.uvs.extend(uv)

    def box(self, x, y, z, w, h, d, c, rot=0):
        points = []
        for i in range(8):
            a = (0.5 if i & 1 else -0.5) * w
            b = (0.5 if i & 2 else -0.5) * h
            f = (0.5 if i & 4 else -0.5) * d
            points.append((x + a * cos(rot) + f * sin(rot), y + b, z + f * cos(rot) - a * sin(rot)))
        for face in [(4, 5, 7, 6), (1, 0, 2, 3), (5, 1, 3, 7), (0, 4, 6, 2), (6, 7, 3, 2), (0, 1, 5, 4)]:
            self.face([points[i] for i in face], c)

    def beam(self, a, b, r, c, segments=6, last=None):
        a, b = Vector(a), Vector(b)
        w = (b - a).normalized()
        u = w.orthogonal().normalized()
        v = w.cross(u)
        ring = [u * cos(i * tau / segments) + v * sin(i * tau / segments) for i in range(segments)]
        low = [a + r * p for p in ring]
        high = [b + (r if last is None else last) * p for p in ring]
        self.face(low[::-1], c)
        if last != 0:
            self.face(high, c)
        for i in range(segments):
            self.face([low[i - 1], low[i], high[i], high[i - 1]], c)

    def save(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.update()
        data = mesh.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="POINT")
        data.data.foreach_set("color_srgb", np.array(self.colors, dtype=np.float32).reshape(-1))
        mesh.color_attributes.active_color = data
        if self.uvs:
            assert len(self.uvs) == len(self.v)
            mesh.uv_layers.new(name="Metres").data.foreach_set(
                "uv", np.asarray(self.uvs, dtype=np.float32).reshape(-1)
            )
        mesh.materials.append(main)
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        models[name] = obj
        return obj


# Фасады собраны из оконных секций, карнизов, лоджий и витрин.
def building(kind, floors, wall, trim, glass, accent):
    b = Shape()
    tower = kind in ("Sky", "Crown", "Arc", "Jet")
    height = 4 + floors * 3.1
    b.box(0, height / 2 - 2, 0, 19.1, height + 4, 15.1, wall)
    b.box(0, 1.9, 0, 19.45, 3.8, 15.4, "1a3445")
    b.box(0, 3.9, 0, 20, 0.43, 16.3, trim)
    b.box(0, 4.2, 0, 19.7, 0.15, 16.2, accent)
    b.box(0, height + 0.06, 0, 19.8, 0.36, 16, trim)
    b.box(0, height + 0.88, -1, 9, 1.7, 6, shade(wall, 0.77))
    for k in (-1, 1):
        for i in (-8, -4, 0, 4, 8):
            b.box(i, 1.84, k * 7.8, 3.5, 2.96, 0.14, pick(["426578", "163443", "2d4d60"]))
            b.box(i + 1.86, 1.95, k * 7.85, 0.22, 3.9, 0.27, wall)
        for i in (-5.8, -1.9, 1.9, 5.8):
            b.box(k * 9.63, 1.82, i, 0.25, 3, 3.48, "254458")
    for floor in range(floors):
        y = 5.75 + floor * 3.1
        for sign in (-1, 1):
            if tower:
                b.box(0, y, sign * 7.59, 18.86, 2.57, 0.14, shade(glass, uniform(0.87, 1.17)))
                b.box(9.58 * sign, y, 0, 0.14, 2.57, 14.68, shade(glass, uniform(0.8, 1.09)))
                if kind in ("Arc", "Sky"):
                    b.box(0, y - 1.42, 0, 19.91, 0.24, 16.2, trim)
                if kind == "Jet" and floor % 4 == 0:
                    b.box(0, y - 1.3, 0, 20.12, 0.52, 16.5, accent)
                for j in range(6):
                    x = -9.2 + 3.1 * j
                    if random.random() > 0.43:
                        b.face(
                            [
                                (x, y - 1.26, 7.665 * sign),
                                (x + 2.9, y - 1.26, 7.665 * sign),
                                (x + 2.9, y + 1.26, 7.665 * sign),
                                (x, y + 1.26, 7.665 * sign),
                            ],
                            shade(glass, uniform(0.56, 1.45)),
                        )
            else:
                for j in range(5):
                    x = (j - 2) * 3.72
                    b.box(x, y, sign * 7.56, 2.45, 2.15, 0.22, shade(glass, uniform(0.59, 1.32)))
                    b.box(x, y + 1.13, sign * 7.74, 2.9, 0.16, 0.41, trim)
                    b.box(x, y, sign * 7.71, 0.105, 2.19, 0.07, trim)
                    if kind == "Riviera" or (j % 2 == 0 and kind == "Hotel"):
                        b.box(x, y - 1.21, sign * 8.01, 3.3, 0.21, 1.08, trim)
                        b.box(x, y - 0.68, sign * 8.51, 3.29, 0.82, 0.1, "517483")
                        b.box(x, y - 0.2, sign * 8.52, 3.35, 0.105, 0.15, accent)
                    else:
                        b.box(x, y - 1.18, sign * 7.73, 2.8, 0.20, 0.43, trim)
                for j in (-5, -1.7, 1.7, 5):
                    b.box(sign * 9.57, y, j, 0.19, 1.85, 2.25, shade(glass, uniform(0.64, 1.14)))
        if not tower and kind == "Hotel":
            b.box(0, y - 1.42, 0, 19.75, 0.23, 15.92, trim)
    if tower:
        for sign in [-1, 1]:
            for x in range(-9, 10, 3):
                b.box(
                    x,
                    height * 0.5 + 2,
                    sign * 7.75,
                    0.28 if kind == "Crown" else 0.155,
                    height - 3.5,
                    0.38,
                    trim,
                )
            for x in [-7, -3.5, 0, 3.5, 7]:
                b.box(sign * 9.78, height * 0.5 + 2, x, 0.46, height - 3.5, 0.235, trim)
            if kind == "Arc":
                b.box(sign * 8.34, height * 0.5 + 2, 7.93, 1.05, height + 1, 0.82, accent)
        b.box(0, height + 2.18, 0, 14, 3.46, 12, glass)
        b.box(0, height + 4, 0, 14.63, 0.32, 12.72, trim)
        b.beam((3, height, 1), (3, height + 11, 1), 0.22, trim, 6, 0.05)
    else:
        for i in (-6.5, 0, 6.5):
            b.box(i, 3.08, 8.35, 5.12, 0.47, 1.62, accent)
            for j in range(-2, 3):
                b.box(i + j, 3.08, 8.37, 0.36, 0.48, 1.64, "f4e3bf")
        for i in (-5.4, 6.12):
            b.box(i, height + 0.91, 3, 1.8, 1.89, 2.7, "87969a")
    b.save(kind)


building("Riviera", 5, "efbe92", "f9e5c4", "34536c", "e33820")
building("Hotel", 8, "f1dfbf", "fff6dc", "315675", "006172")
building("Market", 3, "cc6640", "f6d5aa", "284250", "186678")
building("Sky", 18, "38607f", "a7bdc3", "236083", "ffc270")
building("Jet", 12, "1a3b54", "486278", "254762", "94c3ce")
building("Arc", 23, "c7c9c4", "f7e9d1", "5191ac", "fc6523")
building("Crown", 28, "476582", "4d768a", "255273", "8cd1d7")


def vegetation():
    palm = Shape()
    for i in range(12):

        def p(j):
            return (0.36 * sin(j * 0.26), j * 0.735, 0.028 * j)

        palm.beam(
            p(i), p(i + 1), 0.235 - i * 0.009, shade("86624b", uniform(0.75, 1.25)), 8, 0.219 - i * 0.009
        )
    for i in range(20):
        rot = i * 2.39
        f = Vector((cos(rot), 0, sin(rot)))
        l = Vector((-sin(rot), 0, cos(rot)))
        root = Vector(p(12))
        drop = 2.23 - i * 0.21
        length = uniform(3.12, 4.55)

        def mid(t):
            return root + f * (length * t) + Vector((0, (2.43 + drop) * t - 3.65 * t * t, 0))

        c = pick(["586f20", "547426", "34612a", "688830", "39692b", "89a442"])
        for j in range(7):
            a = j / 7
            end = (j + 1) / 7
            for sign in (-1, 1):

                def edge(t):
                    return (
                        mid(t + 0.064)
                        + sign * l * (0.55 * math.sin(pi * t) ** 0.63)
                        + Vector((0, -0.256, 0))
                    )

                palm.face(
                    [mid(a), edge(a + 0.019), edge(end - 0.005), mid(end)],
                    [c, shade(c, 0.78), shade(c, 0.9), shade(c, 1.13)],
                )
    palm.save("Palm")
    b = Shape()
    b.beam((0, -0.25, 0), (0.09, 3.8, 0), 0.21, "503d2c", 9, 0.086)
    # Ветви и раздельные объёмы кроны. Сохраняем последовательность генерации кварталов.
    for i in range(7):
        pick(["2d542f", "3c642d", "528232", "38622f", "50702b"])
    foliage = random.Random(243)
    for i in range(19):
        a = i * 2.399
        x = sin(a) * (1.56 - i * 0.061)
        z = cos(a) * (1.56 - i * 0.061)
        h = 3.12 + i * 0.19
        c = foliage.choice(["4c6b21", "597828", "658533", "426422", "6e8e31"])
        stem = (0.08, min(h - 1.6, 3.5), 0)
        b.beam(stem, (x * 0.76, h - 0.63, z * 0.76), 0.094, "725134", 5, 0.048)
        b.beam((x * 0.76, h - 0.63, z * 0.76), (x, h, z), 0.049, "715634", 5, 0.023)
        layers = []
        for j in range(5):
            phi = j * pi * 0.25
            ring = []
            for k in range(7):
                r = foliage.uniform(0.9, 1.33) * sin(phi)
                ring.append(
                    (
                        x + r * sin(tau * k / 7 + a + phi * 0.28),
                        h - cos(phi) * 1.17,
                        z + r * cos(tau * k / 7 + a + phi * 0.28),
                    )
                )
            if j:
                for k in range(7):
                    q = foliage.uniform(0.8, 1.21)
                    lo = shade(c, (0.43 + j * 0.131) * q)
                    hi = shade(c, (0.56 + j * 0.15) * q)
                    if j == 1:
                        b.face([layers[0][0], ring[k], ring[k - 1]], [lo, hi, hi])
                    elif j == 4:
                        b.face([layers[-1][k - 1], layers[-1][k], ring[0]], [lo, lo, hi])
                    else:
                        b.face([layers[-1][k - 1], layers[-1][k], ring[k], ring[k - 1]], [lo, lo, hi, hi])
            layers.append(ring)
    b.save("Tree")


vegetation()


white = "f6f1dc"
orange = "ff5114"
red = "dc291b"
black = "172432"
steel = "537080"
blue = "00899e"
# Фонари, флаги, яхты и портальные краны.
b = Shape()
b.beam((0, -0.1, 0), (0, 7.6, 0), 0.127, "334352", 8, 0.085)
b.beam((0, 0, 0), (0, 0.5, 0), 0.2, black)
b.beam((0, 7.55, 0), (0, 8.2, 2.7), 0.09, black)
b.box(0, 8.14, 2.81, 0.5, 0.18, 1.35, black)
b.box(0, 8.01, 2.84, 0.44, 0.09, 1, "fff9da")
b.save("Lamp")
b = Shape()
b.beam((0, 0, 0), (0, 5.55, 0), 0.055, steel, 6, 0.037)
for j in range(10):
    t = j / 10

    def banner(a):
        return [
            (0.26 * sin(4 * a), 0.65 + a * 4.86, 0),
            (0.4 * sin(4 * a), 0.65 + a * 4.86, 1.35 * (1 - a**8) ** 0.5),
        ]

    b.face(banner(t) + banner(t + 0.1)[::-1], orange if j < 4 or j > 6 else [white, black, white][j - 4])
b.save("Flag")
b = Shape()
for j in (-1, 1):
    b.face(
        [(0, 0.41, -6.8), (2 * j, 0, 4.6), (2.03 * j, 1.32, 4.7), (1.86 * j, 1.61, -2.62), (0, 2.2, -6.85)],
        white,
    )
    b.face(
        [(0.1 * j, 1.13, -6.45), (2.03 * j, 0.46, 4.6), (2.05 * j, 0.72, 4.6), (0.07 * j, 1.4, -6.45)],
        "263650",
    )
    b.face([(0, 2.2, -6.85), (1.86 * j, 1.61, -2.62), (2.03 * j, 1.32, 4.7), (0, 1.32, 4.7)], "efeadd")
    b.beam((1.89 * j, 1.96, 4.62), (1.72 * j, 2.15, -3.12), 0.043, white)
b.box(0, 1.42, 0.4, 3.8, 0.65, 6, white)
b.box(0, 2.25, 0.04, 3.38, 1.1, 4.5, "203f53")
b.box(0, 2.88, 0.18, 3.98, 0.25, 5, white)
b.box(0, 3.14, 0.42, 2.19, 0.47, 2.1, steel)
b.beam((0, 3.1, 1), (0, 5.87, 1), 0.063, white)
b.save("Boat")
b = Shape()
for side in [-1, 1]:
    for s in [-1, 1]:
        b.beam((side * 3, -0.25, s * 3), (side * 1, 11, 0), 0.6, orange)
    b.beam((side * 3, 2, -3), (side * 3, 2, 3), 0.4, black)
b.box(0, 11, 0, 4, 3, 7, orange)
b.box(0, 11.3, 1, 4.2, 1.56, 4.1, "1f374a")
b.beam((0, 11, 0), (0, 17, 0), 0.86, orange)
b.beam((0, 12, -7), (0, 20, 20), 0.77, orange)
b.beam((0, 17, 0), (0, 20, 20), 0.10, black)
b.beam((0, 19.5, 19), (0, 7.53, 19), 0.065, black)
b.box(0, 7.36, 19, 0.74, 0.94, 0.72, black)
b.box(0, 10.38, -5.7, 3, 2.32, 3, steel)
b.save("Crane")

# Колесо обозрения с подвесными кабинками.
b = Shape()
for sign in [-1, 1]:
    for j in [-1, 1]:
        b.beam((j * 10, 0, sign * 4), (0, 25.25, sign * 1.1), 0.52, white, 8)

    def rim(i, r):
        return (r * cos(tau * i / 32), 25.25 + r * sin(tau * i / 32), sign * 1.23)

    for i in range(32):
        for r in [20, 22]:
            b.beam(rim(i, r), rim(i + 1, r), 0.27, orange if r == 22 else white, 5)
        b.beam(rim(i, 22), rim(i + 1, 20), 0.129, white, 4)
        b.beam(rim(i, 22), rim(i - 1, 20), 0.129, white, 4)
        if i % 2 == 0:
            b.beam(rim(i, 20), rim(0, 0), 0.098, steel, 4)
            if sign > 0:
                x, y, z = rim(i, 22)
                b.box(x, y - 0.88, 0, 2.5, 1.84, 2.3, "152b45")
                b.box(x, y, 0, 2.76, 0.25, 2.7, white)
                b.box(x, y - 1.6, 0, 2.67, 0.67, 2.5, orange if i % 4 == 0 else blue)
b.beam((0, 25.25, -2), (0, 25.25, 2), 1.37, orange, 16)
b.box(0, 0.01, 0, 31, 2, 14, "c0b49e")
b.save("Wheel")

# Объекты, которые разрушаются в заезде.
b = Shape()
b.box(0, 0.065, 0, 0.68, 0.13, 0.68, "262a35")
for j, (lo, hi) in enumerate([(0, 0.26), (0.26, 0.41), (0.41, 0.59), (0.59, 0.73), (0.73, 0.88)]):
    b.beam(
        (0, lo + 0.09, 0),
        (0, hi + 0.09, 0),
        0.278 - 0.249 * lo,
        orange if j % 2 == 0 else white,
        12,
        0.278 - 0.249 * hi,
    )
b.save("Cone")
b = Shape()
for j, c in enumerate([black, blue, white, blue, white, blue, black]):
    y = [0.02, 0.08, 0.28, 0.36, 0.78, 0.87, 1.06, 1.14]
    b.beam((0, y[j], 0), (0, y[j + 1], 0), 0.439 if j in [0, 6] else 0.424, c, 14)
b.beam((0, 1.138, 0), (0, 1.153, 0), 0.32, blue, 14)
b.save("Drum")
b = Shape()
for j in range(3):
    for k in range(4):
        b.box(
            0, 0.13 + j * 0.42, -0.456 + k * 0.304, 1.22, 0.388, 0.292, shade("d9954e", uniform(0.75, 1.18))
        )
for s in [-1, 1]:
    for x in [-0.48, 0.48]:
        b.box(x, 0.65, 0.637 * s, 0.104, 1.3, 0.065, "854820")
        b.box(0.626 * s, 0.65, x, 0.062, 1.3, 0.11, "995728")
    b.beam((-0.51, 0.037, 0.644 * s), (0.51, 1.216, 0.644 * s), 0.079, "ae6026", 4)
    for y in [0.13, 1.11]:
        b.box(0, y, 0.622 * s, 1.3, 0.15, 0.043, "e1b478")
b.save("Crate")
b = Shape()
for x in [-0.78, 0.78]:
    b.box(x, 0.48, 0, 0.12, 0.95, 0.15, orange)
    b.box(x, 0.085, 0, 0.38, 0.17, 0.77, black)
    b.beam((x, 1.1, 0), (x, 1.3, 0), 0.108, "ff8c01", 12)
b.box(0, 0.76, 0, 2.16, 0.71, 0.24, white)
for i in [-2, -1, 0, 1]:
    x = i * 0.5
    b.face([(x, 0.41, 0.13), (x + 0.25, 0.41, 0.13), (x + 0.57, 1.11, 0.13), (x + 0.32, 1.11, 0.13)], red)
b.save("Board")
b = Shape()
for x in [-0.68, 0.68]:
    b.box(x, 1.18, 0, 0.135, 2.36, 0.18, black)
b.box(0, 1.43, 0, 1.34, 1.8, 0.12, blue)
b.box(0, 2.43, 0, 1.8, 0.23, 0.72, orange)
b.box(0, 0.24, 0, 1.57, 0.48, 0.67, steel)
for y in [1.01, 1.45, 1.89]:
    b.face(
        [(-0.5, y - 0.1, 0.067), (0.32, y - 0.1, 0.067), (0.5, y + 0.1, 0.067), (-0.32, y + 0.1, 0.067)],
        white,
    )
b.save("Sign")
# Павильон у края трассы. Окно и передний карниз отделены от остова.
shops = [
    [85, 1],
    [241, 1],
    [373, -1],
    [499, 1],
    [843, -1],
    [921, 1],
    [1075, -1],
    [1173, 1],
    [1253, -1],
    [1339, 1],
    [1863, 1],
    [1961, 1],
]
(ROOT / "src/shop-sites.json").write_text(json.dumps(shops, separators=(",", ":")) + "\n")
store = Shape()
window = Shape()
store.box(0, 0.1, -2.16, 6.17, 0.54, 4.52, "485963")
store.box(0, 1.84, -4.21, 6.12, 3.44, 0.32, "152132")
store.box(0, 3.36, -2.02, 6.34, 0.27, 4.66, "eef3ec")
store.box(0, 3.79, -2.02, 6.28, 0.65, 4.63, "133140")
store.box(0, 4.17, -2.02, 6.32, 0.16, 4.65, orange)
for sign in [-1, 1]:
    store.box(sign * 2.82, 1.84, -2.14, 0.36, 3.16, 4.31, "dcdfdb")
    store.box(sign * 2.82, 1.69, 0.06, 0.33, 3.07, 0.15, orange)
    store.box(sign * 2.56, 1.7, -0.29, 0.21, 2.68, 0.22, "142b36")
    # Со стороны потока виден торец павильона.
    store.box(sign * 3.037, 1.78, -2.12, 0.11, 2.81, 3.82, "172a35")
    for z in [-3.34, -2.12, -0.9]:
        store.box(sign * 3.105, 1.81, z, 0.066, 2.61, 1.14, "3c6480")
        store.box(sign * 3.153, 1.33, z, 0.03, 0.09, 1.14, white)
        store.box(sign * 3.153, 1.23, z, 0.03, 0.061, 1.14, orange)
    store.box(sign * 3.169, 3.34, -2.1, 0.033, 0.24, 4.52, orange)
for k in range(4):
    y = 0.68 + k * 0.68
    store.box(0, y, -2.33, 5.23, 0.12, 2.67, "cf9a5c")
    for j in range(8):
        store.box(
            (j - 3.5) * 0.54, y + 0.29, -1.37, 0.46, 0.39, 0.61, [white, red, blue, orange][(j + k) % 4]
        )
for k in [-1, 0, 1]:
    x = k * 1.72
    window.box(x, 1.78, -0.038, 1.68, 2.78, 0.086, "52849a")
    window.box(x, 1.36, 0.018, 1.68, 0.12, 0.02, white)
    window.box(x, 1.25, 0.018, 1.68, 0.06, 0.02, orange)
    window.face(
        [
            (x - 0.81, 0.41, 0.023),
            (x - 0.47, 0.41, 0.023),
            (x + 0.82, 3.12, 0.023),
            (x + 0.46, 3.12, 0.023),
        ],
        "73aabc",
    )
    window.box(x - 0.863, 1.78, 0.01, 0.078, 2.91, 0.121, "20313d")
window.box(0, 3.01, 0.026, 5.28, 0.24, 0.14, orange)
window.box(0, 0.45, 0.014, 5.4, 0.15, 0.19, "132b3b")
store.save("Store")
window.save("Window")
glass = Shape()
glass.face([(-0.38, -0.2, 0), (0.32, 0.43, 0.005), (0.12, -0.26, 0.011)], ["47aacc", "ecfaff", "4389ac"])
glass.save("Shard")
# Отдельные элементы для физики осколков.
for name, color, size in [
    ("Plank", "bd7639", (1.18, 0.083, 0.231)),
    ("Slat", "f1e4ce", (0.77, 0.128, 0.26)),
    ("Marker", orange, (0.27, 0.14, 0.38)),
    ("Panel", blue, (0.68, 0.4, 0.11)),
    ("Steel", black, (0.21, 0.23, 0.69)),
]:
    b = Shape()
    b.box(0, 0, 0, *size, color)
    b.save(name)


# Асфальт с метрическими UV для шейдера и цветные профили по краям.
road = Shape()
curb = Shape()
tunnel = Shape()
lights = Shape()
bridge = Shape()


def strip(b, s, d1, d2, h1, h2, c, ds=2, uv=False):
    a = point(s, d1, h1)
    f = point(s, d2, h2)
    v = point(s + ds, d2, h2)
    u = point(s + ds, d1, h1)
    b.face([a, f, v, u], c, [(d1, 1 - s), (d2, 1 - s), (d2, 1 - s - ds), (d1, 1 - s - ds)] if uv else None)


def loc(b, s, d, h, w, height, depth, color):
    b.box(*point(s, d, h), w, height, depth, color, -line(s)[3])


for s in range(0, LAP, STEP):
    strip(road, s, -9.22, 9.22, 0, 0, "ffffff", uv=True)
    elevated = 1416 <= s < 1780
    for side in (-1, 1):

        def lane(d1, d2, y1, y2, c):
            strip(curb, s, side * d1, side * d2, y1, y2, c)

        # Поребрики, полоса пит-лейна и ограждения из бетонных блоков.
        w = 11.2 if elevated else 22
        lane(7.13, 7.83, 0.006, 0.076, red if (s // 2) % 2 else white)
        lane(7.83, 8.29, 0.076, 0.008, blue)
        storefront = any(side == k and abs(s + 1 - at) <= 2 for at, k in shops)
        if not storefront:
            lane(8.99, 9.25, 0, 0.76, shade("dfded4", 0.9) if s % 12 < 8 else "414958")
            lane(9.25, 9.61, 0.76, 0.76, "c4c6c1")
        lane(9.61, w, 0.075, 0.075, "bab1a1" if not elevated else "96a1a7")
        lane(w, w, 0.075, -2 if elevated else -8, "566372")
        if not storefront and not (588 <= s < 728):
            lane(9.18, 9.23, 0.54, 0.69, "ff5820" if s % 16 < 8 else white)
        if elevated:
            strip(bridge, s, side * 10.48, side * 10.48, 0.93, 1.08, "25475f")
            strip(bridge, s, side * 10.48, side * 10.48, 0.52, 0.62, "45607e")
            if s % 6 == 0:
                loc(bridge, s, side * 10.48, 0.56, 0.11, 1.11, 0.12, "2c3b4e")
    if elevated:
        strip(bridge, s, -11.2, 11.2, -2, -2, "4d5866")
    if 588 <= s < 728:
        strip(tunnel, s, -7.22, 7.22, 7.9, 7.9, "333b4a")
        strip(tunnel, s, -11, 11, 9, 9, "686667")
        for side in [-1, 1]:

            def slab(d1, d2, y1, y2, c, b=tunnel):
                strip(b, s, side * d1, side * d2, y1, y2, c)

            slab(9.62, 9.62, 0, 5.63, "3c4958" if s % 8 == 0 else "52606c")
            slab(9.62, 7.22, 5.63, 7.9, "38404c")
            slab(11, 11, 0, 9, "858585")
            slab(9.58, 9.58, 2.1, 2.32, blue)
            slab(9.57, 9.57, 2.57, 2.628, "80ebff", lights)
            if s % 8 < 6:
                slab(4.5, 4.86, 7.82, 7.82, "fff7da", lights)
            if s % 6 == 0:
                slab(9.52, 9.52, 0.98, 1.18, "ff770a", lights)
for s in [588, 728]:
    loc(tunnel, s, 0, 8.87, 26, 2, 2.1, black)
    loc(tunnel, s, 0, 8.01, 25.9, 0.26, 2.19, orange)
    for k in [-1, 1]:
        loc(tunnel, s, k * 11.4, 4, 3.8, 8, 2.29, steel)
        loc(tunnel, s, k * 9.8, 4, 0.35, 8, 2.32, white)
for s in [1492, 1652]:
    for k in [-1, 1]:
        a = point(s, 11.49 * k, -16)
        p = point(s, 10.57 * k, 42)
        bridge.beam(a, p, 1.65, "ecf0ea", 8, 0.72)
        bridge.beam(point(s, 10.57 * k, 41.9), point(s, 10.55 * k, 43.04), 0.76, orange, 8)
        for j in range(1, 11):
            for direction in [-1, 1]:
                bridge.beam(
                    point(s, 10.62 * k, 20 + j * 2.14),
                    point(s + direction * (10 + j * 6.66), 10.57 * k, -0.6),
                    0.089,
                    white,
                    5,
                )
    loc(bridge, s, 0, 15, 22, 1.1, 1.62, white)
    loc(bridge, s, 0, 15.2, 22, 0.34, 1.67, blue)
for s in range(1420, 1780, 32):
    loc(bridge, s, 0, -10, 5.5, 17, 4.9, "8c948d")
    loc(bridge, s, 0, -2.14, 21.5, 1.4, 5.12, "949899")
road.save("Road")
curb.save("Walk")
tunnel.save("Tunnel")
lights.save("Neon")
bridge.save("Bridge")
# Перекрытия со световыми полосами и решётками.
b = Shape()
for j in [-1, 1]:
    b.box(j * 9.94, 3.54, 0, 1.16, 7.1, 1.05, black)
    b.box(j * 9.81, 3.32, 0.56, 0.65, 6.64, 0.1, orange)
    b.beam((9.7 * j, 3, 0), (6.02 * j, 6.84, 0), 0.24, steel)
    b.box(j * 8, 6.18, 0, 5.92, 0.17, 0.92, orange)
b.box(0, 7.46, 0, 21.38, 2.52, 1.28, black)
b.save("Gate")
b = Shape()
for y in range(9):
    b.box(0, y * 0.5 + 0.25, 4 - y, 22, 0.54, 1.05, "3c5466" if y % 2 else "dee1df")
b.box(0, 4.51, -4.92, 22, 9.1, 0.42, "59616d")
b.box(0, 9, 0, 22.72, 0.34, 11.51, white)
b.box(0, 8.75, 5.62, 22.64, 0.53, 0.2, orange)
for x in [-10.45, -5, 0, 5, 10.45]:
    b.box(x, 4.5, -4.42, 0.25, 9.24, 0.33, white)
    b.beam((x, 6, -4.42), (x, 8.89, 4.54), 0.137, white, 5)
# Зрители на трибунах.
for i in range(9):
    for j in range(26):
        if random.random() < 0.25:
            continue
        x = (j - 12.5) * 0.81 + uniform(-0.13, 0.13)
        y = 0.6 + i * 0.5
        z = 4 - i + uniform(-0.125, 0.125)
        b.beam(
            (x, y, z),
            (x, y + 0.77, z),
            0.25,
            pick([blue, white, orange, red, "182838", "c3b578", "105ca3"]),
            5,
            0.29,
        )
        b.beam(
            (x, y + 0.78, z),
            (x, y + 1.07, z),
            0.162,
            pick(["7a4129", "c8885d", "e6ad89", "30231d"]),
            5,
            0.134,
        )
b.save("Stand")

layout = {}


def add(name, pos, rot=0, sx=1, sy=1, sz=1):
    layout.setdefault(name, []).append([round(v, 3) for v in (*pos, rot, sx, sy, sz)])


def put(name, s, d, h=0, rot=0, sx=1, sy=1, sz=1):
    add(name, point(s, d, h), -line(s)[3] + rot, sx, sy, sz)


def edge(name, s, d, **kw):
    put(name, s, d, rot=pi / 2 if d < 0 else -pi / 2, **kw)


for s, k in shops:
    edge("Store", s, 8.48 * k)
for s in (0, 326, 804, 1186, 1398, 1886):
    put("Gate", s, 0)
for k in [-1, 1]:
    for s in range(12, 2000, 24):
        if 575 < s < 738 or min(abs(s - i) for i in [0, 326, 804, 1186, 1398, 1886, 1492, 1652]) < 4:
            continue
        if any(k == side and abs(s - i) < 4.5 for i, side in shops):
            continue
        edge("Lamp", s, k * (10.14 if 1416 < s < 1780 else 10.74))
    for i in range(0, 2000, 12):
        if 565 < i < 738 or 1408 < i < 1796:
            continue
        if k < 0 and (i < 58 or i > 1936):
            continue
        if i % 36 == 0 and 254 < i < 1160:
            continue
        sc = uniform(0.86, 1.24)
        put(
            "Palm" if i < 306 or i > 1184 else "Tree",
            i,
            k * uniform(12.51, 14.4),
            0,
            uniform(-pi, pi),
            sc,
            sc * uniform(0.85, 1.34),
            sc,
        )
    for start in [-68, 35, 286, 740, 1130, 1340, 1830]:
        for j in range(8):
            if any(k == side and abs(start + j * 5.25 - i) < 4.1 for i, side in shops):
                continue
            put("Flag", start + j * 5.25, k * 10.18, 0, pi * 0.22 * k, 1, 1 + uniform(-0.15, 0.15))
for s in [-42, -18, 6, 30]:
    edge("Stand", s, -16.2)
add("Wheel", (-37, -0.3, -133), 0.565)
b = Shape()
b.box(-32, -1.69, -134, 42, 3.29, 26, "a6876b", 0.565)
b.box(254, -4, -70, 546, 7.6, 560, "808578")
b.box(454, -4, 128, 165, 7.55, 350, "98a18e")
for pos in [-86, -55, 23, 67, 111, 145]:
    b.box(-41, -0.66, pos, 47, 1.08, 3.3, "99705a")
    for i in range(3):
        for j in [-1, 1]:
            if random.random() < 0.87:
                add("Boat", (-29 - i * 12, -1.62, pos + 8.1 * j), -j * 0.37, 1, uniform(0.88, 1.24))
for z in [91, 122, 151]:
    add("Crane", (-13, 0, z), -1.42)
for i in range(42):
    x = uniform(16, 347)
    z = pick([uniform(221, 233), uniform(282, 383)])
    add("Boat", (x, -1.62, z), uniform(-2, 2), 1.37, 1.29, 1.46)
b.save("Quay")


# Расставляем фасады вдоль полотна, оставляя вид на порт и реку.
footprints = []


def block(x, y, z, theta, radius, names):
    if any((x - a) ** 2 + (z - b) ** 2 < (radius + r) ** 2 for a, b, r in footprints):
        return
    if not (-18 < x < 485 and -326 < z < 208 and (x > 8 or z < -195)):
        return
    if any((x - a) ** 2 + (z - b) ** 2 < (13.5 + radius) ** 2 for a, b in axis):
        return
    footprints.append((x, z, radius))
    name = pick(names)
    scale = radius / 11.38
    add(name, (x, y - 0.31, z), theta, scale, uniform(0.77, 1.21), scale * 0.99)


axis = [(x, z) for x, _, z in (point(s) for s in range(0, LAP, 6))]
plaza = ["Arc", "Sky", "Jet", "Crown", "Arc", "Sky"]
avenue = ["Hotel", "Riviera", "Market", "Hotel"]
for side in [1, -1]:
    for s in range(-175, 1416, 24):
        if 578 < s < 746 or side < 0 and (s < 208 or s > 1156):
            continue
        x, y, z = point(s, side * uniform(26.9, 30.2))
        block(
            x,
            y,
            z,
            -line(s)[3] - side * pi / 2,
            uniform(10.3, 12.7),
            plaza if 228 < s < 565 or 758 < s < 1080 else avenue,
        )
for x in range(44, 515, 35):
    for z in range(-345, 194, 35):
        if random.random() < 0.54:
            continue
        block(
            x + uniform(-3, 3),
            0,
            z + uniform(-4, 4),
            pick([0, pi / 2]),
            uniform(10.8, 14.61),
            plaza if z < -106 or x > 202 else avenue,
        )
# Уступы над тоннелем.
b = Shape()
for j in range(28):
    s = 600 + j * 4.15
    x, y, z = point(s, -uniform(28, 69))
    b.beam(
        (x, -3, z),
        (x, uniform(13, 52), z),
        uniform(18, 26),
        pick(["556543", "54604a", "615c50", "6b7256"]),
        9,
        uniform(6, 12),
    )
for i in range(12):
    loc(b, 595 + i * 11, 0, 9.43, 23, 1.05, 13, "697f46")
    for j in range(5):
        put(
            "Tree",
            598 + i * 11 + uniform(-4, 4),
            uniform(-9.95, 9.95),
            9.78,
            uniform(-2, 2),
            1.37,
            uniform(0.78, 1.82),
            1.37,
        )
b.save("Cliffs")
# Низкие террасы за пальмами дают прямой свет на стартовой прямой.
# Выбор после генерации кварталов сохраняет координаты остальных зданий.
park = random.Random(5461)
terraces = {(26, -88), (30, -112), (66, -250), (40, -236), (42, -278)}
for kind in ["Hotel", "Arc", "Crown"]:
    for row in layout[kind][:]:
        if (round(row[0]), round(row[2])) in terraces or (kind == "Hotel" and 20 < row[0] < 34 and -95 < row[2] < -81):
            layout[kind].remove(row)
            row[5] = 0.79 if row[2] > -170 else 1.05
            layout["Market" if row[2] > -170 else "Riviera"].append(row)
for row in layout["Palm"]:
    if 9 < row[0] < 20 and -150 < row[2] < 0:
        row[5] = round(row[5] * 1.16, 3)
for k in [-1, 1]:
    # Невысокие кусты за оградой. Кроны до 1.4 м ловят скользящий свет.
    for i in range(90, 211, 3):
        if i % 23 < 4:
            continue
        put("TreeLow", i, k * 11.92, 0, park.uniform(-pi, pi), 0.44, park.uniform(0.14, 0.19), 0.76)
    # Тенистый бульвар на подъезде к кварталу с башнями.
    for i in range(222, 421, 12):
        if abs(i - 326) < 6 or any(k == side and abs(i - s) < 6 for s, side in shops):
            continue
        sc = park.uniform(1.05, 1.48)
        put("Tree", i, k * park.uniform(12.1, 13.9), 0, park.uniform(-pi, pi), sc, sc * 1.33, sc)

# Две облегчённые кроны. Силуэт важен и на расстоянии, и в тени.
b = Shape()
b.beam((0, -0.25, 0), (0.09, 3.8, 0), 0.21, "503d2c", 6, 0.086)
for i in range(7):
    phase = i * 2.399
    x = sin(phase) * (1.45 - i * 0.203)
    z = cos(phase) * (1.45 - i * 0.203)
    h = 3.55 + i * 0.45
    c = park.choice(["4c6b21", "597828", "658533", "426422", "6e8e31"])
    b.beam((x, h - 1.38, z), (x, h, z), 0.26, shade(c, 0.65), 6, 1.48)
    b.beam((x, h, z), (x + .16, h + 1.31, z), 1.48, c, 6, 0.62)
b.save("TreeLow")
b = Shape()
b.beam((0, -.2, 0), (0.12, 4.5, 0.17), .235, "86624b", 6, .157)
b.beam((.12, 4.5, .17), (.008, 8.82, .336), .157, "86624b", 6, .11)
for i in range(17):
    a = 2.399 * i
    u, v = Vector((cos(a), 0, sin(a))), Vector((-sin(a), 0, cos(a)))
    start = Vector((0, 8.82, .336))
    mid = start + u * 2.2 + Vector((0, 1.39 - i * .12, 0))
    tip = start + u * (3.4 + (i % 4) * .32) + Vector((0, 1 - i * .248, 0))
    c = park.choice(["586f20", "547426", "34612a", "688830", "39692b"])
    for k in (-1, 1):
        edge = mid + k * .64 * v - Vector((0, .246, 0))
        b.face([start, mid, edge], c)
        b.face([tip, edge, mid], shade(c, .85))
b.save("PalmLow")
(ROOT / "src/city-layout.json").write_text(json.dumps(layout, separators=(",", ":")) + "\n")
# Только уникальные сетки в GLB. Для браузера матрицы берутся из city-layout.json.
target = Path("harbor-raw.glb").resolve()
bpy.ops.export_scene.gltf(
    filepath=str(target),
    export_format="GLB",
    export_animations=False,
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_cameras=False,
    export_lights=False,
)
print(
    "RESULT",
    len(models),
    "mesh types",
    len(footprints),
    "buildings",
    sum(len(l) for l in layout.values()),
    "instances",
    target.stat().st_size,
)
subprocess.run(
    [
        "node_modules/.bin/gltfpack",
        "-i",
        str(target),
        "-o",
        str(OUT / "harbor.glb"),
        "-kn",
        "-kv",
        "-vp",
        "16",
        "-vtf",
    ],
    check=True,
)
layout["Window"] = layout["Store"]
# Полный редактируемый проект с общими мешами, солнцем и камерой.
for name, rows in layout.items():
    for x, y, z, a, sx, sy, sz in rows:
        instance = bpy.data.objects.new(name, models[name].data)
        instance.location = (x, -z, y)
        instance.rotation_euler[2] = a
        instance.scale = (sx, sz, sy)
        scene.collection.objects.link(instance)
lib = bpy.data.collections.new("Catalog")
scene.collection.children.link(lib)
for name, obj in models.items():
    if name not in ["Walk", "Road", "Bridge", "Tunnel", "Neon", "Quay", "Cliffs"]:
        lib.objects.link(obj)
        scene.collection.objects.unlink(obj)
lib.hide_render = True
lib.hide_viewport = True
# Вода в игре заменяется шейдером.
b = Shape()
b.box(90, -2.16, -70, 2400, 1.2, 2400, "1f9caf")
b.save("Water")
scene.world = bpy.data.worlds.new("Port")
scene.world.color = (0.37, 0.41, 0.62)
bpy.ops.object.light_add(type="SUN", location=(26, 97, 18))
bpy.context.object.rotation_euler = Vector((-sin(pi / 12), -cos(pi / 12), -math.tan(pi / 18))).to_track_quat("-Z", "Y").to_euler()
bpy.context.object.data.energy = 4.8
bpy.context.object.data.color = (1, 0.58, 0.32)
bpy.ops.object.camera_add(location=(-240, -347, 301))
scene.camera = bpy.context.object
scene.camera.rotation_euler = (
    (Vector((160, 50, 5)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
)
scene.camera.data.lens = 34
# Файлы текстур CC0 лежат рядом с временным экспортом.
scene.view_settings.view_transform = "Standard"
for src, dst in [
    ("belfast.hdr", "lagoon.hdr"),
    ("asphalt.jpg", "asphalt.webp"),
    ("normal.jpg", "tarmac.webp"),
]:
    image = bpy.data.images.load(str(Path(src).resolve()))
    settings = scene.render.image_settings
    if src.endswith(".hdr"):
        image.scale(1280, 640)
        image.file_format = "HDR"
        image.filepath_raw = str(OUT / dst)
        image.save()
    else:
        settings.file_format = "WEBP"
        settings.color_mode = "RGB"
        settings.quality = 89
        image.save_render(filepath=str(OUT / dst), scene=scene)
    print("RESULT", dst, (OUT / dst).stat().st_size)
    bpy.data.images.remove(image)
roadmat = mat("Asphalt")
roadmat.node_tree.links.clear()
bs = next(n for n in roadmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
out = next(n for n in roadmat.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
roadmat.node_tree.links.new(bs.outputs[0], out.inputs[0])
bs.inputs["Base Color"].default_value = (0.050, 0.058, 0.068, 1)
models["Road"].data.materials[0] = roadmat
bpy.context.preferences.filepaths.save_version = 0
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        area.spaces.active.region_3d.view_distance = 622
        area.spaces.active.region_3d.view_location = (190, 0, 4)
        area.spaces.active.shading.color_type = "VERTEX"
bpy.ops.wm.save_as_mainfile(filepath=str(SCENES / "port-aurora.blend"), compress=True)
