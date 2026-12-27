"""Blender 4.5. Вспомогательные сетки только для мобильной карты теней.
Запускать рядом с node_modules/.bin/gltfpack. Цветные модели не изменяются.
"""

import subprocess
from pathlib import Path

import bpy
import bmesh

assets = Path(__file__).resolve().parents[1] / "src" / "assets"
bpy.ops.wm.read_factory_settings(use_empty=True)


def caster(key, selected, budget):
    bm = bmesh.new()
    for part in selected:
        verts = len(bm.verts)
        bm.from_mesh(part.data)
        bmesh.ops.transform(bm, matrix=part.matrix_world, verts=bm.verts[verts:])
    assert bm.faces, key
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0007)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(key)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.clear()
    for polygon in mesh.polygons:
        polygon.material_index = 0
    obj = bpy.data.objects.new(key, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new(name="Shadow", type="DECIMATE")
    modifier.ratio = min(1, budget / len(mesh.polygons))
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    mesh.validate()
    mesh.update()
    print("SHADOW", key, len(mesh.polygons), [round(n, 3) for n in obj.dimensions])
    assert obj.dimensions.x > 0.1 and len(mesh.polygons) > 200


for path in [assets / "car.glb", *sorted(assets.glob("gt-*.glb"))]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), import_merge_material_slots=False)
    created = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pieces = [o for o in created if o.type == "MESH"]
    if path.name == "car.glb":
        # Стёкла у хэтчбека не отбрасывают тень. Номера лежат на кузове.
        body = [o for o in pieces if o.name.startswith("car_") and
                not o.name.startswith(("car_glass", "car_n"))]
        caster("rally", body, 6800)
        caster("tyre", [o for o in pieces if o.name.startswith("wheel_")], 780)
    else:
        body = [o for o in pieces if (o.parent or o).name.startswith("Body")]
        caster(path.stem[3:], body, 5100)
    for o in created:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)

assert len(bpy.context.scene.objects) == 12
raw = Path("casters-unpacked.glb").resolve()
bpy.ops.export_scene.gltf(
    filepath=str(raw), export_format="GLB", export_animations=False,
    export_yup=True, export_materials="NONE", export_normals=False, export_texcoords=False,
)
subprocess.run(["node_modules/.bin/gltfpack", "-i", str(raw), "-o", str(assets / "casters.glb"),
                "-kn", "-vp", "14"], check=True)
