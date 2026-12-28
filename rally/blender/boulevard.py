"""Лиственные деревья и пальмы. Blender 4.5, CPU Cycles, gltfpack в PATH.

Ортографическая камера запекает ветви с отдельными листьями в четыре
полосы атласа. Полигональные модели хранят только крону, ствол и UV.
Все размеры в метрах. Совместимо с исходными матрицами Порта Аврора.
"""

import subprocess
import tempfile
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector as V

root = Path(__file__).resolve().parents[1]
assets = root / "src" / "assets"
scenes = root / "blender" / "scenes"
scenes.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1586)
rnd = rng.uniform


class Surface:
    def __init__(self):
        self.pos, self.uv, self.faces, self.colors = [], [], [], []

    def facet(self, coords, colors, uv=None):
        k = len(self.pos)
        self.pos.extend(coords)
        self.faces.append(range(k, k + len(coords)))
        self.colors.extend(colors)
        self.uv.extend(uv or [(0, 0)] * len(coords))

    def build(self, label):
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(self.pos, [], self.faces)
        mesh.update()
        assert not mesh.validate(), label
        colors = mesh.color_attributes.new(name="Shade", type="FLOAT_COLOR", domain="POINT")
        for i, col in enumerate(self.colors):
            colors.data[i].color = (*col, 1)
        if label != "Fronds":
            uv = mesh.uv_layers.new(name="UVMap")
            for loop in mesh.loops:
                uv.data[loop.index].uv = self.uv[loop.vertex_index]
        obj = bpy.data.objects.new(label, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def pigment(c, scale):
    return [min(1, x * scale) for x in c]


# The atlas is a render of individual, folded leaf silhouettes and stems.
b = Surface()
for tile in range(4):
    palm = tile == 3
    x0 = -0.75 + 0.5 * tile

    def xy(x, y, z):
        return V((x0 + max(-0.238, min(0.238, x)), min(0.991, max(0.009, y)), z))

    def stem(p, q, w, t, base):
        u = (q - p).normalized()
        v = V((-u.y, u.x, 0)).normalized()
        b.facet(
            [p - v * w, p + v * w, q + v * t, q - v * t],
            [base, pigment(base, 0.6), base, pigment(base, 1.3)],
        )

    def spine(t):
        sway = (0.012 if palm else 0.037) * sin((tile * 1.6 + 2.7) * t)
        return xy(sway, 0.022 + 0.9 * t, 0.017 * t)

    wood = (0.19, 0.175, 0.064) if palm else (0.155, 0.103, 0.057)
    for i in range(14):
        stem(
            spine(i / 14),
            spine((i + 1) / 14),
            0.0085 - i * 0.00047,
            0.008 - (i + 1) * 0.00046,
            wood,
        )

    if palm:
        for i in range(56):
            for side in (-1, 1):
                t = 0.05 + 0.91 * (i + rnd(0, 0.64)) / 56
                p = spine(t)
                z = rnd(0.001, 0.043)
                span = sin(t * pi) ** 0.54
                size = rnd(0.165, 0.228) * span
                reach = rnd(0.108, 0.17) * span + 0.04
                tone = pigment((0.385, 0.604, 0.176), rnd(0.57, 1.29))
                p.z += z
                for j in range(3):

                    def edge(f, delta):
                        return xy(
                            p.x - x0 + side * size * f,
                            p.y + reach * (f * 1.24 - 0.24 * f * f) + delta,
                            p.z + 0.027 * sin(f * pi),
                        )

                    a, c = j / 3, (j + 1) / 3
                    w0 = 0.0077 * (1 - a**3)
                    w1 = 0.0077 * (1 - c**3)
                    b.facet(
                        [edge(a, -w0), edge(a, w0), edge(c, w1), edge(c, -w1)],
                        [pigment(tone, 0.53), tone, pigment(tone, 1.23), pigment(tone, 0.8)],
                    )
        continue

    for j in range(24):
        side = 1 if j % 2 else -1
        t = 0.078 + 0.906 * j / 24
        org = spine(t)
        org.z += rnd(-0.012, 0.025)
        width = (0.033 + rnd(0.111, 0.16) * sin(pi * t) ** 0.54) * side
        ht = min(rnd(0.092, 0.18), 0.929 - org.y)

        def twig(s):
            return xy(
                org.x - x0 + width * s, org.y + ht * (0.64 * s + 0.36 * s * s), org.z + 0.017 * s
            )

        stem(twig(0), twig(0.49), 0.0035, 0.0029, wood)
        stem(twig(0.49), twig(1), 0.0029, 0.00065, wood)
        for k in range(20):
            l = (k + rnd(0.15, 0.83)) / 20
            p = twig(l)
            angle = rnd(-0.41, 0.63) + (pi * 0.78 if k % 2 else -0.7)
            h = rnd(0.034, 0.079)
            r = V((side * cos(angle), sin(angle), 0.19))
            v = V((-side * sin(angle), cos(angle), 0))
            size = rnd(0.013, 0.029)
            nz = rnd(-0.028, 0.051)

            def leaf(a, d, z=0):
                pt = p + a * r * h + v * size * d
                return xy(pt.x - x0, pt.y, pt.z + nz + z)

            c = pigment(
                rng.choice([(0.32, 0.54, 0.153), (0.45, 0.664, 0.22), (0.26, 0.515, 0.126)]),
                (0.52 + 0.6 * t) * rnd(0.65, 1.36),
            )
            for s in (-1, 1):
                b.facet(
                    [
                        leaf(0, 0),
                        leaf(0.34, s * 0.75),
                        leaf(0.67, s * 0.63),
                        leaf(1, 0),
                        leaf(0.52, 0, 0.005),
                    ],
                    [
                        pigment(c, 0.47),
                        pigment(c, 0.83 if s < 0 else 0.6),
                        c,
                        pigment(c, 1.2),
                        pigment(c, 1.46),
                    ],
                )

obj = b.build("Fronds")
scene = bpy.context.scene
m = bpy.data.materials.new("Baked canopy")
m.use_nodes = True
nodes = m.node_tree.nodes
nodes.clear()
col = nodes.new("ShaderNodeVertexColor")
col.layer_name = "Shade"
emission = nodes.new("ShaderNodeEmission")
output = nodes.new("ShaderNodeOutputMaterial")
m.node_tree.links.new(col.outputs[0], emission.inputs[0])
m.node_tree.links.new(emission.outputs[0], output.inputs[0])
obj.data.materials.append(m)
bpy.ops.object.camera_add(location=(0, 0.5, 4))
scene.camera = bpy.context.object
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 2
scene.render.engine = "CYCLES"
scene.cycles.samples = 6
scene.cycles.use_denoising = False
scene.render.threads_mode = "FIXED"
scene.render.threads = 4
scene.render.resolution_x = 1536
scene.render.resolution_y = 768
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 91
scene.view_settings.view_transform = "Standard"
scene.render.filepath = str(assets / "leaf.webp")
bpy.ops.render.render(write_still=True)
obj.hide_render = True
obj.hide_set(True)
bpy.ops.object.select_all(action="DESELECT")

Z = V((0, 0, 1))


def taper(p, q, a, b, n, shade):
    u = (q - p).normalized()
    x = u.orthogonal().normalized()
    y = u.cross(x)
    ring = [x * cos(tau * i / n) + y * sin(tau * i / n) for i in range(n)]
    mid = pigment((0.22, 0.119, 0.052), shade)
    for i, r in enumerate(ring):
        t = ring[i - 1]
        g = pigment(mid, rnd(0.67, 1.05))
        plant.facet(
            [p + a * t, p + a * r, q + b * r, q + b * t], [g, g, mid, mid], [(0.125, 0.46)] * 4
        )


def blade(a, b, c, d, slot, lo, hi, albedo, side=1):
    x = slot * 0.25 + 0.125
    u0 = 0.119 * side if slot != 3 else 0
    u1 = 0.119 if slot != 3 else 0.119 * side
    # In glTF the top row of the leaf image is v=0.
    plant.facet(
        [a, b, c, d],
        [pigment(albedo, 0.65 + lo * 0.45)] * 2 + [pigment(albedo, 0.65 + hi * 0.45)] * 2,
        [(x - u0, lo), (x + u1, lo), (x + u1, hi), (x - u0, hi)],
    )


for low in (False, True):
    rng.seed(8264)
    plant = Surface()
    taper(V((0, 0, -0.25)), V((0.09, 0, 4.52)), 0.176, 0.068, 7, 1)
    taper(V((0.09, 0, 4.52)), V((0.07, 0.06, 6.27)), 0.068, 0.022, 5, 0.9)
    parts = 24 if low else 52
    for i in range(parts):
        h = i / parts
        a = i * 2.39996 + rnd(-0.3, 0.3)
        u = V((cos(a), sin(a), 0))
        v = V((-sin(a), cos(a), 0))
        size = sin(0.71 * pi * h + 0.35) ** 0.73 * rnd(0.81, 1.05)
        end = u * (2.45 * size) + Z * (2.8 + 4.62 * h + rnd(-0.26, 0.24))
        org = Z * (2.97 + h * 2.89)
        elbow = org.lerp(end, 0.53) + Z * 0.13
        if not low and i % 2 == 0:
            taper(org, elbow, 0.045, 0.027, 4, 0.83)
            taper(elbow, elbow.lerp(end, 0.68), 0.027, 0.007, 3, 0.7)
        w = (1.03 if low else 0.87) * rnd(0.79, 1.14)
        color = pigment((0.35, 0.46, 0.255), (0.63 + 0.5 * h) * rnd(0.67, 1.22))
        for axis in (Z + v * 0.47, v - Z * 0.37):
            span = w * axis
            blade(
                org - span * 0.48,
                org + span * 0.48,
                end + span,
                end - span,
                rng.randrange(3),
                0.007,
                0.996,
                color,
            )
    plant.build("TreeLow" if low else "Tree")

    rng.seed(8093)
    plant = Surface()
    segments = 3 if low else 10

    def trunk(t):
        return V((0.36 * sin(t * 3.12), 0.336 * t, 9.04 * t - 0.22))

    for j in range(segments):
        a, b = j / segments, (j + 1) / segments
        taper(
            trunk(a),
            trunk(b),
            0.23 - 0.108 * a,
            0.213 - 0.109 * b,
            6 if low else 7,
            rnd(0.82, 1.19),
        )
    parts = 16 if low else 22
    segments = 2 if low else 5
    for i in range(parts):
        a = i * 2.39996
        u = V((cos(a), sin(a), 0))
        v = V((-sin(a), cos(a), 0))
        length = rnd(3.12, 4.48)
        height = 4.63 - i * 4.16 / parts
        color = pigment((0.32, 0.414, 0.214), (0.86 + 0.24 * cos(i * 4.35)) * rnd(0.82, 1.45))
        width = rnd(0.56, 0.78)

        def mid(t):
            return trunk(1) + u * (t * length) + Z * (height * t - 3.68 * t * t)

        for side in (-1, 1):

            def tip(t):
                return mid(t) + v * width * side - Z * (0.174 + 0.11 * t)

            for k in range(segments):
                a, b = k / segments, (k + 1) / segments
                blade(
                    mid(a),
                    tip(a),
                    tip(b),
                    mid(b),
                    3,
                    0.002 + a * 0.995,
                    0.002 + b * 0.995,
                    color,
                    side,
                )
    plant.build("PalmLow" if low else "Palm")

models = [bpy.data.objects[key] for key in ["Tree", "TreeLow", "Palm", "PalmLow"]]
for model in models:
    model.select_set(True)
with tempfile.TemporaryDirectory() as folder:
    raw = Path(folder) / "trees.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(raw),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_materials="NONE",
        export_normals=True,
        export_animations=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=True,
    )
    subprocess.run(
        [
            "gltfpack",
            "-i",
            str(raw),
            "-o",
            str(assets / "boulevard.glb"),
            "-kn",
            "-kv",
            "-vp",
            "15",
            "-vtf",
        ],
        check=True,
    )
# Arrange the four models for inspection in the editable Blender file.
for i, model in enumerate(models):
    model.location = (i * 12 - 18, 0, 0)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(scenes / "boulevard.blend"), compress=True)
