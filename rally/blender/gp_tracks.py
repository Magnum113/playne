"""Build the GP object library and editable Blender circuit scenes.
Run in Blender 4.5 or with the Python bpy module after gp_tracks_routes.py.
Coordinates are in metres, Blender +Y is the direction of travel.
Run in a temporary directory with npm install --ignore-scripts gltfpack@1.3.0
to match the compact game asset. Without gltfpack the GLB is uncompressed.
The circuit scenes and object library remain in the same .blend file.
"""
import json
import os
import random
import subprocess
from math import cos, sin, tau, pi
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SCENES = Path(os.environ.get('PLAYNE_SCENES', ROOT / 'blender/scenes'))
SCENES.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'GP • trackside library'
scene.unit_settings.system = 'METRIC'
rng = random.Random(26)
parts = {}
verts, faces, colors = [], [], []

def rgb(color):
    def linear(c):
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return (*(linear(int(color[i:i+2],16)/255) for i in (0,2,4)), 1.0)


def shape(points, sides, color):
    base = len(verts)
    verts.extend(points)
    for indices in sides:
        faces.append(tuple(base + i for i in indices))
        colors.append(rgb(color))


def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    assert not mesh.validate(), name
    attr = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    for face, color in zip(mesh.polygons, colors):
        for i in face.loop_indices:
            attr.data[i].color = color
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.select_set(True)
    parts[name] = obj
    verts.clear()
    faces.clear()
    colors.clear()


cube = [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]

def slab(c, x, y, z, color):
    shape([c + x*i + y*j + z*k for k in (-1,1) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],cube,color)


def box(x,y,z,w,d,h,color):
    slab(Vector((x,y,z)), Vector((w/2,0,0)), Vector((0,d/2,0)), Vector((0,0,h/2)), color)


def bar(a,b,width,color,depth=None):
    a,b = Vector(a),Vector(b)
    v = b - a
    x = v.orthogonal().normalized() if abs(v.x)+abs(v.y)<.00001 else Vector((-v.y,v.x,0)).normalized()
    y = v.cross(x).normalized()
    slab((a+b)*.5, x*(depth or width)*.5, y*width*.5, v*.5, color)


def tube(a,b,r,color,r2=None,n=7,caps=True):
    a,b = Vector(a),Vector(b)
    v = (b-a).normalized()
    x = v.orthogonal().normalized()
    y = v.cross(x)
    ring = [x*cos(i*tau/n) + y*sin(i*tau/n) for i in range(n)]
    sides = [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    if caps:
        sides += [tuple(reversed(range(n))),tuple(range(n,2*n))]
    shape([a + j*r for j in ring] + [b + j*(r2 if r2 is not None else r) for j in ring],sides,color)


def oval(x,y,z,sx,sy,sz,color,n=8):
    u = [Vector((sx*cos(i*tau/n),sy*sin(i*tau/n),0)) for i in range(n)]
    center = Vector((x,y,z))
    p = [center + j*r + Vector((0,0,k*sz)) for k,r in [(-.72,.62),(0,1),(.72,.62)] for j in u]
    sides = [(i+k,(i+1)%n+k,(i+1)%n+n+k,i+k+n) for k in (0,n) for i in range(n)]
    sides += [tuple(reversed(range(n))),tuple(range(n*2,n*3))]
    shape(p,sides,color)


white,silver,metal,dark,deep = 'f7f8f2','c8cfd5','747d83','323941','161f29'
blue,window,red,yellow,teal = '3b6384','54768a','e33b2c','ffb62b','05c9ac'

# Pit garages face left (toward -X). The opening at X=0 is the front datum.
for wide in [False, True]:
    box(10,0,2.1,18,20,6.6,metal)
    box(9.4,0,7.5,20,20,4.35,dark)
    box(9.5,0,5.25,22,20,.48,silver)
    box(9,0,9.71,23,20,.32,white)
    box(-.62,0,7.73,.14,19.93,3.7,window)
    box(-.73,0,6.82,.11,19.94,1.26,blue)
    box(0.7,0,2.7,.3,19.99,4.7,deep)
    for y in range(-10,11,2):
        box(-.77,y,7.68,.22,.11,3.8,silver)
    for y in [-9.8,-3.3,3.3,9.8]:
        box(.05,y,2.29,1,.42,5.48,white)
        box(-.54,y,1.39,.18,.41,2.8,red)
        box(-1.3,y,6.18,.06,.06,1.5,metal)
    for h in [5.98,6.4,6.88]:
        box(-1.38,0,h,.09,20,.07,white)
    for y in [-6.6,0,6.6]:
        box(.1,y,4.1,.7,6.2,.37,metal)
        box(.2,y,3.86,.26,6,.12,white)
        box(.15,y,1.02,.52,1.89,2,dark)
        for h in [.4,1.32,1.74]:
            box(-.14,y,h,.04,1.83,.08,silver)
        for a in [-2.18,2.18]:
            for i in range(3):
                tube((.04,y+a,i*.38),(.04,y+a,i*.38+.33),.48,'252630',n=8)
    if wide:
        bar((-4,0,14.4),(8,0,10.8),.54,white,20)
        bar((8,0,10.8),(21,0,11.15),.54,silver,20)
        for y in [-8.7,8.7]:
            bar((-4,y,14.4),(10,y,9.71),.35,dark)
            bar((1,y,9.64),(1,y,13),.24,silver)
    else:
        box(7,0,11.05,13,19,2.3,window)
        box(7,0,12.37,16,19.9,.45,white)
        box(4,0,12.78,1.2,15,.53,silver)
        for y in [-8.7,8.7]:
            tube((3,y,12),(3,y,15),.045,silver)
    finish('Wing' if wide else 'Garage')

# A narrow pit building avoids the returning hairpin at Zandvoort.
obj=parts['Garage'].copy()
obj.data=obj.data.copy()
obj.name='GarageSlim'
scene.collection.objects.link(obj)
for v in obj.data.vertices:
    if v.co.x>1: v.co.x=1+(v.co.x-1)*.27
obj.select_set(True)
parts[obj.name]=obj

# Grandstand modules are 24 m long with an unobstructed diagonal seating face.
box(8,0,1.85,16,24,5.7,metal)
bar((0,0,4.5),(16,0,13.2),.53,dark,24)
box(15.7,0,8.8,.56,24,8.9,metal)
for y in [-9,-3,3,9]:
    box(-.055,y,1.75,.2,3,3.8,dark)
    box(-.17,y,3.4,.4,3.28,.21,silver)
    bar((0,y,5.4),(16,y,14.1),.093,white)
    tube((.1,y,4),(.1,y,5.45),.06,white)
for i in range(11):
    x = i * 1.38
    box(x,0,4.56+.544*x,.42,24,.34,blue)
for y in [-10.25,1.75]:
    bar((15,y,1),(16.4,y,20),.41,silver)
    bar((-3,y,15.3),(16.4,y,20),.11,dark)
    bar((15.5,y,13),(10.1,y,14.66),.26,dark)
    for i in range(6):
        x = i*2.85-2.95
        bar((x,y,15.2-x*.075),(x+1.5,y,16+x*.18),.13,white)
        bar((x+1.5,y,16+x*.18),(x+2.85,y,15.2-(x+2.85)*.075),.13,white)
bar((-3,0,15.81),(17,0,14.48),.43,silver,24)
box(-3,0,15.38,.26,24,1.12,dark)
box(-3,0,15.93,.36,24,.14,white)
box(.1,0,4,.48,24,1,white)
box(-.16,0,4.21,.1,24,.31,red)
bar((0,-12,5.43),(0,12,5.43),.075,silver)
finish('Stand')

# Steel pedestrian gantry, starting LEDs and a more massive historic overpass.
for x in [0]:
    for y in [-1,1]:
        bar((x,y,-1),(x,y,8.5),.31,silver)
    for i in range(4):
        bar((x,-1,i*2.1),(x,1,(i+1)*2.1),.13,metal)
finish('Pylon')
box(0,0,6.75,24.5,2.15,.42,dark)
box(0,0,7.9,24.65,2.2,2.22,deep)
for x in range(-12,12,2):
    bar((x,-1.06,6.28),(x+2,-1.06,6.74),.12,silver)
for y in [-1,1]:
    box(0,y,9.2,24.8,.24,.14,silver)
    box(0,y,6.28,24.8,.24,.14,metal)
finish('Bridge')

box(0,0,6.8,37,11,1.6,'aba69d')
box(0,0,7.91,36.98,11.45,.67,silver)
for x in [-15,15]:
    box(x,0,2.4,2,11,7.4,'aba499')
    bar((x,0,2.4),(x*.69,0,6.59),1.3,'c5c6bf',11)
for y in [-5.55,5.55]:
    for x in range(-18,19,2):
        box(x,y,8.9,.12,.17,1.68,metal)
    box(0,y,9.39,36.25,.18,.11,dark)
finish('Viaduct')

# Grade-separated west crossing on the Suzuka figure of eight.
box(0,0,-1.05,25.8,65,1.56,'a1a1a4')
for i in [-1,1]:
    box(i*12.92,0,-1.2,.3,65,1.64,'d7d9de')
    for s in [-30,-25,25,30]:
        box(i*11.25,s,-7.85,2.4,2.5,12.5,'acaeb2')
        bar((i*11.25,s,-5.7),(i*7.8,s,-1.58),1.2,'babdc2',1.8)
    box(0,i*27,-2.14,25.6,9,1.28,'989ba2')
for x in range(-10,11,4):
    box(x,0,-1.85,.61,64.9,.86,'646a70')
finish('Deck')

for i in range(5):
    x = (i-2)*.79
    box(x,0,5.75,.68,.59,1.57,deep)
    for z in [5.2,5.6,6]:
        tube((x,-.31,z),(x,-.38,z),.17,'762324',n=9)
    box(x,0,6.53,.1,.12,.7,metal)
finish('Lights')

tube((0,0,-1),(0,0,15.08),.24,silver,.115)
box(0,0,15.33,.45,3.2,1.72,dark)
for y in [-1.12,-.38,.38,1.12]:
    for h in [15,15.66]:
        box(-.28,y,h,.2,.6,.54,'fff6d8')
bar((0,0,11.3),(0,0,15),.15,silver)
finish('Flood')

box(0,0,1.06,2.8,3.37,3.3,'f3f4ea')
box(0,0,3.42,2.8,3.37,1.53,'345368')
box(0,0,4.28,3.57,3.98,.31,white)
for y in [-1.65,0,1.65]:
    box(-1.38,y,3.36,.18,.14,2.14,silver)
box(-1.42,0,2.21,.04,3.36,.55,'fc601e')
finish('Marshal')

for x in [-.58,.58]:
    bar((x,0,-1),(x,0,3.2),.21,metal)
box(0,0,2.27,2.16,.19,1.76,dark)
finish('Brake')

tube((0,0,-2),(0,0,10.7),.105,silver,.085,n=6)
finish('Flagpole')

for x in [-1.85,1.85]:
    box(x,0,1,.15,4,4,silver)
box(0,0,2.8,4,4,.37,white)
for x in [-1,1]:
    bar((2*x,0,3),(0,0,4.9),.17,white,4)
finish('Pagoda')

box(0,0,.49,3.77,5.02,1.32,dark)
tube((0,0,.94),(0,0,1.65),1.76,metal,n=9)
bar((0,0,1.65),(6,0,17),1,yellow)
bar((6,0,17),(14,0,24),.78,yellow)
bar((14,0,24),(20,0,26),.56,metal)
bar((0,0,2.2),(4,0,9.5),.47,dark)
box(19.9,0,26.65,2.48,2.71,1.2,yellow)
box(19.04,0,27.56,.74,1.28,.84,dark)
finish('Camera')

# Eroded granite outcrops for the Alpine and Ardennes embankments.
stone_rng=random.Random(741)
ring_size = 9
skin=[]
for layer,(z,r) in enumerate([(-2,.88),(.08,1.05),(1.6,.89),(3.1,.55),(3.8,.29)]):
    for i in range(ring_size):
        a=tau*i/ring_size+.06*layer
        k=stone_rng.uniform(.84,1.07)*r
        skin.append(Vector((k*3*cos(a),k*4.8*sin(a),z+stone_rng.uniform(-.26,.29))))
slopes=[]
for layer in range(4):
    for i in range(ring_size):
        a=layer*ring_size+i
        b=layer*ring_size+(i+1)%ring_size
        slopes.extend([(a,b,b+ring_size),(a,b+ring_size,a+ring_size)])
slopes.append(tuple(range(4*ring_size,5*ring_size)))
shape(skin,slopes,'877d70')
finish('Rock')

# Palette studies for the editable library (not used by runtime LOD).
tube((0,0,-1),(0,0,6),.48,'5e4d3e',.16,n=5)
for i in range(6):
    a = tau*i/6
    oval(cos(a)*2.06, sin(a)*2.06, 7.24+rng.random()*2, 2.86, 2.37, 3.02,
         rng.choice(['739442','63863e','537333','779545','5b873e']),n=5)
oval(0,0,10,3.37,3.4,3.5,'739447',n=6)
finish('Oak')

tube((0,0,-1),(0,0,9.8),.34,'584a38',.11,n=5)
for i,c in enumerate(['294935','2d5339','3b6142','486d40']):
    tube((0,0,2+i*2.27),(0,0,7.3+i*2.27),2.71-i*.36,c,.21,n=7)
finish('Fir')

tube((0,0,-1),(0,0,8),.41,'6c5544',.21,n=4)
oval(0,0,8,4.1,4.1,5.7,'517734',n=6)
finish('Grove')

box(0,0,21,17,21,53,'e8e1d4')
for z in range(2,47,3):
    box(0,0,z,17.1,21.1,1.86,'6d7f89')
for y in [-7,0,7]:
    box(0,y,23,17.3,.51,48,white)
box(0,0,48.8,8,9,3.5,'e1d9cb')
finish('Highrise')

# Crossed boughs for the close LOD. Branch atlas quadrants match the
# branch_c.webp and branch_n.webp already used by the rally mode.
tube((0,0,-2),(0,0,13.2),.39,'674f40',.09,n=6)
finish('Trunk')
for fir in [True,False]:
    atlas = []
    for row in range(10 if fir else 6):
        count = (8 if row<6 else 6) if fir else 10
        for i in range(count):
            angle = tau*i/count + row*2.35 + rng.uniform(-.11,.11)
            u = Vector((cos(angle),sin(angle),0))
            v = Vector((-sin(angle),cos(angle),0))
            z = Vector((0,0,1))
            if fir:
                radius = (3.53-row*.29)*rng.uniform(.86,1.14)
                origin = z*(2.94+row*1.13+rng.random()*.41)
                end = origin+u*radius+z*rng.uniform(-1.33,.75)
                thickness = .65+radius*.17
                color = ['466239','678547','698147','86a364'][row//3]
            else:
                radius = (4.26-abs(2-row)*.48)*rng.uniform(.84,1.16)
                origin = z*(5.68+row*1.02)+u*.45
                end = origin+u*radius+z*(row-1.86+rng.uniform(-1.24,1.24))
                thickness = rng.uniform(1.11,1.51)
                color = ['709740','698641','96ab57'][row//2]
            for w in [v+z*.43,z-v*.32]:
                a=w*thickness*.64
                b=w*thickness
                shape([origin-a,origin+a,end+b,end-b],[(0,1,2,3)],color)
                strip = rng.randrange(4)/4
                atlas.extend([(strip+.002,.005),(strip+.248,.005),(strip+.248,.995),(strip+.002,.995)])
    name='Needles' if fir else 'Crown'
    finish(name)
    mesh = parts[name].data
    uv = mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops:
        uv.data[loop.index].uv = atlas[loop.vertex_index]

# Crossed alpha-tested tree impostors use a runtime atlas assembled from
# the same cutout branches for a matching silhouette at racing speeds.
for i in range(3):
    a = i*pi/3
    d = Vector((cos(a),sin(a),0))*5.16
    z = Vector((0,0,15.2))
    shape([-d,d,d+z,-d+z],[(0,1,2,3)],'ffffff')
finish('Copse')
mesh=parts['Copse'].data
uv=mesh.uv_layers.new(name='UVMap')
for loop in mesh.loops:
    uv.data[loop.index].uv = [(0,0),(1,0),(1,1),(0,1)][loop.vertex_index%4]

# Suzuka's observation wheel. Two rims and two angled A-frame supports.
for y in [-2,2]:
    for x in [-10,10]:
        tube((x,y*3,-1),(0,y,26),.72,white,.43)
    for i in range(36):
        a,b = tau*i/36,tau*(i+1)/36
        def spoke(a,r):
            return (r*cos(a),y,26+r*sin(a))
        for r in [18.5,20.5]:
            bar(spoke(a,r),spoke(b,r),.27,white)
        bar(spoke(a,18.5),spoke(b,20.5),.13,red)
        if i%2 == 0:
            bar((0,y,26),spoke(a,20.5),.15,white)
        x,_,z = spoke(a,20.5)
        if y == 2:
            box(x,0,z-.74,1.82,3.5,1.94,[red,red,blue,yellow][i%4])
            box(x,0,z-.41,1.89,3.56,.94,window)
            box(x,0,z+.26,1.9,3.61,.22,white)
tube((0,-4,26),(0,4,26),2,red,n=16)
finish('Wheel')

# Austin observation tower, tapered white ribs and bent red canopy.
for y in [-3.1,3.1]:
    for x in [-3,3]:
        bar((x,y,-2),(x*.8,y*.7,67),.62,white)
    for i in range(11):
        z=i*6.0
        bar((-2.8,y,z),(2.8,y,z+6),.41,white)
        bar((2.8,y,z),(-2.8,y,z+6),.41,white)
for z in range(4,67,4):
    box(0,0,z,6,6,.45,silver)
box(0,0,33,3.4,4.5,65,metal)
box(0,0,66.2,10.14,9.87,2.48,window)
box(0,0,64.68,10.94,10.42,.84,white)
for i in range(-7,8):
    y = i*.77
    arc = [(24,y,9),(15,y,12),(11,y,16),(8,y,24),(6,y,48),(6,y,67),
           (5,y,70),(3,y,71.5),(-2,y,71.8),(-9,y,70)]
    for a,b in zip(arc,arc[1:]):
        bar(a,b,.39,'ed2114')
finish('Tower')

# Spielberg: a metallic charging bull and a tilted elliptical steel halo.
for i in range(36):
    def arc(a):
        return (10*cos(a),4*sin(a),8+9*sin(a))
    bar(arc(tau*i/36),arc(tau*(i+1)/36),.53,'bcc1c8')
bronze='785141'
oval(0,0,7,5.5,1.56,2.75,bronze)
oval(-3.64,0,7.5,2.05,1.72,2.49,'825643')
oval(-5.65,0,6.38,1.78,1.5,1.46,bronze)
for side in [-1,1]:
    tube((-5.7,side,7),(-6.19,side*2.01,7.25),.39,metal,.3)
    tube((-6.19,side*2.01,7.25),(-7.09,side*2.4,8.44),.31,silver,.047)
    for x,k in [(-3,-1),(3,1)]:
        tube((x,side*.8,6.73),(x+k*1.72,side*1.1,3.73),1.03,bronze,.49)
        tube((x+k*1.72,side*1.1,3.73),(x+k*(2.63+side),side*1.07,1.31),.48,bronze,.36)
tube((4.41,0,7.78),(6.35,0,8.42),.21,bronze)
tube((6.35,0,8.42),(7.7,.2,7.45),.16,bronze,.28)
finish('Ring')

# Compact landmark kit for street circuits, islands and waterfronts.
# All positions in local metres. The same geometry is reused across instances.
# Palm: curved banded trunk, individual split fronds with a pointed end.
for i in range(7):
    a,b=i/7,(i+1)/7
    tube((a*a*.75,0,10*a-1),(b*b*.75,0,10*b-1),.29-.095*a,'9e7756',.225-.069*b,6)
for i in range(13):
    a=i*2.39996
    d=Vector((cos(a),sin(a),0))
    j=Vector((-sin(a),cos(a),0))
    k=.91+.105*sin(i*4)
    for r in range(6):
        def node(t,u):
            pos=Vector((.75,0,9.+sin(t*pi)*1.48+t*(2.5-i*.43)))
            return pos+4.4*k*t*d+u*j
        u=r/6
        v=(r+1)/6
        q=.55*sin((.12+.86*u)*pi)
        w=.55*sin((.12+.86*v)*pi)
        for side in (-1,1):
            shape([node(u,0),node(v,0),node(min(1,v+.05),w*side),node(u+.054,q*side)],
                  [(0,1,2,3)],['54853d','377239','749b3e','385f2c'][(i+side+r//2)%4])
finish('Palm')

# Terraced limestone and terracotta apartment blocks. Recessed windows,
# alternating fabric awnings, balconies and an enclosed rooftop utility room.
for k,color in enumerate(['ffeecc','db9476','ecb466']):
    roof=18+k*4.18
    box(4.5,0,roof*.45,9,16,roof*1.1,color)
    box(4.5,0,roof+1,8.9,15.8,1.93,'b25d40')
    box(4.5,0,roof+2.7,3,7,1.7,'ebddc9')
    box(4.4,0,roof-.18,10,16.3,.52,'fffae7')
    for i in range(k+4):
        z=3.76+i*4.16
        box(-.77,0,z-1.42,1.7,15.8,.23,'fffbec')
        box(-1.5,0,z-.9,.2,15.8,.74,'9ca49a')
        for side in [-1,1]:
            box(5.4,side*8.01,z-.2,4.52,.11,1.88,'477085')
        for j in range(4):
            y=(j-1.5)*3.9
            box(-.09,y,z,.22,2.38,2.91,window if (i+j)%3 else '32404a')
            box(-.22,y,z,.09,.13,2.89,white)
            if (j+i)%2==0:
                bar((-.04,y,z+1.5),(-1.68,y,z+.92),.15,
                    ['e1653b','227564','ffac39'][k],2.96)
    finish('Terrace'+str(k))

# Curved marina tunnel is assembled along the local tangent every six metres.
box(0,0,6.42,19.5,6.8,1.28,'5e646d')
box(8.13,0,2.5,1.15,6.78,7,'776c6d')
box(-8.1,0,2.41,.84,.93,6.62,'bfb5a4')
box(-8.1,0,5.35,.85,6.78,1.24,'aaa497')
for s in [-1,1]:
    box(6.7*s,0,5.57,.96,6.75,.65,'837676')
    box(4.65*s,0,5.77,.43,5.68,.22,'fff7bd')
    box(7.5*s,0,1.36,.18,6.7,.095,'ff9c22')
finish('Tunnel')

# Displacement yacht, triple deck, radar mast and two-tone glazing.
hull=[(-2.2,-8),(-2.3,4),(-1.66,7),(0,10),(1.66,7),(2.3,4),(2.2,-8)]
for z,r,h,r2,col in [(-1,.74,2.3,1.12,deep),(1.3,1.12,.35,1.12,white),(1.65,1.12,.96,1.15,'f1f0eb')]:
    p=[(x*q,y*q,v) for v,q in [(z,r),(z+h,r2)] for x,y in hull]
    shape(p, [((i+1)%7,i,i+7,(i+1)%7+7) for i in range(7)]+[tuple(range(13,6,-1))],col)
for z,w,l in [(2.9,4.4,12.7),(4.5,3.8,8.1),(5.87,2.76,5.5)]:
    box(0,-1,z,w,l,1.18,white)
    box(0,-1,z+.41,w+.06,l+.08,.73,'223745')
    box(0,-1.25,z+.91,w+.45,l+1.5,.31,white)
    for y in [-.27,.05,.33]:
        box(0,-1+l*y,z+.33,w+.11,.12,.99,white)
tube((0,-1,6.53),(0,-1.42,9.81),.15,silver,.06,6)
box(0,-1.31,9.1,2.47,.31,.21,metal)
oval(.74,-1.51,7.77,.5,.5,.57,white)
finish('Yacht')

# Baku. Sandstone crenellations, arrow slits and outer turret.
for k in range(3):
    r=4.5-.14*k
    tube((4.5,0,-1+k*5),(4.5,0,4+k*5),r,'d1ac77',r-.12,14)
    tube((4.5,0,3.83+k*5),(4.5,0,4.14+k*5),r+.15,'b48c59',n=14)
for i in range(14):
    a=tau*i/14
    box(4.5+3.99*cos(a),3.99*sin(a),14.7,1.15,1.09,1.6,'d8ba91')
    if i%2==0: box(4.5+4.1*cos(a),4.1*sin(a),11.5,.54,.42,1.31,dark)
finish('Turret')
box(2.5,0,4.1,4,12.8,11.3,'c3a16f')
for z in [1.5,5.2,9.6]:box(2.51,0,z,4.35,12.8,.33,'dfc99e')
for y in range(-5,7,2):box(2.5,y,10.36,3.95,1.2,1.54,'ceb07a')
finish('Castle')
for k in range(3):
    def flame(t,a):
        r=21*(1.-t**3)+1
        return (k*42-45+10*cos(k+2*t)+r*cos(a),sin(k*2)*30+22*t**4+r*1.25*sin(a),t*(141-16*k))
    for j in range(12):
        for i in range(9):
            def v(b,c): return flame((j+b)/12,(i+c)*tau/9)
            shape([v(0,0),v(0,1),v(1,1),v(1,0)],[(0,1,2,3)],
                ['125072','2b8ab1','3279a9','145473','4775a2'][i%5])
            if i%3==0: bar(v(0,0),v(1,0),.9,'cddfe9')
finish('Flames')

# The crescent in Shanghai is a spine suspended above the main straight.
for side in [-1,1]:
    bar((side*39,0,-1),(side*28,0,29),3.19,silver)
    bar((side*40,0,-1),(side*44,0,29),2.3,white)
for i in range(12):
    def pod(t):return (t,0,29+5.46*cos(t*.036))
    a,b=pod(-48+8*i),pod(-40+8*i)
    bar(a,b,7,'366c8c',13)
    for z,col in [(-3.7,silver),(3.8,white),(2.7,'ed271e')]:
        bar((a[0],0,a[2]+z),(b[0],0,b[2]+z),.7,col,14)
    box(a[0],0,a[2],.57,13.2,7.56,white)
finish('Skywalk')
tube((0,0,-2),(0,0,20),.84,silver)
tube((0,0,18.75),(0,0,21),1.9,'a53432',12.46,18)
tube((0,0,21),(0,0,21.6),12.8,'f2d2c8',11,18)
finish('Parasol')

# Barcelona bowstring and Hungaroring communications mast.
for x in [-2,10]:
    def arcade(t):return (x,t*49,14+(1-t*t)*11)
    for i in range(-9,9):
        a,b=arcade(i/9),arcade((i+1)/9)
        bar(a,b,.77,'f22a24')
        if i!=-9: bar((x,a[1],14),a,.11,white)
for y in [-49,49]:bar((-2,y,14),(10,y,14),.7,red)
finish('Arch')
tube((0,0,-1),(0,0,45),1.68,white,.92)
for z in [19,28,37,44]:
    tube((0,0,z),(0,0,z+4),1.27,red,1.31)
for z in [23,34,41]:tube((0,0,z),(0,0,z+1.6),3.22,silver,n=10)
tube((0,0,46),(0,0,57),.47,white,.22)
finish('Mast')

# Montreal geodesic Biosphere.
for k in range(7):
    def shell(j,i):
        a=(j-1)*pi/14
        th=i*tau/16
        return (26*cos(a)*sin(th),26*cos(a)*cos(th),26*sin(a)+7)
    for i in range(16):
        for j in [0,.5,-.5]:
            bar(shell(k,i+.5*(k%2)),shell(k+(1 if j else 0),i+.5*(k%2)+(j if j else 1)),.275,silver)
for i in range(16):
    bar(shell(7,i),shell(8,0),.278,silver)
box(0,0,8,17,14,18,window)
finish('Biosphere')

# Interlocking cable roof and floodlights over the Miami stadium.
box(0,0,11,127,151,35,'c7c7c0')
box(0,0,29,157,174,3.8,white)
for i in [-1,1]:
    box(i*64,0,15,2.1,148,19,'26485a')
    box(0,i*76,15,119,2.1,19,'2b616f')
    for j in [-1,1]:
        a=(i*67,j*78,57)
        bar((i*67,j*78,-2),a,3.4,white)
        for k in range(1,5):
            bar(a,(i*(67-k*25),j*78,30),.44,white)
            bar(a,(i*67,j*(78-k*28),30),.44,white)
        for k in range(7):
            box(i*66,j*(4+k*10),15,4,1.21,29,white)
            box(i*(4+k*9),j*77,15,1.32,4,28,silver)
finish('Stadium')

# Orange dunes and wind farm.
tube((0,0,-4),(0,0,61),2.77,'eeece5',1.22,n=10)
box(1.6,0,61,6.21,4.23,4.4,'fafaf6')
for i in range(3):
    a=1+i*tau/3
    def vane(t,u):
        return (-2.3-.16*u,t*sin(a)+u*cos(a),61+t*cos(a)-u*sin(a))
    shape([vane(0,-.7),vane(0,.7),vane(8,2),vane(27,.4),vane(31,-.27),vane(8,-1.23)],
          [tuple(range(6))],'eceef0')
oval(-2.51,0,61,2.17,2.08,2.08,white,n=8)
finish('Turbine')

# Madrid IFEMA portals. A high footbridge with aluminium sun shades.
for side in [-1,1]:
    bar((19*side,0,0),(15*side,0,18),2.25,'fa483e',8)
    bar((29*side,0,0),(19*side,0,14),1.21,white,6)
box(0,0,13,57,6,6,'315276')
for i in range(-21,22):
    bar((i*1.32-.8,-3.42,10),(i*1.32+.8,-3.42,16.3),.31,white)
for z in [9.6,16.47]:box(0,0,z,60,8,.75,'f74228')
finish('Expo')

# Sepang's petal roof. The tile is 24 m long, like the grandstand.
for y in [-9,9]:
    tube((15,y,6),(15,0,17),.64,white)
tube((15,0,15),(15,0,28),.38,silver)
for j in range(8):
    def petal(i,x):
        a=tau*i/8
        return (15+16*x*cos(a),12*x*sin(a),17+5*x+2*x*abs(sin(2*a)))
    for k in range(2):
        p=[petal(j,k*.5),petal(j+1,k*.5),petal(j+1,.5+k*.5),petal(j,.5+k*.5)]
        shape(p,[(0,2,3)] if not k else [(0,1,2,3)],'efedda' if j%2 else '9edbd9')
    bar(petal(j,1),(15,0,28),.155,white)
finish('Petal')

# Marina Bay Sands towers and cantilevered sky park.
for x in (-57,0,57):
    box(x,0,71,42,29,151,'315177')
    for i in range(14):
        box(x,0,10.39*i+8,42.71,29.3,1.29,'99bdd0')
    for i in [-1,1]:
        bar((x+22*i,-22,0),(x+18*i,-14,149),3.54,white)
        box(x+21*i,0,74,2.41,31,151,'779eae')
box(-3,0,151,218,40,9,'ffe3b9')
oval(-112,0,152,29,20,5.5,'fff1dd',n=14)
for i in range(-12,10):oval(9*i,0,157,5,8,3.33,'225840',n=5)
finish('Sands')

# Glass hotels and warm illuminated façades for the night circuits.
for k,(tone,light) in enumerate([('294982','f34595'),('184159','69f3eb'),('484561','ffbd69')]):
    h=59+k*14
    box(0,0,h*.45,25,26,h*1.1,tone)
    for j in range(2,h,5):
        box(0,0,j,25.15,26.15,1.06,window)
    for i in [-1,1]:
        for j in [-1,1]:box(i*12.32,j*12.87,h*.5,.71,.83,h,light)
    box(0,0,h,27,28,2.4,light)
    box(0,0,h+4,18,19,6,deep)
    box(0,0,h+7,20,20,.8,light)
    finish('Hotel'+str(k))

# Sphere in Nevada. Pattern animation is applied to this continuous mesh.
u,v=48,24
skin=[]
for j in range(1,v):
    a=pi*(j/v-.5)
    for i in range(u):
        b=tau*i/u
        skin.append((60*cos(a)*cos(b),60*cos(a)*sin(b),60*sin(a)+45))
sides=[]
for j in range(v-2):
    for i in range(u):
        a=j*u+i;b=j*u+(i+1)%u
        sides.append((a,b,b+u,a+u))
sides.extend([tuple(reversed(range(u))),tuple(range((v-2)*u,(v-1)*u))])
shape(skin,sides,white)
finish('Dome')

# Illuminated mesh shell across the two wings of the Yas marina hotel.
for side in [-1,1]:
    box(35*side,0,9,37,65,21,'424d7d')
    for i in range(-6,7):
        def canopy(t,j):
            a=pi*t/10
            return (side*(34+23*cos(a)),j*5.4,8.+24*sin(a)+3*cos(j*.4))
        for t in range(10):
            a,b,c,d=canopy(t,i),canopy(t+1,i),canopy(t+1,i+1),canopy(t,i+1)
            shape([a,b,c,d],[(0,1,2,3)],'48308d' if (i+t)%2 else '2b5396')
            bar(a,c,.25,'d09dff')
            bar(b,d,.23,'8bc6ff')
box(0,0,16,43,9,6.8,'593b92')
for i in range(-7,7):
    bar((i*3,-4.7,12.58),(i*3+3,-4.7,19.5),.26,'dca5ff')
    bar((i*3+3,-4.7,12.58),(i*3,-4.7,19.5),.26,'a9abff')
finish('Yas')

# Two-pronged floodlight bridges. The underside is emissive in the game.
for i in [-1,1]:
    bar((i*15.3,0,-1),(i*14.75,0,15.2),.59,white)
    bar((i*14.75,0,14.4),(i*8.46,0,15.74),.4,metal)
    for j in range(5):
        box(i*(9.1+j*1.14),0,15.2-.243*j,.99,1.65,.21,'fffae2')
finish('FloodArc')

# glTF catalogue at the origin. No duplicated geometry or embedded textures.
for study in ['Oak','Fir','Grove']:
    parts[study].select_set(False)
target = ROOT/'src/assets/gp-tracks.glb'
packer = Path('node_modules/.bin/gltfpack')
raw = Path.cwd()/'gp-staging.glb' if packer.is_file() else target
bpy.ops.export_scene.gltf(
    filepath=str(raw), export_format='GLB', use_selection=True,
    export_materials='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=True,
    export_normals=True, export_animations=False, export_extras=False, export_yup=True)
if packer.is_file():
    subprocess.run([str(packer),'-i',str(raw),'-o',str(target),'-kn','-kv','-vp','16','-vtf'],check=True)
for i, obj in enumerate(parts.values()):
    obj.location = ((i%5)*70, (i//5)*60,0)
    obj.select_set(False)

# One editable scene per route. Runtime repeats the same source assets,
# interpolating the Blender ribbon and drawing track paint in shader space.
calendar = {c['key']: c for c in json.loads((ROOT/'src/gp/calendar.json').read_text())}
widths = {k:c['width'] for k,c in calendar.items()}
anchors = json.loads((ROOT/'src/gp/landmarks.json').read_text())
for key, data in json.loads((ROOT/'src/gp/routes.json').read_text()).items():
    track = bpy.data.scenes.new(key)
    track.unit_settings.system = 'METRIC'
    route = []
    pos, delta = [0]*4, [0]*4
    for i, diff in enumerate(data['dd']):
        j=i%4
        delta[j]+=diff
        pos[j]+=delta[j]
        route.append(pos[j])
    points = [(route[i]/1000,-route[i+2]/1000,route[i+1]/1000,route[i+3]/1e6)
              for i in range(0,len(route),4)]
    mesh = bpy.data.meshes.new(key + ' • ribbon')
    n = len(points)
    edges = [(x+cos(h)*d,y-sin(h)*d,z) for x,y,z,h in points for d in (-widths[key]/2,widths[key]/2)]
    mesh.from_pydata(edges,[],[(i,i+1,(i+3)%(n*2),(i+2)%(n*2)) for i in range(0,n*2,2)])
    mesh.update()
    obj = bpy.data.objects.new(key+' • race surface',mesh)
    obj['length'] = data['length']
    obj['width'] = widths[key]
    track.collection.objects.link(obj)
    side = calendar[key]['pitSide']
    def add(part,s,d,scale=1,yaw=None):
        x,y,z,h = points[round((s%data['length'])/4)%n]
        item = bpy.data.objects.new(part,parts[part].data)
        item.location = (x+cos(h)*d,y-sin(h)*d,z)
        item.rotation_euler.z = -h + (yaw if yaw is not None else (pi if d<0 else 0))
        item.scale=(scale,scale,scale)
        track.collection.objects.link(item)
    for i in range(-5,6):
        add('Wing' if key=='silverstone' else 'GarageSlim' if key=='zandvoort' else 'Garage',
            -36+i*20,side*(widths[key]/2+13))
    for i in range(-8,7):
        add('Stand',i*24,-side*(widths[key]/2+7))
    add('Bridge',4,0)
    add('Lights',4,0)
    for entry in anchors.get(key,[]):
        add(*entry)
    if key=='monaco':
        for s in range(1535,1878,6):add('Tunnel',s,0)
    if key=='sepang':
        for i in range(-8,6):add('Petal',i*24,-side*(widths[key]/2+7))
    if key=='suzuka':
        add('Deck',4694,0)
        add('Wheel',-231,78,1.3,-.56)
    if key=='spielberg':add('Ring',548,41,1.52,-.65)
    if key=='austin':add('Tower',4170,68,1.15,1.82)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(SCENES/'gp-tracks.blend'),compress=True)
