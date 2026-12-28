"""Вентилируемый ротор, размер в метрах. Blender 4.5 / bpy, без внешних моделей.
Ширина по оси ступицы X, в Three.js наружная грань тоже направлена вдоль X.
"""
import math
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

base = Path(__file__).resolve().parents[1]
target = base / "src/assets/rotor.glb"
scene = base / "blender/scenes/rotor.blend"
scene.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
verts = []
faces = []
steps = 40


def ring(profile):
    """Тело вращения по поперечному сечению с фаской на рабочей кромке."""
    first = len(verts)
    for x, r in profile:
        for i in range(steps):
            a = math.tau * i / steps
            verts.append((x, r * math.cos(a), r * math.sin(a)))
    for j in range(len(profile)):
        a = first + j * steps
        b = first + (j + 1) % len(profile) * steps
        for i in range(steps):
            k = (i + 1) % steps
            faces.append((a+i, a+k, b+k, b+i))


# Пара фрикционных колец. На ребре с торца видны сквозные каналы.
for side in [-1, 1]:
    ring([(side*x, r) for x, r in [
        (.005, .102), (.005, .180), (.013, .180), (.015, .178),
        (.015, .105), (.013, .102)
    ]])
# Колокол в центре. Внутреннее отверстие под ступицу.
ring([(-.010, .054), (-.010, .1018), (.0115, .1018), (.021, .090),
      (.021, .055), (.019, .054)])
# Наклонный ряд перемычек связывает поверхности с зазором между лопатками.
for i in range(20):
    a = math.tau*i/20
    first = len(verts)
    for x in [-.00498, .00498]:
        for r, angle in [(.103, -.010), (.1785, .070), (.1785, .116), (.103, .052)]:
            verts.append((x, r*math.cos(a+angle), r*math.sin(a+angle)))
    for patch in [(0,1,2,3),(4,7,6,5),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]:
        faces.append(tuple(first+k for k in patch))

mesh = bpy.data.meshes.new("Vented rotor")
mesh.from_pydata(verts, [], faces)
mesh.update()
bm = bmesh.new()
bm.from_mesh(mesh)
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
assert len(bm.faces) == 840
for face in bm.faces:
    face.smooth = True
for edge in bm.edges:
    edge.smooth = edge.calc_face_angle(0) < math.radians(31)
bm.to_mesh(mesh)
bm.free()
assert not mesh.validate()
rotor = bpy.data.objects.new("Rotor", mesh)
bpy.context.collection.objects.link(rotor)
steel = bpy.data.materials.new("Ceramic")
steel.diffuse_color = (.16, .15, .14, 1)
steel.metallic = .77
steel.roughness = .42
mesh.materials.append(steel)
# Неподвижный суппорт. Три части охватывают ротор, не касаясь его.
# Оба узла имеют один центр вращения. В игре их рисуем одним вызовом.
holder = bmesh.new()


def arc(x0, x1, inner, outer, a0, a1, n):
    rows = []
    for i in range(n + 1):
        angle = math.radians(a0 + (a1 - a0) * i / n)
        rows.append([holder.verts.new((x, -r*math.cos(angle), r*math.sin(angle)))
                     for x, r in [(x0, inner), (x1, inner), (x1, outer), (x0, outer)]])
    for first, last in zip(rows, rows[1:]):
        for j in range(4):
            k = (j+1) % 4
            holder.faces.new((first[j], first[k], last[k], last[j]))
    holder.faces.new(rows[0])
    holder.faces.new(rows[-1])


arc(-.033, .031, .182, .201, -22, 22, 6)
arc(.0165, .033, .112, .189, -27, 27, 8)
arc(-.031, -.0165, .117, .189, -24, 24, 6)
for a in [-15, 0, 15]:
    arc(.0328, .039, .124, .179, a-6.5, a+6.5, 2)
for a in [-21, 21]:
    for r in [.132, .166]:
        pin = bmesh.ops.create_cone(holder, cap_ends=True, cap_tris=False, segments=8,
                                    radius1=.006, radius2=.006, depth=.004)
        for v in pin['verts']:
            x, y, z = v.co
            v.co = (.034+z, x-r*math.cos(math.radians(a)), y+r*math.sin(math.radians(a)))
bmesh.ops.recalc_face_normals(holder, faces=list(holder.faces))
assert all(e.is_manifold and e.is_contiguous for e in holder.edges)
for edge in holder.edges:
    edge.smooth = edge.calc_face_angle(0) < math.radians(38)
for face in holder.faces:
    face.smooth = True
mount = bpy.data.meshes.new("Caliper")
holder.to_mesh(mount)
holder.free()
assert not mount.validate()
caliper = bpy.data.objects.new("Caliper", mount)
bpy.context.collection.objects.link(caliper)
enamel = bpy.data.materials.new("Enamel")
enamel.diffuse_color = (.57, .025, .014, 1)
enamel.metallic = .34
enamel.roughness = .29
mount.materials.append(enamel)
bpy.context.view_layer.objects.active = rotor
rotor.select_set(True)
bpy.context.view_layer.update()
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active.region_3d
            view.view_distance = .64
            view.view_location = (0,0,0)
            view.view_rotation = Vector((-1, .52, -.24)).to_track_quat('-Z','Y')
            area.spaces.active.clip_start = .001
            area.spaces.active.overlay.show_overlays = False
bpy.ops.wm.save_as_mainfile(filepath=str(scene), compress=True)
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
                          export_texcoords=False, export_animations=False)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(target), merge_vertices=True)
check = bpy.data.objects['Rotor']
assert tuple(round(v, 3) for v in check.dimensions) == (.036, .36, .36)
assert len(check.data.polygons) == 1680
assert all(len(p.vertices)==3 and p.area>1e-10 for p in check.data.polygons)
print("Rotor", check.dimensions[:], len(check.data.polygons), target.stat().st_size)

fixed = bpy.data.objects["Caliper"]
assert fixed.location.length < .0001
assert len(fixed.data.polygons) < 450
assert all(len(p.vertices)==3 and p.area>1e-10 for p in fixed.data.polygons)
print("Caliper", fixed.dimensions[:], len(fixed.data.polygons))
