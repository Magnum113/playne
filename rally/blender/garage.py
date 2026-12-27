"""Подготовка моделей в Blender 4.5 LTS. Исходники и авторы в sources.json.
Запускать в изолированном фоновом процессе. Фронт автомобилей направлен по +Y.
"""

import bpy
import math
import os
import sys
import subprocess
from collections import defaultdict
from pathlib import Path
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/assets"
SCENES = Path(os.environ.get("PLAYNE_SCENES", ROOT / "blender/scenes"))
SCENES.mkdir(parents=True, exist_ok=True)
for path in ("raw", "thumbs"):
    Path(path).mkdir(exist_ok=True)
# Материалы и узлы пронумерованы в порядке обхода при импорте GLB.
# Длина, азимут носа, маска шин и детали, которые вращаются со ступицей.
# @ обозначает индексы объектов, остальные числа — индексы материалов.
spec = {
    "ferrari": (
        "ferrari",
        4.53,
        90,
        [8],
        "@20:51",
        "ed280e",
        {
            "Paint": [14],
            "Glass": [9],
            "Lamp": [4],
            "Tail": [1],
            "Alloy": [3, 10, 5],
            "Red": [0],
            "Gold": [16],
        },
        [6, 11],
        0.22,
    ),
    "bmw": (
        "f1b00ff",
        4.58,
        -90,
        [21],
        [11, 18, 19, 20, 21],
        "205ad7",
        {
            "Paint": [4, 17],
            "Glass": [22, 24],
            "Lens": [6, 9, 10, 28, 29],
            "Lamp": [7, 27],
            "Tail": [34, 35, 36],
            "Alloy": [0, 1, 5, 11, 13, 14, 15, 16, 18, 19, 20, 26, 37],
            "Tyre": [21],
            "Black": [8, 25],
        },
        [30, 31, 32, 33, 38],
        0.058,
    ),
    "mercedes": (
        "661dcab",
        4.55,
        -164,
        [20],
        [5, 6, 7, 20],
        "d9dfdf",
        {
            "Paint": [1],
            "Glass": [26],
            "Black": [2, 3, 4, 27],
            "Red": [5],
            "Tyre": [20],
            "Tail": [10, 11, 18, 29],
            "Lens": [16, 24, 28],
            "Lamp": [13, 22],
            "Alloy": [6, 7, 8, 9, 12, 14, 17, 23, 25],
        },
        [0],
        0.24,
    ),
    "lamborghini": (
        "e6a7d7e",
        4.34,
        90,
        [18],
        [16, 18, 24, 25],
        "ffac00",
        {
            "Paint": [1],
            "Glass": [15],
            "Tail": [3, 9],
            "Lens": [8, 10],
            "Lamp": [20],
            "Black": [0, 12, 14, 19, 4],
            "Alloy": [11, 13, 16, 24],
            "Red": [25],
            "Tyre": [18],
            "Gold": [17],
        },
        [],
        0.55,
    ),
    "porsche": ("ee69c47", 4.52, -90, "@3", "@3", "2ac6e8", {"Glass": [1], "Livery": [0]}, [], 0.17),
    "mclaren": (
        "d805bec",
        4.76,
        -90,
        [10],
        [10, 11, 12, 13, 14, 15],
        "ff6509",
        {
            "Livery": [0],
            "Glass": [34],
            "Black": [1, 2, 3, 6, 16, 18, 19, 20, 21, 24, 25, 32, 36],
            "Lamp": [8],
            "Lens": [7, 9, 26],
            "Tail": [28, 29, 30, 31],
            "Alloy": [4, 5, 11, 12, 13, 17, 33, 37],
            "Tyre": [10],
            "Red": [14],
            "White": [15],
        },
        [],
        0.68,
    ),
    "audi": (
        "18686ee",
        4.60,
        180,
        [12],
        [10, 11, 12, 13],
        "ebf0f3",
        {
            "Livery": [0],
            "Black": [1, 2, 3, 6],
            "Red": [4, 10],
            "Glass": [5],
            "Tail": [7],
            "Lamp": [8],
            "Lens": [9],
            "Tyre": [12],
            "Alloy": [11, 13],
        },
        [],
        0.42,
    ),
    "viper": (
        "feb6d71",
        4.46,
        0,
        [17],
        [16, 17, 26, 27],
        "a3eb19",
        {
            "Paint": [7],
            "Glass": [9, 12, 13, 15],
            "Alloy": [1, 16, 23, 26],
            "Tail": [11],
            "Lamp": [2, 4, 5],
            "Tyre": [17],
            "Black": [0, 3, 8, 18, 20],
            "Red": [27],
            "Lens": [10],
        },
        [],
        0.32,
    ),
    "nissan": (
        "ff8fb22",
        4.58,
        -90,
        [11],
        [11, 12],
        "7257f0",
        {
            "Paint": [0],
            "Glass": [4],
            "Tail": [2, 14],
            "Lamp": [1],
            "Alloy": [8, 12],
            "Tyre": [11],
            "Black": [7, 9],
            "Badges": [5],
        },
        [],
        0.78,
    ),
    "formula": (
        "9e0e706",
        5.38,
        90,
        "@44,45",
        [2],
        "f1281a",
        {"Livery": [3], "Hardware": [2], "Aero": [1], "Digits": [0]},
        [],
        1.0,
    ),
}
palette = {
    "Tyre": ("232327", 0.68, 0),
    "Alloy": ("a7afb9", 0.23, 0.85),
    "Black": ("272b31", 0.31, 0.55),
    "Red": ("db2915", 0.28, 0.5),
    "Tail": ("a4040a", 0.19, 0.45),
    "Lamp": ("e5f4ff", 0.22, 0.58),
    "White": ("eaedf0", 0.34, 0.1),
    "Glass": ("13212f", 0.09, 0.54),
    "Lens": ("abbacc", 0.12, 0.23),
    "Gold": ("ebae2c", 0.21, 0.71),
    "Trim": ("14191f", 0.56, 0.12),
}


def proc_array(seq, attr, size, dtype=np.float32):
    buf = np.empty(len(seq) * size, dtype=dtype)
    seq.foreach_get(attr, buf)
    return buf.reshape((-1, size))


def load_object(o, names, j):
    m = o.data
    xyz = proc_array(m.vertices, "co", 3)
    mat = np.array(o.matrix_world)
    xyz = xyz @ mat[:3, :3].T + mat[:3, 3]
    assert len(m.loops) == 3 * len(m.polygons), o.name
    indices = proc_array(m.loops, "vertex_index", 1, np.int32).reshape((-1, 3))
    normals = proc_array(m.corner_normals, "vector", 3) @ np.linalg.inv(mat[:3, :3])
    normals /= np.maximum(1e-8, np.linalg.norm(normals, axis=1)[:, None])
    tex = m.uv_layers.active
    uv = proc_array(tex.data, "uv", 2) if tex else np.zeros((len(m.loops), 2))
    if np.linalg.det(mat[:3, :3]) < 0:
        indices = indices[:, ::-1]
        uv = uv.reshape((-1, 3, 2))[:, ::-1, :].reshape((-1, 2))
        normals = normals.reshape((-1, 3, 3))[:, ::-1, :].reshape((-1, 3))
    materials = [slot.material for slot in o.material_slots] or [None]
    assert len(materials) == 1, (o.name, len(materials))
    imat = names.index(materials[0])
    return j, imat, xyz, indices, normals, uv


def select(rule, j, mat):
    if isinstance(rule, str):
        items = rule[1:]
        if ":" in items:
            a, b = items.split(":")
            return int(a) <= j < int(b)
        return str(j) in items.split(",")
    return mat in rule


def linear(h):
    return [pow(int(h[k : k + 2], 16) / 255, 2.2) for k in (0, 2, 4)]


def get_material(tag, paint, source):
    mat = bpy.data.materials.new("Race_" + tag)
    mat.use_nodes = True
    tree = mat.node_tree
    bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    c, rough, metal = palette.get(tag, (paint if tag == "Paint" else "ffffff", 0.24, 0.39))
    bs.inputs["Base Color"].default_value = linear(c) + [1.0]
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = rough
    if tag in ("Paint", "Livery"):
        bs.inputs["Coat Weight"].default_value = 0.8
        bs.inputs["Coat Roughness"].default_value = 0.125
    if tag == "Lens":
        bs.inputs["Alpha"].default_value = 0.15
        mat.surface_render_method = "BLENDED"
    if tag in ("Tail", "Lamp"):
        bs.inputs["Emission Color"].default_value = linear(c) + [1.0]
        bs.inputs["Emission Strength"].default_value = 1.5 if tag == "Tail" else 0.7
    if tag in ("Livery", "Hardware", "Aero", "Digits", "Badges"):
        src = source.node_tree
        inp = next(n for n in src.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"]
        imgs = [q.from_node.image for q in inp.links if q.from_node.type == "TEX_IMAGE"]
        if not imgs:
            imgs = [
                n.image
                for n in src.nodes
                if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB"
            ]
        if imgs:
            img = imgs[0]
            max_size = 1536 if tag == "Livery" else 768
            if max(img.size) > max_size:
                scale = max_size / max(img.size)
                img.scale(*[int(v * scale) for v in img.size])
            tex = tree.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tree.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
        else:
            bs.inputs["Base Color"].default_value = inp.default_value[:]
    return mat


def assemble(role, chunks, group_materials, pivot):
    loc = np.array(pivot, dtype=np.float32)
    used = list(dict.fromkeys(t[0] for t in chunks))
    mats = []
    verts = []
    faces = []
    uvs = []
    norms = []
    index = 0
    for tag, pos, tri, nor, uv in chunks:
        keys, ind = np.unique(tri.ravel(), return_inverse=True)
        verts.append(pos[keys] - loc)
        faces.append(ind.reshape((-1, 3)) + index)
        index += len(keys)
        uvs.append(uv.reshape((-1, 2)))
        norms.append(nor.reshape((-1, 3)))
        mats.extend([used.index(tag)] * len(tri))
    mesh = bpy.data.meshes.new(role + "Mesh")
    for tag in used:
        mesh.materials.append(group_materials[tag])
    mesh.vertices.add(index)
    mesh.vertices.foreach_set("co", np.concatenate(verts).astype(np.float32).ravel())
    mesh.loops.add(len(mats) * 3)
    mesh.loops.foreach_set("vertex_index", np.concatenate(faces).astype(np.int32).ravel())
    mesh.polygons.add(len(mats))
    mesh.polygons.foreach_set("loop_start", np.arange(len(mats), dtype=np.int32) * 3)
    mesh.polygons.foreach_set("material_index", np.asarray(mats, dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mats), dtype=np.bool_))
    mesh.update()
    if any(tag in used for tag in ("Livery", "Hardware", "Aero", "Digits", "Badges")):
        mesh.uv_layers.new(name="Atlas").data.foreach_set(
            "uv", np.concatenate(uvs).astype(np.float32).ravel()
        )
    mesh.normals_split_custom_set(np.concatenate(norms).tolist())
    obj = bpy.data.objects.new(role, mesh)
    obj.location = tuple(loc)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def accents(key, materials):
    """Отдельные съёмные детали. Высоту стоек берём непосредственно с кузова."""
    from mathutils.bvhtree import BVHTree

    body = bpy.data.objects["Body"]
    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())

    def hit(x, y, z, axis):
        return bvh.ray_cast(Vector((x, y, z)), Vector(axis), 10.0)[0]

    def material(tag):
        if tag not in materials:
            materials[tag] = get_material(tag, "e74304", None)
        return materials[tag]

    parts = []

    def part(o, tag):
        o.data.materials.append(material(tag))
        parts.append(o)
        return o

    def box(tag, pos, dims, angle=0):
        bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
        o = part(bpy.context.object, tag)
        o.scale = dims
        o.rotation_euler.x = angle
        return o

    def ball(tag, pos, dims):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, location=pos)
        o = part(bpy.context.object, tag)
        o.scale = dims
        for p in o.data.polygons:
            p.use_smooth = True
        return o

    def bundle(name):
        bpy.ops.object.select_all(action="DESELECT")
        for p in parts:
            p.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = name
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
        parts.clear()

    if key == "formula":
        ball("Black", (-0.02, 0.04, 0.69), (0.225, 0.285, 0.23))
        ball("Gold", (-0.02, 0.07, 0.921), (0.154, 0.183, 0.16))
        ball("Glass", (-0.02, 0.133, 0.934), (0.159, 0.153, 0.083))
        ball("Red", (-0.02, 0.10, 1.022), (0.116, 0.139, 0.06))
        box("Tail", (-0.02, -2.36, 0.34), (0.105, 0.058, 0.094))
        bundle("Driver")
        return
    plates = {
        "ferrari": 0.62,
        "bmw": 0.735,
        "nissan": 0.595,
        "lamborghini": 0.55,
        "mercedes": 0.48,
        "viper": 0.52,
        "mclaren": 0.475,
    }
    if key in plates:
        z = plates[key]
        pts = [hit(x, -4, h, (0, 1, 0)) for x in (-0.17, 0, 0.17) for h in (z - 0.044, z, z + 0.044)]
        y = min([p.y for p in pts if p and p.y < -1.65] or [-2.15]) - 0.017
        box("Alloy", (0, y, z), (0.446, 0.042, 0.118))
        box("Black", (0, y - 0.022, z), (0.425, 0.009, 0.101))
        # Номерная табличка с объёмными буквами. Каждая строка задаёт контур буквы.
        glyphs = [
            "111101111100100",
            "100100100100111",
            "010101111101101",
            "101101010010010",
            "101111111111101",
            "111100110100111",
        ]
        for k, g in enumerate(glyphs):
            for m, p in enumerate(g):
                if p == "1":
                    box(
                        "White",
                        ((k - 2.5) * 0.057 + (m % 3 - 1) * 0.013, y - 0.028, z + (2 - m // 3) * 0.013),
                        (0.0139, 0.004, 0.0138),
                    )
    # Фонари: повторяющиеся тонкие полосы ложатся по изогнутой крышке багажника.
    lights = {
        "mercedes": (0.4, 0.79, 0.713, 0.019),
        "lamborghini": (0.47, 0.734, 0.814, 0.023),
        "bmw": (0.394, 0.72, 0.824, 0.027),
        "porsche": (0.03, 0.785, 0.803, 0.018),
        "viper": (0.447, 0.748, 0.685, 0.025),
        "mclaren": (0.375, 0.845, 0.641, 0.018),
        "audi": (0.49, 0.816, 0.686, 0.021),
    }
    if key in lights:
        x0, x1, z, h = lights[key]
        for s in (-1, 1):
            count = 12 if key == "porsche" else 7
            for i in range(count):
                x = s * (x0 + (x1 - x0) * (i + 0.5) / count)
                p = hit(x, -4, z, (0, 1, 0))
                if not p or p.y > -1.67:
                    continue
                piece = box("Tail", (x, p.y - 0.008, z), ((x1 - x0) * 1.01 / count, 0.022, h))
                prev = hit(x - 0.007, -4, z, (0, 1, 0))
                nxt = hit(x + 0.007, -4, z, (0, 1, 0))
                if prev and nxt:
                    piece.rotation_euler.z = math.atan2(nxt.y - prev.y, 0.014)
    if key == "lamborghini":
        for s in (-1, 1):
            for i in range(5):
                x = s * (0.646 + i * 0.033)
                y = 1.94 - i * 0.057
                p = hit(x, y, 3, (0, 0, -1))
                if p:
                    ball("Lamp", (x, y, p.z + 0.008), (0.023, 0.026, 0.008))
    if parts:
        bundle("Details")
    config = {
        "ferrari": (-1.94, 1.164, 0.425, 0.88),
        "bmw": (-2.02, 1.226, 0.50, 0.84),
        "mercedes": (-1.891, 1.102, 0.448, 0.89),
        "lamborghini": (-1.89, 1.125, 0.51, 0.925),
        "viper": (-1.88, 1.192, 0.43, 0.88),
    }
    if key not in config:
        return
    y, z, t, w = config[key]
    # Профилированное антикрыло, парные пилоны, законцовки и накладка на кромке.
    box("Black", (0, y, z), (2 * w, 0.215, 0.035), -0.135)
    box("Black", (0, y - 0.103, z + 0.029), (2 * w, 0.029, 0.039), -0.32)
    for s in (-1, 1):
        p = hit(s * t, y + 0.07, 3, (0, 0, -1))
        base = p.z - 0.033 if p else z - 0.34
        box("Black", (s * t, y + 0.038, (base + z) / 2), (0.037, 0.095, z - base + 0.014), 0.215)
        box("Black", (s * w, y - 0.008, z - 0.003), (0.021, 0.317, 0.133), -0.20)
        box("Paint", (s * w * 1.013, y - 0.008, z + 0.023), (0.012, 0.29, 0.026), -0.20)
    bundle("Wing")


def build(key):
    source, length, heading, tyres, wheels, paint, groups, discard, simplify = spec[key]
    path = Path("real/" + source + ".glb").resolve()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    originals = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    materials = list(dict.fromkeys(m.material for o in originals for m in o.material_slots))
    objects = [load_object(o, materials, j) for j, o in enumerate(originals)]
    groups = {i: k for k, indices in groups.items() for i in indices}
    objects = [q for q in objects if q[1] not in discard]

    def wheel_faces(j, m):
        return select(tyres, j, m) and not (key == "ferrari" and j < 20)

    rubber = np.concatenate([q[2] for q in objects if wheel_faces(*q[:2])])
    # Направление движения определяем по центрам передней и задней оси.
    forward = np.array([math.cos(math.radians(heading)), math.sin(math.radians(heading)), 0])
    center = (rubber.min(0) + rubber.max(0)) / 2
    front = (rubber - center) @ forward > 0

    def mid(points):
        return (points.min(0) + points.max(0)) * 0.5

    delta = mid(rubber[front]) - mid(rubber[~front])
    delta[2] = 0
    delta /= np.linalg.norm(delta)
    right = np.cross(delta, [0, 0, 1])
    rot = np.column_stack([right, delta, [0, 0, 1]])
    allpts = np.concatenate([o[2] @ rot for o in objects])
    low = allpts.min(0)
    high = allpts.max(0)
    scale = length / (high[1] - low[1])
    origin = mid(allpts)
    origin[0] = mid(rubber @ rot)[0]
    origin[2] = rubber[:, 2].min()
    tyres = (rubber @ rot - origin) * scale
    pivots, alignment = {}, {}
    for i, mask in zip(("F", "R"), (front, ~front)):
        for s in (-1, 1):
            points = tyres[mask & (tyres[:, 0] * s > 0)]
            pivot = mid(points)
            tag = "Wheel" + i + ("L" if s < 0 else "R")
            # В некоторых исходниках руль уже вывернут. Восстанавливаем ось
            # ступицы по облаку точек покрышки и направляем её вдоль X.
            _, axes = np.linalg.eigh(np.cov(points.T))
            axis = axes[:, 0] * np.sign(axes[0, 0])
            rotation = np.array(Vector(axis).rotation_difference(Vector((1, 0, 0))).to_matrix()).T
            pts = (points - pivot) @ rotation
            offset = mid(pts)
            half = np.ptp(pts, axis=0) * 0.5
            # Приводим шины с запечённым сжатием в пятне контакта к круглому профилю.
            scale_y = half[2] / half[1]
            assert 0.88 < scale_y < 1.12, (key, tag, half)
            alignment[tag] = (pivot, rotation, offset, scale_y)
            pivots[tag] = np.array([pivot[0], pivot[1], half[2]])
    sections = defaultdict(list)
    used = {}
    for j, m, points, tris, norm, uv in objects:
        tag = groups.get(m, "Trim")
        if tag not in used:
            used[tag] = get_material(tag, paint, materials[m])
        points = (points @ rot - origin) * scale
        normal = (norm @ rot).reshape((-1, 3, 3))
        uv = uv.reshape((-1, 3, 2))
        center = points[tris].mean(1)
        isWheel = select(wheels, j, m)
        section = "Body"
        if key == "ferrari" and j >= 20:
            isWheel = points[:, 2].max() < 0.83 and np.abs(points[:, 0]).min() > 0.38
        if key == "bmw":
            # Хром кузова и дисков имеет общий материал.
            isWheel = isWheel and 48 <= j <= 120 and j != 78
        if key == "formula":
            isWheel = j in {22, 23, 24, 26, 44, 45}
        if key == "ferrari":
            # FBX содержит копии лицевых полигонов с обратной нормалью.
            # Оставляем один слой до упрощения геометрии, иначе поверхности мерцают.
            _, ids = np.unique(np.round(points, 5), axis=0, return_inverse=True)
            signature = np.sort(ids.reshape(-1)[tris], axis=1)
            signs = ((center - [0, 0, 0.52]) * [1.9, 0.55, 2.7] * normal.mean(1)).sum(1)
            order = np.argsort(-signs)
            _, ids = np.unique(signature[order], axis=0, return_index=True)
            keep = np.sort(order[ids])
            tris = tris[keep]
            normal = normal[keep]
            uv = uv[keep]
            center = center[keep]
        if key == "mercedes" and m == 28:
            mask = (np.abs(center[:, 1]) < 1.53) & (center[:, 2] > 0.69)
            if mask.any():
                sections["Body"].append(("Glass", points, tris[mask], normal[mask], uv[mask]))
                tris, normal, uv, center = tris[~mask], normal[~mask], uv[~mask], center[~mask]
        if not len(tris):
            continue
        if key == "mclaren" and m == 32:
            section = "Wing"
        if key == "formula" and j == 47:
            section = "Wing"
        if key == "porsche" and j in [0, 12]:
            section = "Wing"
        if key == "viper" and m in [22, 23]:
            section = "Mirror"
        if not isWheel:
            sections[section].append((tag, points, tris, normal, uv))
            continue
        left = np.ones(len(tris), dtype=bool)
        for wh, pv in pivots.items():
            match = (center[:, 0] * pv[0] > 0) & (center[:, 1] * pv[1] > 0)
            if match.any():
                pivot, rotation, offset, scale_y = alignment[wh]
                local = (points - pivot) @ rotation - offset
                local[:, 1] *= scale_y
                # Части подвески и наружная отделка с тем же материалом
                # остаются на кузове. Не разрезаем треугольники на границе.
                inside = (np.abs(local[:, 0]) < 0.232) & (
                    np.linalg.norm(local[:, 1:], axis=1) < pv[2] * 1.04
                )
                match &= inside[tris].all(axis=1)
                if not match.any():
                    continue
                left &= ~match
                normals = normal[match] @ rotation
                normals[:, :, 1] /= scale_y
                normals /= np.maximum(1e-8, np.linalg.norm(normals, axis=2, keepdims=True))
                part = "Caliper" + wh[-2:] if tag == "Red" else wh
                sections[part].append((tag, local + pv, tris[match], normals, uv[match]))
        if left.any():
            sections["Body"].append((tag, points, tris[left], normal[left], uv[left]))
    for o in list(bpy.context.scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for role, parts in sections.items():
        pivot = pivots.get(role.replace("Caliper", "Wheel"))
        if pivot is None:
            pivot = mid(np.concatenate([t[1] for t in parts])) if role != "Body" else [0, 0, 0]
        assemble(role, parts, used, pivot)
    assert "Body" in sections and all(w in sections for w in pivots)
    bpy.context.view_layer.update()
    accents(key, used)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.file.pack_all()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(SCENES / (key + ".blend")), compress=True)
    raw = Path("raw/" + key + ".glb").resolve()
    bpy.ops.export_scene.gltf(
        filepath=str(raw),
        export_format="GLB",
        export_animations=False,
        export_image_format="WEBP",
        export_image_quality=90,
        export_yup=True,
    )
    final = OUT / ("gt-" + key + ".glb")
    cmd = [
        "node_modules/.bin/gltfpack",
        "-i",
        str(raw),
        "-o",
        str(final),
        "-kn",
        "-km",
        "-vp",
        "14",
        "-vn",
        "8",
        "-vt",
        "12",
    ]
    if simplify < 1:
        cmd += ["-si", str(simplify), "-sp", "-sa"]
    subprocess.run(cmd, check=True)
    print(
        "RESULT",
        key,
        np.round((high - low) * scale, 3),
        np.round(pivots["WheelFL"], 3),
        np.round(pivots["WheelRL"], 3),
        int(final.stat().st_size / 1024),
        flush=True,
    )


for name in sys.argv[sys.argv.index("--") + 1 :] or spec:
    build(name)
