"""Blender 4.5. Запекание ближней окклюзии в вершины готовых GLB.

python blender/occlusion.py
Читаем уже упакованные сетки в том же порядке, что и GLTFLoader. Blender BVH
проверяет затенение каждой вершины соседними поверхностями. Отдельный файл
не меняет исходные модели, развёртки, лицензии и точки вращения.
"""

import gzip
import json
import struct
from math import cos, sin, sqrt
from pathlib import Path
from time import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

assets = Path(__file__).resolve().parents[1] / "src" / "assets"
bpy.ops.wm.read_factory_settings(use_empty=True)
t0 = time()
formats = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
dimensions = {"SCALAR": 1, "VEC3": 3}
sizes, values = {}, bytearray()


def read_model(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    assert not doc.get("skins")

    def read(index):
        acc = doc["accessors"][index]
        view = doc["bufferViews"][acc["bufferView"]]
        cols = dimensions[acc["type"]]
        offset = 28 + size + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        dtype = np.dtype(formats[acc["componentType"]])
        stride = view.get("byteStride", dtype.itemsize * cols)
        data = np.ndarray(
            (acc["count"], cols),
            dtype=dtype,
            buffer=raw,
            offset=offset,
            strides=(stride, dtype.itemsize),
        )
        if acc.get("normalized"):
            return data.astype(float) / np.iinfo(dtype).max
        return data

    def visit(i, origin, scale):
        node = doc["nodes"][i]
        assert "rotation" not in node and "matrix" not in node
        offset = origin + scale * node.get("translation", np.zeros(3))
        scale = scale * node.get("scale", np.ones(3))
        if "mesh" in node:
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                attrs = prim["attributes"]
                pos = offset + scale * read(attrs["POSITION"])
                normal = read(attrs["NORMAL"]) / scale
                faces = read(prim["indices"]).reshape(-1, 3).astype(np.int32)
                yield pos, normal, faces
        for child in node.get("children", []):
            yield from visit(child, offset, scale)

    return {
        doc["nodes"][i]["name"]: list(visit(i, np.zeros(3), np.ones(3)))
        for i in doc["scenes"][0]["nodes"]
    }


def bvh(meshes):
    verts, indices = [], []
    for pos, _, faces in meshes:
        indices.extend((faces + len(verts)).tolist())
        verts.extend(pos.tolist())
    return BVHTree.FromPolygons(verts, indices, all_triangles=True)


# Cosine-weighted hemisphere, fixed sample order for stable, seam-free bakes.
n = 24
samples = []
for i in range(n):
    r = sqrt((i + 0.5) / n)
    samples.append((r * cos(2.399963 * i), r * sin(2.399963 * i), sqrt(1 - r * r)))


def measure(tree, geom, radius):
    pos, normals, faces = geom
    # A vertex on an end plate may sit directly in its support. Move the
    # ray origin slightly into its triangle fan, tangential to the surface.
    normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1.0e-8)
    tri = pos[faces]
    weights = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    centers = tri.mean(axis=1)
    off, area = np.zeros_like(pos), np.zeros(len(pos))
    for ids in faces.T:
        np.add.at(off, ids, centers * weights[:, None])
        np.add.at(area, ids, weights)
    off = off / np.maximum(area[:, None], 1.0e-12) - pos
    off -= normals * np.sum(normals * off, axis=1, keepdims=True)
    dist = np.linalg.norm(off, axis=1, keepdims=True)
    pos = pos + off * np.minimum(0.48, 0.16 * radius / np.maximum(dist, 1.0e-8))
    out = np.zeros(len(pos))
    epsilon = 0.005 * radius
    for i, (p, normal) in enumerate(zip(pos, normals)):
        v = Vector(normal).normalized()
        if v.length_squared < 0.9:
            continue
        x = v.orthogonal().normalized()
        y = v.cross(x)

        def hemisphere(axis):
            o = Vector(p) + axis * epsilon
            occ = 0.0
            for a, b, c in samples:
                hit = tree.ray_cast(o, x * a + y * b + axis * c, radius)
                d = hit[3]
                if d is None:
                    continue
                if d < 4 * epsilon and abs(hit[1].dot(axis)) > 0.95:
                    # Decal, mirrored shell or the back of a thin aerofoil.
                    continue
                occ += (1 - d / radius) ** 1.5
            return occ / n

        front = hemisphere(v)
        if front > 0.25:
            # Several GLBs use double-sided faces, including reversed logos.
            front = min(front, hemisphere(-v) + 0.06)
        out[i] = front
    # Short edge-aware blur reduces Monte Carlo noise. Never spread a dark
    # corner across a whole bonnet, road bridge or glass wall.
    ab = np.concatenate((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]))
    i, j = ab[:, 0], ab[:, 1]
    weight = 1 / (1 + np.sum((pos[i] - pos[j]) ** 2, axis=1) * 24 / radius**2)
    total = np.ones(len(out)) * 2
    np.add.at(total, i, weight)
    np.add.at(total, j, weight)
    for _ in range(2):
        smoothed = out * 2
        np.add.at(smoothed, i, weight * out[j])
        np.add.at(smoothed, j, weight * out[i])
        out = smoothed / total
    return np.clip(np.round(out * 63) * 4, 0, 252).astype(np.uint8)


def bake(path):
    key = path.name
    model = read_model(path)
    trees = {}
    ranges = sizes[key] = {}
    vertex_total = 0
    start = len(values)
    for part, meshes in model.items():
        radius = 0.72
        if key in ["gp-tracks.glb", "harbor.glb"]:
            # Repeated props are not a single assembled object.
            if part not in (
                "Garage",
                "GarageSlim",
                "Stand",
                "Viaduct",
                "Pagoda",
                "Pylon",
                "Deck",
                "Bridge",
                "Castle",
                "Turret",
                "Wing",
                "Skywalk",
                "Sands",
                "Stadium",
                "Riviera",
                "Jet",
                "Arc",
                "Crown",
                "Market",
                "Hotel",
                "Sky",
                "Tower",
                "Terrace0",
                "Terrace1",
                "Terrace2",
                "Highrise",
                "Hotel0",
                "Hotel1",
                "Hotel2",
            ):
                continue
            group = (part,)
            radius = 3.8
        elif key == "gp26.glb":
            lod = part[0]
            if "Tyre" in part:
                group = (part,)
                radius = 0.24
            else:
                body = part if "Body" in part else lod + "Body0"
                group = tuple(
                    lod + n for n in ("Shared", "Front", "FrontFlap", "Rear", "RearFlap")
                ) + (body,)
        elif key in ("car.glb", "rally-lod.glb"):
            if part.startswith("car_n"):
                continue
            group = tuple(
                k
                for k in model
                if k.startswith(part.split("_")[0] + "_") and not k.startswith("car_n")
            )
        else:
            group = tuple(model)
        if group not in trees:
            trees[group] = bvh([piece for name in group for piece in model[name]])
        slots = ranges[part] = []
        for mesh in meshes:
            ao = measure(trees[group], mesh, radius)
            slots.append([len(values), len(ao)])
            values.extend(ao.tobytes())
            vertex_total += len(ao)
    print(
        key,
        vertex_total,
        round(np.mean(list(values[start:])), 2),
        round(time() - t0, 1),
        flush=True,
    )


for asset in ["gp26.glb", "car.glb", "rally-lod.glb", "gp-tracks.glb", "harbor.glb"]:
    bake(assets / asset)
for path in sorted(assets.glob("gt-*.glb")):
    bake(path)
header = json.dumps(sizes, separators=(",", ":")).encode()
result = gzip.compress(struct.pack("<I", len(header)) + header + values, mtime=0)
print("Occlusion", len(values), len(result))
(assets / "shade.bin").write_bytes(result)
