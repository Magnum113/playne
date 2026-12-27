"""Обратный импорт и съёмка для гаража. Не требует открытого окна Blender."""

from pathlib import Path
import bpy, math, sys
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src/assets"


def lamp(at, target, color, watts, w, h):
    data = bpy.data.lights.new("Softbox", type="AREA")
    o = bpy.data.objects.new("Softbox", data)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    data.color = color
    data.energy = watts
    data.shape = "RECTANGLE"
    data.size = w
    data.size_y = h


def position_hatchback():
    # В car.glb одно колесо и четыре стартовых номера. Повторяем сборку из car.js.
    scene = bpy.context.scene
    for number in ("08", "17", "31"):
        bpy.data.objects.remove(bpy.data.objects["car_n" + number], do_unlink=True)
    for part in [o for o in scene.objects if o.name.startswith("wheel_")]:
        for side in (-1, 1):
            for y in (1.27, -1.23):
                wheel = part.copy()
                scene.collection.objects.link(wheel)
                wheel.rotation_mode = "XYZ"
                wheel.rotation_euler = (0, -side * math.pi / 2, 0)
                wheel.location = (0.805 * side, y, 0.335)
        bpy.data.objects.remove(part, do_unlink=True)
    bpy.context.view_layer.update()


def render(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    file = OUT / ("car.glb" if name == "rally" else "gt-" + name + ".glb")
    bpy.ops.import_scene.gltf(filepath=str(file))
    scene = bpy.context.scene
    if name == "rally":
        position_hatchback()
    else:
        for wheel in ("WheelFL", "WheelFR", "WheelRL", "WheelRR"):
            assert wheel in bpy.data.objects, (name, wheel)
    geom = [o for o in scene.objects if o.type == "MESH"]
    assert len(geom) > 0
    pts = [o.matrix_world @ v.co for o in geom for v in o.data.vertices]
    bottom = min(v.z for v in pts)
    top = max(v.z for v in pts)
    span = max(v.y for v in pts) - min(v.y for v in pts)
    assert abs(bottom) < 0.085 and 3.9 < span < 5.6, (name, bottom, span)
    for mat in bpy.data.materials:
        mat.use_backface_culling = False
        if not mat.use_nodes:
            continue
        bs = next((x for x in mat.node_tree.nodes if x.type == "BSDF_PRINCIPLED"), None)
        if bs and "Lens" in mat.name:
            bs.inputs["Alpha"].default_value = 0.10
    world = bpy.data.worlds.new("Coast")
    world.use_nodes = True
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    sky = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
    sky.image = bpy.data.images.load(str(Path("lagoon.hdr").resolve()))
    world.node_tree.links.new(sky.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.62
    lamp((-3, 2, 6), (0, 0, 0), (1, 0.96, 0.93), 650, 5, 3)
    lamp((3, -3, 3), (0, 0, 0.7), (0.77, 0.86, 1), 480, 3, 1)
    lamp((-5, -2, 2), (0, 0, 0.7), (0.85, 0.90, 1), 270, 3, 0.6)
    data = bpy.data.cameras.new("Car")
    data.type = "ORTHO"
    cam = bpy.data.objects.new("Car", data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 6
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 5
    scene.render.resolution_x = 472
    scene.render.resolution_y = 236
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 93
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    for face, sy in [("front", 1), ("rear", -1)]:
        cam.location = (-7.4, 6.6 * sy, 3.0)
        cam.rotation_euler = (Vector((0, 0, top * 0.47)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        inverse = cam.matrix_world.inverted()
        coords = [inverse @ v for v in pts]
        lo = Vector((min(v[i] for v in coords) for i in range(3)))
        hi = Vector((max(v[i] for v in coords) for i in range(3)))
        half = (hi + lo) / 2
        cam.location += cam.rotation_euler.to_matrix() @ Vector((half.x, half.y, 0))
        data.ortho_scale = max(hi.x - lo.x, (hi.y - lo.y) * 2) * 1.06
        path = (
            (OUT / ("show-" + name + ".webp"))
            if face == "front"
            else Path("thumbs", name + "-rear.webp").resolve()
        )
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
    print("RESULT", name, len(pts), round(bottom, 3), round(span, 3), flush=True)


for name in sys.argv[sys.argv.index("--") + 1 :] or ["rally"] + [
    x.stem[3:] for x in sorted(OUT.glob("gt-*.glb"))
]:
    render(name)
