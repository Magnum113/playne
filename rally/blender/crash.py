"""Подготовить снимаемые фрагменты из игровых GLB в Blender 4.5.
Запускать в рабочем каталоге с node_modules/.bin/gltfpack.
Аргументы после -- это папка src и путь к новой сцене .blend.
"""

import json
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

src, scene = [Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1 :]]
assets = src / "assets"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

# Толщина носа и кормы, высоты нижних кромок фар. Зоны не задевают ось колеса.
profile = {
    "rally": (0.31, 0.315, 0.565, 0.515),
    "ferrari": (0.35, 0.37, 0.49, 0.505),
    "bmw": (0.365, 0.315, 0.497, 0.533),
    "mercedes": (0.38, 0.36, 0.51, 0.52),
    "lamborghini": (0.35, 0.36, 0.446, 0.477),
    "porsche": (0.34, 0.34, 0.48, 0.53),
    "mclaren": (0.39, 0.359, 0.449, 0.503),
    "audi": (0.41, 0.399, 0.501, 0.534),
    "viper": (0.37, 0.329, 0.477, 0.479),
    "nissan": (0.355, 0.37, 0.53, 0.547),
    "formula": (0.69, 0.35, 0.475, 0.332),
}


def material(name, color):
    key = "Kit_" + name
    m = bpy.data.materials.get(key)
    if not m:
        m = bpy.data.materials.new(key)
        m.diffuse_color = color
    return m


def slice_body(objects, role, direction, length, high):
    meshes = []
    for item in objects:
        bm = bmesh.new()
        bm.from_mesh(item.data)
        bmesh.ops.transform(bm, matrix=item.matrix_world, verts=bm.verts[:])
        for axis, co in [
            ((0, direction, 0), (0, direction * length, 0)),
            ((0, 0, -1), (0, 0, high)),
        ]:
            bmesh.ops.bisect_plane(
                bm,
                geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                dist=0.00005,
                plane_co=co,
                plane_no=axis,
                clear_inner=True,
            )
        if bm.faces:
            bmesh.ops.triangulate(bm, faces=bm.faces[:])
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
            mesh = bpy.data.meshes.new(role)
            for m in item.data.materials:
                key = m.name.split(".")[0].replace("Race_", "") if m else "Black"
                mesh.materials.append(
                    material(key.lower(), tuple(m.diffuse_color) if m else (0.02, 0.025, 0.03, 1))
                )
            bm.to_mesh(mesh)
            mesh.update()
            o = bpy.data.objects.new(role, mesh)
            bpy.context.collection.objects.link(o)
            meshes.append(o)
        bm.free()
    assert meshes, role + " has no triangles"
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = meshes[0]
    obj.name = role
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    assert obj.dimensions.x > 0.22 and obj.dimensions.y > 0.05 and obj.dimensions.z > 0.04, role
    print(
        "CUT", role, tuple(round(v, 3) for v in obj.dimensions), len(obj.data.polygons), flush=True
    )
    return obj


kit = {}
for name, (df, dr, hf, hr) in profile.items():
    path = assets / ("car.glb" if name == "rally" else f"gt-{name}.glb")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), import_merge_material_slots=False)
    created = [o for o in bpy.data.objects if o not in before]
    body = [
        o
        for o in created
        if o.type == "MESH"
        and (
            o.name.startswith("car_")
            if name == "rally"
            else (o.parent or o).name.startswith("Body")
        )
    ]
    assert body, [o.name for o in created]
    bpy.context.view_layer.update()
    world = [o.matrix_world @ v.co for o in body for v in o.data.vertices]
    low = min(p.z for p in world)
    ext = [round(max(p.y for p in world) - df, 4), round(-min(p.y for p in world) - dr, 4)]
    print("CAR", name, ext, hf, hr, round(low, 3), flush=True)
    fit = []
    for i, side in enumerate(["nose", "tail"]):
        depth = ext[i]
        high = [hf, hr][i]
        obj = slice_body(body, name + "_" + side, 1 - 2 * i, depth, high)
        fit.append([depth, high, round(obj.dimensions.x, 3), round(max(0.03, low), 3)])
    kit[name] = fit
    for o in created:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)

# Усилитель, опорные пластины, соты радиатора, потёртые кромки, болты.
# Координаты нормализованы по ширине и высоте среза.
bm = bmesh.new()
palette = [
    material("void", (0.009, 0.013, 0.018, 1)),
    material("steel", (0.13, 0.15, 0.166, 1)),
    material("edge", (0.37, 0.399, 0.41, 1)),
    material("clamp", (0.67, 0.104, 0.021, 1)),
    material("rubber", (0.024, 0.031, 0.042, 1)),
]


def part(x, y, z, w, d, h, slot, r=0):
    verts = bmesh.ops.create_cube(bm, size=1)["verts"]
    for v in verts:
        a, b, c = v.co
        v.co = (x + a * w, y + b * d, z + c * h + r * a)
        for f in v.link_faces:
            f.material_index = slot


part(0, -0.077, 0.50, 0.974, 0.172, 1, 0)
part(0, 0.006, 0.56, 0.713, 0.046, 0.74, 4)
for j in range(13):
    part(0, 0.039, 0.183 + j * 0.061, 0.65, 0.025, 0.022, 1)
for k in [-1, 1]:
    part(k * 0.382, 0.069, 0.521, 0.096, 0.20, 0.64, 1, -0.068 * k)
    part(k * 0.384, 0.181, 0.476, 0.113, 0.049, 0.696, 4)
    part(k * 0.207, 0.104, 0.523, 0.415, 0.098, 0.189, 1, k * 0.043)
    part(k * 0.194, 0.161, 0.591, 0.397, 0.018, 0.036, 2, k * 0.043)
    part(k * 0.281, 0.10, 0.768, 0.024, 0.094, 0.343, 2)
    for z in [0.21, 0.69]:
        part(k * 0.385, 0.21, z, 0.023, 0.02, 0.1, 2)
part(0.279, 0.209, 0.179, 0.023, 0.138, 0.256, 3, -0.127)
part(0.247, 0.279, 0.075, 0.075, 0.027, 0.049, 3)
part(0.215, 0.204, 0.156, 0.016, 0.133, 0.182, 3, 0.094)
bmesh.ops.triangulate(bm, faces=bm.faces[:])
frame = bpy.data.meshes.new("Mount")
for m in palette:
    frame.materials.append(m)
bm.to_mesh(frame)
bm.free()
frame.update()
carrier = bpy.data.objects.new("Mount", frame)
bpy.context.collection.objects.link(carrier)
# Сменная деталь ориентирована передней стороной по +Y.
# Не добавляем в GLB ничего из временных импортированных сцен.
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.context.view_layer.update()
assert len(bpy.context.scene.objects) == len(kit) * 2 + 1
for obj in bpy.context.scene.objects:
    assert not obj.data.validate(verbose=True), obj.name
raw = Path("parts-unpacked.glb").resolve()
bpy.ops.export_scene.gltf(
    filepath=str(raw),
    export_format="GLB",
    export_animations=False,
    export_yup=True,
    export_texcoords=True,
)
target = assets / "crash.glb"
subprocess.run(
    [
        "node_modules/.bin/gltfpack",
        "-i",
        str(raw),
        "-o",
        str(target),
        "-kn",
        "-km",
        "-kv",
        "-vp",
        "14",
        "-vn",
        "8",
        "-vt",
        "12",
        "-si",
        "0.225",
        "-sp",
        "-sa",
    ],
    check=True,
)
(src / "crash-fit.json").write_text(json.dumps(kit, ensure_ascii=False, indent=2) + "\n")

# Отдельная сцена мастерской. Модели в GLB уже записаны в системе координат машины.
# В .blend они лежат парами, точный исходный центр хранится в game_origin.
names = [
    "RALLY 56",
    "FERRARI 458",
    "BMW M3 E46",
    "MERCEDES-AMG GT",
    "LAMBORGHINI GALLARDO",
    "PORSCHE 911",
    "McLAREN P1 GTR",
    "AUDI R8 LMS",
    "DODGE VIPER",
    "NISSAN GT-R R34",
    "DALLARA GP208",
    "MOUNT",
]
swatches = [
    0xE76B13,
    0xE22220,
    0x3461D1,
    0xDDDCD9,
    0xFFAC20,
    0x343B46,
    0xFFCB13,
    0xE9F0F3,
    0x91CF22,
    0x426CE2,
    0xDFEBF5,
    0xC0C6D2,
]


def rgb(code):
    return tuple(((code >> shift & 255) / 255) ** 2.2 for shift in (16, 8, 0)) + (1,)


studio = bpy.context.scene
studio.name = "Playne | Car parts"
studio.unit_settings.system = "METRIC"
labels = bpy.data.collections.new("Labels")
studio.collection.children.link(labels)
camera = bpy.data.objects.new("Overview", bpy.data.cameras.new("Overview"))
studio.collection.objects.link(camera)
camera.location = (0, -16, 11.8)
camera.rotation_euler = Vector((0, 16, -11.8)).to_track_quat("-Z", "Y").to_euler()
studio.camera = camera
camera.data.type = "ORTHO"
camera.data.ortho_scale = 15.4
camera.data.lens = 55
for i, key in enumerate([*kit, "Mount"]):
    folder = bpy.data.collections.new(f"{i + 1:02}  {names[i]}")
    studio.collection.children.link(folder)
    x = 4.98 * (i % 3 - 1)
    y = (1.5 - i // 3) * 3.18
    pair = (
        [carrier]
        if key == "Mount"
        else [bpy.data.objects[key + "_" + end] for end in ("nose", "tail")]
    )
    for j, obj in enumerate(pair):
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        folder.objects.link(obj)
        obj["game_origin"] = list(obj.location)
        obj.location = (
            x + (j - 0.5) * 2.045 if len(pair) > 1 else x,
            y,
            0.29 if len(pair) > 1 else 0.02,
        )
        if j == 0:
            obj.rotation_euler.z = 3.141592653589793
        if key == "Mount":
            obj.scale = (1.68, 0.84, 0.424)
        for slot in obj.material_slots:
            if slot.material and slot.material.name in ("Kit_paint", "Kit_livery"):
                slot.material = material(f"{key}_finish", rgb(swatches[i]))
    font = bpy.data.curves.new("Caption", type="FONT")
    font.body = names[i]
    font.size = 0.174
    font.align_x = "CENTER"
    font.space_character = 1.09
    font.materials.append(material("label", rgb(0xD8DFE8)))
    text = bpy.data.objects.new("Name • " + key, font)
    labels.objects.link(text)
    text.location = (x, y - 0.81, 0)
    text.rotation_euler = camera.rotation_euler
    text.hide_select = True
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = None
studio.render.engine = "BLENDER_WORKBENCH"
studio.render.resolution_x = 1728
studio.render.resolution_y = 900
studio.render.resolution_percentage = 100
studio.view_settings.view_transform = "Standard"
studio.world = bpy.data.worlds.new("Studio")
studio.world.color = rgb(0x161B22)[:3]


def light(shading):
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.show_specular_highlight = True
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.show_object_outline = False
    shading.background_type = "WORLD"


light(studio.display.shading)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.overlay.show_overlays = False
            light(space.shading)
            space.region_3d.view_distance = 9
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.region_3d.view_perspective = "ORTHO"
scene.parent.mkdir(parents=True, exist_ok=True)
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=str(scene), compress=True)
print(
    "BUILT",
    json.dumps({"parts": len(kit) * 2 + 1, "file": str(target), "size": target.stat().st_size}),
    flush=True,
)
