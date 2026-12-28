"""Вторая сетка для удалённых машин. Blender 4.5, gltfpack в PATH.

Запуск  python blender/rally_lod.py
Сохраняет центр колёс, отдельные материалы, нормали и систему координат
исходной машины. Мелкие шипы скрываются отдельно на дистанции.
"""

import shutil
import subprocess
import tempfile
from pathlib import Path

import bmesh
import bpy

assets = Path(__file__).resolve().parents[1] / "src" / "assets"
budgets = {
    "car_paint": 9100,
    "car_black": 3100,
    "car_amber": 1100,
    "wheel_rubber": 930,
    "wheel_rim": 1120,
}
packer = shutil.which("gltfpack")
assert packer, "Добавьте gltfpack в PATH"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(assets / "car.glb"), import_merge_material_slots=False)
bpy.context.view_layer.update()
for part in list(bpy.context.scene.objects):
    if part.name not in budgets:
        bpy.data.objects.remove(part, do_unlink=True)
        continue
    mesh = part.data
    original = part.dimensions.copy()
    source_tris = len(mesh.polygons)
    assert source_tris > budgets[part.name]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.00024)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    bpy.context.view_layer.objects.active = part
    mod = part.modifiers.new(name="Distance", type="DECIMATE")
    mod.ratio = min(1.0, budgets[part.name] / len(mesh.polygons))
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    mesh.validate()
    mesh.update()
    bpy.context.view_layer.update()
    print(
        part.name,
        source_tris,
        "→",
        len(mesh.polygons),
        "Δ габаритов, мм",
        [round(1000 * n, 2) for n in (part.dimensions - original)],
    )
    assert max(map(abs, part.dimensions - original)) < 0.023, part.name
    assert len(mesh.polygons) <= budgets[part.name] * 1.12
assert set(bpy.context.scene.objects.keys()) == set(budgets)
with tempfile.TemporaryDirectory() as folder:
    raw = Path(folder) / "distance.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(raw),
        export_format="GLB",
        export_animations=False,
        export_yup=True,
        export_materials="NONE",
        export_normals=True,
        export_texcoords=False,
    )
    subprocess.run(
        [
            packer,
            "-i",
            str(raw),
            "-o",
            str(assets / "rally-lod.glb"),
            "-kn",
            "-vp",
            "14",
            "-vn",
            "10",
        ],
        check=True,
    )
