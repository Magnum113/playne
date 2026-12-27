"""Blender 4.5 / bpy. Modular pit crew, service equipment and safety beacons.
Right-handed Z up, the car points along +Y. Units are metres. Run in an
empty Blender process: blender --background --factory-startup --python gp_pit.py
"""
from pathlib import Path
import os
from math import sin, cos, pi
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
project=Path(__file__).resolve().parents[1]
out=project/'src/assets/gp-pit.glb'
scenes=Path(os.environ.get('PLAYNE_SCENES',project/'blender/scenes'))
scenes.mkdir(parents=True,exist_ok=True)
bpy.context.scene.unit_settings.system='METRIC'
materials={}
parts=[]
def material(name,col,metal=0.,rough=.52):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*[x/255 for x in bytes.fromhex(col)],1)
    m.metallic=metal
    m.roughness=rough
    m.use_nodes=True
    node=m.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=m.diffuse_color
    node.inputs['Roughness'].default_value=rough
    node.inputs['Metallic'].default_value=metal
    materials[name]=m
    return m

suit=material('Uniform','ac0910',.07,.6)
fabric=material('Fabric','040509',.1,.77)
stripe=material('Reflective','dddde4',.43,.34)
lens=material('Visor','041521',.9,.12)
rim=material('Alloy','383d42',.97,.2)
rubber=material('Tread','030405',0,.91)
compound=material('Sidewall','fbc708',.02,.58)
badge=material('TeamPatch','fdfdff',0,.76)
piping=material('Piping','ffc835',.1,.68)
flash=material('Amber','ff6302',.15,.22)
led=material('Signal','03ff66',.13,.25)

def paint(obj,m,smooth=False):
    obj.data.materials.append(m)
    for p in obj.data.polygons:p.use_smooth=smooth
    parts.append(obj)
    return obj

def setaxis(o,vec,axis='Z'):
    o.rotation_mode='QUATERNION'
    o.rotation_quaternion=Vector(vec).to_track_quat(axis,'Y')

def ell(x,y,z,a,b,c,m,rx=0,ry=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=10,location=(x,y,z))
    o=bpy.context.object
    o.scale=(a,b,c)
    o.rotation_euler=(rx,ry,0)
    return paint(o,m,True)

def tube(a,b,r,m,tip=None,n=12):
    a=Vector(a);b=Vector(b)
    bpy.ops.mesh.primitive_cone_add(vertices=n,radius1=r,radius2=r if tip is None else tip,
                                    depth=(b-a).length,location=(a+b)/2)
    obj=bpy.context.object
    setaxis(obj,b-a)
    paint(obj,m)
    for p in obj.data.polygons:p.use_smooth=abs(p.normal.z)<.87
    return obj

def block(x,y,z,w,d,h,m,bevel=.006):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    o=bpy.context.object
    o.scale=(w,d,h)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        mod=o.modifiers.new('Rolled corners','BEVEL')
        mod.width=min(bevel,min(w,d,h)*.43)
        mod.segments=2
        mod.harden_normals=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return paint(o,m)

def bundle(name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]
    bpy.ops.object.join()
    obj=parts[0]
    obj.name=name
    obj.data.name=name
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR',center='MEDIAN')
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    obj.data.validate()
    obj.data.update()
    parts.clear()
    return obj

def hoop(x,major,minor,m):
    bpy.ops.mesh.primitive_torus_add(major_radius=major,minor_radius=minor,
        major_segments=40,minor_segments=6,location=(x,0,0),rotation=(0,pi/2,0))
    paint(bpy.context.object,m,True)

# A mechanic crouched beside a wheel. Inboard knee on the ground, outside
# foot loaded. The upper body and the arms have separate animation pivots.
for side in [-1,1]:
    y=side*.128
    hip=(.068,y,.49)
    knee=(-.223,y*1.35,.312) if side==1 else (-.054,y*1.3,.085)
    heel=(-.103,y*1.39,.075) if side==1 else (.315,y*1.56,.078)
    tube(hip,knee,.114,suit,.096)
    ell(*knee,.112,.105,.094,fabric)
    tube(knee,heel,.092,suit,.057)
    ell(heel[0]-.047,heel[1],heel[2],.14,.078,.073,fabric)
    block(heel[0]-.046,heel[1],.025,.254,.142,.024,rubber)
    ell(heel[0]-.094,heel[1],heel[2]+.025,.078,.075,.025,stripe)
    tube(Vector(knee).lerp(Vector(heel),.64),Vector(knee).lerp(Vector(heel),.73),.082,fabric,.075)
    tube(Vector(knee).lerp(Vector(heel),.80),Vector(knee).lerp(Vector(heel),.834),.074,piping,.071)
    for k in range(3):
        block(heel[0]-.107+.038*k,heel[1],.015,.022,.143,.017,fabric,.003)
ell(.07,0,.485,.17,.22,.123,fabric)
bundle('Knees')
# Tapered Nomex suit and FIA style enclosed helmet.
ell(-.046,0,.726,.154,.236,.332,suit,ry=-.5)
ell(.041,0,.562,.163,.213,.049,fabric,ry=-.46)
ell(.021,0,.60,.164,.213,.018,stripe,ry=-.46)
ell(-.149,0,.914,.155,.235,.145,fabric,ry=-.48)
ell(-.135,0,.946,.148,.244,.092,suit,ry=-.48)
tube((-.183,0,.938),(-.273,0,1.077),.101,fabric)
ell(-.287,0,1.092,.157,.142,.158,suit,ry=-.47)
ell(-.327,0,1.085,.14,.146,.114,fabric,ry=-.49)
ell(-.361,0,1.069,.115,.143,.086,lens,ry=-.51)
ell(-.363,0,1.032,.112,.136,.04,stripe,ry=-.51)
ell(-.337,0,1.009,.12,.126,.055,suit,ry=-.51)
for side in [-1,1]:
    tube((-.293,side*.138,1.095),(-.293,side*.151,1.095),.033,rim)
    ell(-.115,.231*side,.845,.055,.018,.062,stripe,ry=-.44)
    ell(-.08,.199*side,1,.057,.032,.02,stripe,ry=-.44)
    # Ear protection, helmet cheek strip and articulated radio cable.
    tube((-.293,side*.14,1.095),(-.293,side*.156,1.095),.044,fabric)
    tube((-.293,side*.156,1.095),(-.293,side*.161,1.095),.027,piping)
    tube((-.248,side*.118,1.165),(-.167,side*.062,1.139),.009,stripe,n=8)
    tube((-.167,side*.062,1.139),(-.148,side*.002,1.132),.009,stripe,n=8)
    for p,q in [((-.292,.158,1.077),(-.194,.164,1.014)),
                ((-.194,.164,1.014),(-.112,.156,1.001)),
                ((-.112,.156,1.001),(-.065,.148,.934))]:
        tube((p[0],side*p[1],p[2]),(q[0],side*q[1],q[2]),.009,fabric,n=7)
    for j in range(3):
        tube((-.052+.039*j,side*.12,.946-.078*j),(-.037+.044*j,side*.164,.91-.073*j),.008,piping,n=6)
    tube((-.068,side*.171,.91),(.104,side*.153,.595),.014,fabric,n=7)
    tube((-.069,side*.167,.925),(.108,side*.15,.606),.007,stripe,n=7)
    for j in range(4):
        tube((.094,.04*side,.681-j*.016),(.089,.108*side,.66-j*.014),.006,suit,n=6)
# Sewn team identification panel, curved to the back of the suit.
vertices=[]
faces=[]
for j in range(3):
    dz=(j-1)*.063
    for i in range(11):
        y=(i-5)*.029
        x=.164*(1-(y/.236)**2-(dz/.332)**2)**.5
        vertices.append((-.046+x*cos(.5)-dz*sin(.5), y, .726+x*sin(.5)+dz*cos(.5)))
        if i and j:
            k=j*11+i
            faces.append((k-12,k-11,k,k-1))
panel=bpy.data.meshes.new('Pit crew badges')
panel.from_pydata(vertices,[],faces)
panel.update()
o=bpy.data.objects.new('Team back',panel)
bpy.context.collection.objects.link(o)
paint(o,badge,True)
bundle('Helmet')
for gun in (True,False):
    for side in [-1,1]:
        shoulder=(-.148,side*.224,.911)
        elbow=(-.218,side*.252,.611)
        wrist=(-.472,side*(.064 if gun else .242),.462)
        tube(shoulder,elbow,.089,suit,.071)
        ell(*shoulder,.092,.097,.092,suit)
        ell(*elbow,.077,.079,.077,fabric)
        tube(elbow,wrist,.076,suit,.044)
        tube(Vector(elbow).lerp(Vector(wrist),.68),Vector(elbow).lerp(Vector(wrist),.77),.064,stripe,.061)
        ell(*wrist,.081,.049,.069,fabric,ry=-.85)
        for f in range(4):
            centre=(-.51,wrist[1]+side*(.004+f*.01),.439+f*.012)
            ell(*centre,.053,.021,.022,rubber,ry=-.73)
        tube(Vector(shoulder).lerp(Vector(elbow),.31),Vector(shoulder).lerp(Vector(elbow),.44),.089,fabric,.085)
        tube(Vector(shoulder).lerp(Vector(elbow),.44),Vector(shoulder).lerp(Vector(elbow),.51),.086,piping,.084)
    if gun:
        tube((-.364,0,.425),(-.565,0,.425),.071,rim,.068,16)
        tube((-.365,0,.425),(-.408,0,.425),.076,compound)
        tube((-.565,0,.425),(-.726,0,.425),.038,fabric,.029)
        tube((-.708,0,.425),(-.756,0,.425),.044,rim)
        tube((-.454,0,.425),(-.409,.018,.283),.034,fabric)
        tube((-.41,.018,.29),(-.27,.035,.23),.019,flash,.015)
        for x in [-.421,-.466,-.51]:
            tube((x,0,.425),(x-.013,0,.425),.074,fabric)
        block(-.449,0,.515,.075,.088,.03,led)
    bundle('WheelGun' if gun else 'Carry')

# New or removed wheel, its rim, raised tyre shoulder and coloured compound ring.
tube((-.141,0,0),(.141,0,0),.35,rubber,n=40)
for direction in (-1,1):
    x=direction*.14
    hoop(x,.318,.032,rubber)
    hoop(x*1.225,.299,.009,compound)
    hoop(x*1.19,.278,.0035,compound)
    hoop(x*1.1,.225,.019,rim)
    tube((x,0,0),(x*1.184,0,0),.23,fabric,n=32)
    tube((x,0,0),(x*1.3,0,0),.063,rim)
    for i in range(10):
        a=i*pi/5
        tube((x*1.212,0,0),(x*1.212,.227*sin(a),.227*cos(a)),.013,rim,.009)
bundle('Spare')

# Trolley jack, warning beacon, broken wing endplates and shards.
for side in [-1,1]:
    tube((-.82,.13*side,.055),(-.024,.16*side,.055),.033,rim)
    tube((-.075,.12*side,.082),(-.075,.209*side,.082),.08,rubber)
tube((-.855,-.18,.065),(-.855,.18,.065),.035,rim)
tube((-.044,0,.066),(.43,0,.829),.032,rim)
tube((.42,-.237,.822),(.42,.237,.822),.033,compound)
block(-.37,0,.07,.29,.26,.055,suit,.02)
bundle('Jack')
block(0,0,.039,1.06,.213,.076,fabric,.03)
for i in [-1,1]:
    block(i*.366,0,.113,.336,.182,.095,flash,.023)
    block(i*.093,0,.113,.144,.171,.087,led,.017)
    block(i*.34,0,.021,.082,.23,.041,rim)
bundle('Beacon')
block(0,0,0,.67,.23,.034,fabric)
block(.29,0,.043,.039,.293,.165,suit,.008)
block(.0,-.076,.007,.67,.029,.037,suit)
bundle('Fin')
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=.085)
o=bpy.context.object
o.scale=(1.61,.62,.082)
paint(o,fabric)
bundle('Chip')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True,
    export_yup=True,export_extras=False, export_animations=False, export_texcoords=False)
# The .blend keeps named modules at their common origin. A second collection
# assembles the working pose, making grip, spacing and scale easy to inspect.
parts={o.name:o for o in bpy.context.scene.objects}
modules=bpy.context.collection
layout=bpy.data.collections.new('Pit lane · assembled rig')
bpy.context.scene.collection.children.link(layout)
for o in parts.values():
    o.hide_set(True)
    o.hide_render=True
def instance(name,x,y,z,yaw=0):
    obj=parts[name].copy()
    layout.objects.link(obj)
    obj.hide_set(False)
    obj.hide_render=False
    obj.location=(x,y,z)
    obj.rotation_mode='XYZ'
    obj.rotation_euler=(0,0,yaw)
for i in [1,-1]:
    for j in [1,-1]:
        for off in [0,.74,-.74]:
            for n in ('Knees','Helmet','Carry' if off else 'WheelGun'):
                instance(n,i*1.74,j*1.7+off,0,0 if i>0 else pi)
        instance('Spare',i*1.18,j*1.7+.74,.35)
    instance('Jack',0,i*3.35,0,i*pi/2)
bpy.ops.wm.save_as_mainfile(filepath=str(scenes/'gp-pit.blend'),compress=True)
print('Exported',out.stat().st_size)
