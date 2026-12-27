"""Игровые шасси Playne. Запускать в новом Blender 4.5 или в отдельном процессе bpy 4.5."""
from pathlib import Path
from math import sin, cos, pi, tau, copysign
import bpy
import bmesh
from mathutils import Vector
import gzip
import os
import json

root = Path(__file__).resolve().parents[1]
src = root / 'src'
assets = src / 'assets'
out = assets / 'gp26.glb'
paint = json.loads((src / 'gp' / 'paint.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

# Оси игрового мира X вправо, Y вверх, Z назад, размеры в метрах.
# Секции определяют ширину носа, высоту носа, вылет и ширину понтонов,
# высоту входа радиатора, высоту задней кромки, раскрытие и высоту кожуха,
# размер воздухозаборника над головой и высоту гребня. Пропорции по фото.
types = [
    ('SF-26',   .122,.205,-.357,.735,.570,.295,.286,.686,.114,.157),
    ('MCL40',   .128,.222,-.320,.742,.587,.269,.306,.711,.130,.129),
    ('W17',     .105,.247,-.422,.712,.524,.345,.249,.704,.126,.119),
    ('RB22',    .111,.207,-.370,.747,.552,.351,.255,.696,.119,.122),
    ('AMR26',   .157,.206,-.295,.684,.606,.241,.237,.654,.101,.193),
    ('A526',    .097,.239,-.392,.748,.599,.273,.250,.684,.151,.137),
    ('FW48',    .113,.224,-.379,.752,.580,.317,.289,.694,.121,.155),
    ('R26',     .125,.216,-.330,.688,.510,.374,.309,.670,.112,.187),
    ('VF-26',   .130,.211,-.390,.756,.576,.294,.307,.745,.118,.123),
    ('VCARB03', .119,.231,-.403,.725,.594,.291,.275,.714,.127,.148),
    ('MAC-26',  .141,.228,-.350,.737,.576,.320,.288,.697,.141,.174),
]
sides = (-1, 1)
# Области атласа. Статические оттенки в верхней полосе, ниже идут
# надписи на крыльях, шасси, боковинах и обтекателе двигателя.
BODY,FAIR,ACCENT,FORE,AFT,NOSE,COWL,HALO,MARK,TAIL = range(10)
METAL,RIM,CARBON,DARK,VISOR,GOLD,LED,WHITE,ORANGE,HELMET,BOARD,AIR,STEEL = range(10,23)
regions = {
    'rear': (0,40,710,134), 'fence':(720,40,888,134), 'plate':(900,40,1022,134),
    'port': (0,142,508,334), 'starboard':(514,142,1022,334),
    'leftfin':(0,342,508,518), 'rightfin':(514,342,1022,518),
    'flap': (0,528,488,637), 'nose':(680,528,1021,637)
}
def sat(x):
    return min(1., max(0., x))

def uv(patch, p):
    if isinstance(patch,int):
        return ((patch + .5)/32,1 - 16/640)
    if callable(patch):
        return patch(p)
    return (.1,.1)

def ink(name,u,v):
    x,y,a,b = regions[name]
    return ((x + 3 + sat(u)*(a-x-6))/1024, 1-(y + 3 + sat(v)*(b-y-6))/640)

def axis(shape, spread=1.):
    return copysign(abs(shape)**spread, shape)

def vec(v):
    return Vector(v)

class Part:
    def __init__(self, name):
        self.name = name
        self.v = []
        self.f = []
        self.info = []
    def add(self, vs, fs, patch, shade=False):
        first = len(self.v)
        self.v.extend([(x,-z,y) for x,y,z in vs])
        for i, face in enumerate(fs):
            self.f.append(tuple(first+n for n in face))
            k = patch[i] if isinstance(patch,list) else patch
            self.info.append((shade and (i < len(fs)-2 or shade=='all'), k))
    def emit(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.update()
        assert not mesh.validate(), self.name
        tex = mesh.uv_layers.new(name='Atlas')
        for face,(smooth,patch) in zip(mesh.polygons,self.info):
            face.use_smooth = smooth
            if isinstance(patch,tuple):
                patch=patch[1 if face.center.x>0 else 0]
            for loop in face.loop_indices:
                x,y,z = self.v[mesh.loops[loop].vertex_index]
                tex.data[loop].uv = uv(patch,(x,z,-y))
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new(self.name,mesh)
        bpy.context.collection.objects.link(obj)
        mesh.calc_loop_triangles()
        print(self.name, len(mesh.loop_triangles))
        return obj

def loft(rings, patch, shade=True, loop=False):
    vs=[v for row in rings for v in row]
    n=len(rings[0])
    count=len(rings)
    fs=[]
    for i in range(count if loop else count-1):
        a,b=i*n,(i+1)%count*n
        for j in range(n):
            k=(j+1)%n
            fs.append((a+j,a+k,b+k,b+j))
    if not loop:
        fs.extend([tuple(reversed(range(n))),tuple(range((count-1)*n,count*n))])
    part.add(vs,fs,patch, 'all' if loop and shade else shade)

def ring(z,x,y,w,h,n=12,e=.68):
    return [(x+w*axis(cos(tau*i/n),e),y+h*axis(sin(tau*i/n),e),z) for i in range(n)]

def stream(values,patch,n=12,e=.68):
    loft([ring(*a,n,e) for a in values],patch)

def box(x,y,z,w,h,d,p,bevel=0):
    # Фаски на торцах, доступных в крупном плане. Плоскости сохраняют раздельные нормали.
    a,b=w/2,h/2
    k=min(a*.7,b*.7,bevel)
    section = [(a,b-k),(a-k,b),(k-a,b),(-a,b-k),(-a,k-b),(k-a,-b),(a-k,-b),(a,k-b)] if k else [(a,b),(-a,b),(-a,-b),(a,-b)]
    loft([[(x+i,y+j,z+q*d/2) for i,j in section] for q in sides],p,False)

def panel(x,w,profile,p):
    # Обе стороны торцевой пластины имеют независимые UV.
    if callable(p) and abs(x)>.3:
        p=[CARBON]*len(profile)+([p,CARBON] if x<0 else [CARBON,p])
    loft([[(x+q*w/2,y,z) for z,y in profile] for q in sides],p,False)

def pipe(a,b,r,p,n=6,squash=1.0,width=None):
    a=vec(a)
    b=vec(b)
    tangent=(b-a).normalized()
    ref=vec((0,0,1)) if abs(tangent.y)>.9 else vec((0,1,0))
    u=tangent.cross(ref).normalized()
    v=tangent.cross(u)
    loft([[tuple(c+(u*cos(i*tau/n)+v*squash*sin(i*tau/n))*radius) for i in range(n)]
          for c,radius in ((a,r),(b,width or r))],p)

def chassis(k):
    _,nw,h,f,w,v,tail,b,cap,duct,fin = types[k]
    n=8 if low else 16
    # Ширина носа и скос плеча задаются отдельно для каждой машины.
    cone=[(-2.56,0,h,.067,.031),(-2.50,0,h+.004,nw*.78,.054),(-2.30,0,h+.028,nw,.061),
          (-1.88,0,.365,nw+.015,.097),(-1.6,0,.405,.177,.142),
          (-1.22,0,.416,.226,.221),(-.83,0,.415,.253,.247),(-.65,0,.42,.273,.235)]
    dimensions={z:(y,w) for z,_,y,w,_ in cone}
    def nosecoat(pos):
        x,y,z=pos
        mid,radius=dimensions[z]
        side=.438*x/radius if y>=mid else copysign(.48,x)
        return ink('nose',(-1.37-z)/1.18,.5+side)
    stream(cone,nosecoat,n,.54)
    # Обтекатели радиаторов с выраженным подрезом и наклонным тоннелем.
    for q in sides:
        name='port' if q<0 else 'starboard'
        vmap={}
        def podpaint(pos,name=name,q=q,vmap=vmap):
            x,y,z=pos
            u=(z-f-.025)/(1.31-f)
            return ink(name,u if q<0 else 1-u,vmap[pos])
        def pod(z,inside,outside,top,bottom,cut):
            return [(q*(inside+(outside-inside)*(u-cut*(1-t)*u)),bottom+t*(top-bottom),z) for u,t in
                    ([(1,.78),(.88,.97),(.2,1),(0,.75),(0,.2),(.35,0),(.87,.08)] if low else
                     [(1,.84),(.97,.955),(.86,1),(.62,.965),(.42,.954),(.225,.99),
                      (.055,.97),(0,.81),(0,.35),(.11,.03),(.51,0),(.80,.12),(.91,.39),(.98,.63)])]
        sections = [pod(f,.284,w-.028,v,v-.064,.095),
                    pod(f+.072,.228,w,v+.011,v-.161,.14),
                    pod(f+.28,.191,w+.012,v+.022,.218,.36),
                    pod(.355,.146,w-.025,v-.015,.123,.23),
                    pod(.737,.12,w-.09,(tail+v)*.50,.099,.082),
                    pod(1.105,.107,w-.221,tail-.023,.095,.044),
                    pod(1.36,.108,.264,tail-.092,.097,.012)]
        # Дальняя кромка подреза падает вниз. Без поправки надпись
        # разворачивается повторно при переходе на верхнюю часть понтона.
        for section in sections:
            vertical=([.349,.17,.08,.23,.55,.88,.79] if low else
                      [.317,.175,.094,.1,.132,.11,.15,.25,.68,.94,.98,.90,.70,.54])
            for point,t in zip(section,vertical):
                x,y,z=point
                a=sat((z-.24)/.402)
                vmap[point]=(1-a)*(.651-y)/.487+a*t
        loft(sections,podpaint)
        # Светлая губа над чёрным проёмом направлена к передней кромке.
        spread=w-.31
        aperture=.126 if k!=7 else .166
        stream([(f-.005,q*(w+.238)/2,v-.059,spread*.466,aperture*.45),
                (f+.092,q*(w+.238)/2,v-.078,spread*.448,aperture*.51)],DARK,n,.58)
        if not low:
            pipe((q*.29,v+.003,f-.023),(q*(w-.036),v-.008,f),.017,ACCENT,8,.50)
            for i in range(5):
                x=.395+(i*.047)
                pipe((q*x,v+.022,.015+i*.035),(q*(x-.05),v+.017,.245+i*.035),.011,CARBON,6,.31)
    # Кожух двигателя с плавным переходом в узкий хвост.
    hoodpaint=(lambda p: ink('leftfin',(p[2]-.135)/1.532,(1.00-p[1])/.621),
               lambda p: ink('rightfin',1-(p[2]-.135)/1.532,(1.00-p[1])/.621))
    def hood(z,r,top,base,flute):
        return [(r*axis(cos(tau*i/n),.79)*(1-flute*(sin(tau*i/n)+1)/2),
                 base+(top-base)*(sin(tau*i/n)+1)/2,z) for i in range(n)]
    loft([hood(.126,.299,.782,.156,.30),hood(.212,.362,.958,.138,.584),
          hood(.396,b+.058,.916,.105,.621),hood(.846,b,cap+.057,.122,.481),
          hood(1.19,b-.056,cap-.089,.149,.64),hood(1.49,.129,.535,.186,.47),
          hood(1.78,.107,.416,.188,.31)],hoodpaint)
    panel(0,.026,[(.334,.827),(.392,.903),(.971,cap+fin),(1.389,.536+fin),
                  (1.526,.464+fin*.27),(1.545,.446),(.934,.527)],[COWL]*7+[hoodpaint]*2)
    # Воздушный канал над шлемом и камера на дуге безопасности.
    stream([(.072,0,.879,duct,.107),(.158,0,.883,duct+.025,.118),
            (.306,0,.882,duct+.022,.116),(.538,0,.823,duct-.01,.066)],COWL,n)
    stream([(.064,0,.877,duct-.019,.081),(.086,0,.877,duct-.018,.082)],DARK,n,.78)
    if not low:
        for q in sides:
            pipe((q*.028,.799,.056),(q*.044,.961,.056),.007,CARBON)
        pipe((0,1,.142),(0,1.04,.148),.023,CARBON)
        box(0,1.041,.149,.207,.037,.062,MARK,.008)

def base():
    # Днище, диффузор, стойки подвески и поворотные кулаки.
    profile=[(-1.18,.097),(-.862,.069),(1.013,.051),(1.409,.060),
             (1.88,.113),(2.149,.186),(2.149,.219),(1.694,.157),
             (1.215,.107),(-1.13,.127)]
    panel(0,.934,profile,CARBON)
    if not low:
        box(0,.049,-.114,.219,.009,2.25,STEEL)
        for i in [-2,-1,1,2]:
            panel(i*.16,.008,[(1.063,.073),(2.143,.210),(2.145,.077),(1.42,.053)],DARK)
    for q in sides:
        panel(q*.608,.322,[(-1.135,.083),(-.63,.061),(1.169,.067),(1.306,.107),(-1.11,.119)],CARBON)
        panel(q*.755,.014,[(-1.109,.115),(-1.035,.371),(-.907,.412),(-.744,.237),(-.485,.17),(-.417,.092)],CARBON)
        if not low:
            pipe((q*.755,.399,-.911),(q*.75,.184,-.494),.009,ACCENT)
            pipe((q*.742,.132,-.445),(q*.756,.114,1.146),.022,ACCENT,6,.31)
            for i in range(3):
                panel(q*(.727-i*.051),.012,[(-1.146,.092),(-1.053,.23),(-.994,.358),(-.961,.227),(-.908,.096)],DARK)
            for i in range(5):
                panel(q*(.621-i*.032),.007,[(.713+i*.045,.084),(.89+i*.044,.149),(1.148,.116),(1.215,.068)],CARBON)
        for axle in [-1.7,1.7]:
            rear=axle>0
            x=.615 if not rear else .558
            for height,offset in [(.214,0),(.433,.04)]:
                for j in sides:
                    pipe((q*.086,(height+j*.024+offset) if j>0 and not rear else (.30 if height<.3 else .374),axle+j*(.281 if rear else (.257 if j<0 else .443))),
                         (q*(x+.094),height,axle+j*.035),.026,CARBON,4 if low else 8,.43)
            # Рокер соединён с монококом, тяги сходятся на поворотном кулаке.
            pipe((q*.096,.501,1.336) if rear else (q*.113,.533,-1.426),
                 (q*(x+.028),.208,axle),.022,STEEL if not low else CARBON,4 if low else 8,.64)
            # Тормозной барабан и торец оси видны при замене колеса.
            y=.355 if rear else .3525
            pipe((q*x,y,axle),(q*(x+.159),y,axle),.167,CARBON,8 if low else 26)
            if not low:
                pipe((q*(x+.158),y,axle),(q*(x+.177),y,axle),.142,STEEL,28)
                pipe((q*(x+.17),y,axle),(q*(x+.198),y,axle),.068,DARK,22)
                pipe((q*(x+.19),y,axle),(q*(x+.243),y,axle),.038,METAL,16)
                box(q*(x+.166),y,axle-.121,.057,.168,.059,ACCENT,.01)
                for j in range(8):
                    ts=tau*j/8
                    a=y+.11*cos(ts)
                    b=axle+.11*sin(ts)
                    pipe((q*(x+.171),a,b),(q*(x+.179),a,b),.014,DARK,5)
            if not low:
                pipe((q*.04,.291,axle+.062),(q*(x+.031),.295,axle+.096),.015,STEEL,8,.61)
                if rear:
                    pipe((0,.337,axle),(q*.633,.348,axle),.019,DARK,8)
                panel(q*x,.051,[(axle-.173,.241),(axle-.195,.462),(axle-.096,.542),
                                 (axle+.088,.533),(axle+.148,.29)],DARK)
                box(q*x,.4,axle-.196,.058,.133,.056,CARBON,.014)
                box(q*x,.403,axle-.229,.043,.095,.009,DARK)
    # Корпус коробки, выпускная труба, узел задней подвески.
    stream([(1.072,0,.359,.176,.162),(1.57,0,.365,.127,.14),
            (1.874,0,.35,.091,.109),(2.125,0,.322,.069,.077)],CARBON,8)
    pipe((0,.501,1.449),(0,.415,2.076),.063,METAL,8 if low else 28)
    pipe((0,.416,2.058),(0,.413,2.087),.055,DARK,8 if low else 28)
    box(0,.313,2.142,.135,.178,.065,CARBON,.011)
    if not low:
        for i in range(3):
            pipe((0,.419+i*.005,1.986-i*.061),(0,.419+i*.005,1.997-i*.061),.065,STEEL,20)
        for j in sides:
            for i in range(3):
                pipe((.059*j,.325+i*.028,2.16),(.347*j,.251+i*.035,1.622),.014,CARBON,6,.55)

def cockpit():
    n=8 if low else 16
    # Кокпит с углублением. Панели обрамляют внутреннюю чашу кресла.
    stream([(-.83,0,.361,.237,.226),(-.424,0,.283,.301,.186),
            (.006,0,.298,.324,.189),(.355,0,.347,.319,.261)],BODY,n,.49)
    for q in sides:
        stream([(-.74,q*.168,.488,.104,.157),(-.451,q*.221,.473,.078,.152),
                (-.012,q*.235,.467,.078,.192),(.213,q*.212,.498,.097,.216)],BODY,n,.48)
        if not low:
            # Стойки зеркал и наружная часть корпуса.
            pipe((q*.212,.603,-.462),(q*.53,.652,-.491),.013,CARBON)
            pipe((q*.464,.558,-.26),(q*.547,.646,-.465),.019,BODY,6,.44)
            box(q*.537,.659,-.501,.178,.062,.075,BODY,.019)
            box(q*.537,.658,-.461,.151,.046,.006,AIR,.009)
            pipe((q*.2,.654,-.09),(q*.213,.703,.109),.032,DARK)
    box(0,.451,-.15,.347,.081,.584,DARK)
    box(0,.603,.119,.398,.164,.125,CARBON,.024)
    if not low:
        box(0,.593,-.37,.234,.109,.055,CARBON,.025)
        for i in [-3,-2,-1,0,1,2,3]:
            box(.016*i,.639,-.345,.01,.004,.014,LED if i>0 else ACCENT)
    # Закрытый шлем без портретного сходства.
    stream([(-.265,0,.695,.058,.059),(-.239,0,.708,.116,.094),(-.181,0,.731,.14,.132),
            (-.109,0,.729,.141,.138),(-.053,0,.718,.113,.113),(-.027,0,.706,.082,.084)],HELMET,n,.91)
    stream([(-.276,0,.721,.061,.031),(-.241,0,.735,.121,.042),(-.176,0,.748,.146,.039),
            (-.118,0,.742,.146,.029)],VISOR,n,.66)
    if not low:
        pipe((0,.678,-.161),(0,.705,-.152),.144,BODY,28)
        box(0,.856,-.148,.065,.016,.083,WHITE,.004)
        pipe((0,.818,-.232),(0,.831,-.218),.081,WHITE,22,.55)
    # Гало из витой овальной трубы.
    for q in sides:
        rail=[(0,.824,-.611),(.097,.824,-.597),(.175,.821,-.545),(.208,.815,-.488),
              (.218,.809,-.336),(.222,.794,-.131),(.218,.777,-.035),(.203,.718,.043),(.19,.664,.105)]
        if low:rail=rail[::2]
        rings=[]
        for i,(x,y,z) in enumerate(rail):
            left=vec(rail[max(0,i-1)])
            right=vec(rail[min(len(rail)-1,i+1)])
            u=(right-left).normalized()
            a=u.cross(vec((0,1,0))).normalized()
            b=u.cross(a)
            points=[]
            for j in range(4 if low else 10):
                th=tau*j/(4 if low else 10)
                p=vec((x,y,z))+a*cos(th)*.029+b*sin(th)*.021
                points.append((p.x*q,p.y,p.z))
            rings.append(points)
        loft(rings,HALO)
    pipe((0,.629,-.556),(0,.817,-.609),.031,HALO,n,.54,width=.019)
    if not low:
        for z,h in ((-1.10,.688),(-1.22,.647)):
            pipe((0,.576,z),(0,h,z),.004,DARK,6)

def front():
    # Изогнутая трёхэлементная плоскость с низким центральным участком.
    for q in sides:
        for i in range(2):
            wings=[]
            for x,h in ((0,.0),(.21,.006),(.488,.037),(.761,.044),(.883,.034)):
                z=-2.632+.124*i+.038*x
                y=.079+.031*i+h
                wings.append([(q*x,y+j,z+k) for j,k in
                              [(0,.001),(.024,.022),(.056,.209),(.028,.114),(-.012,.045)]])
            loft(wings,FORE if i==0 else CARBON)
        panel(.096*q,.019,[(-2.506,.121),(-2.44,.115),(-2.313,.205),(-2.448,.23)],CARBON)
        def endplate(p,q=q):
            x,y,z=p
            return ink('fence',.5-(q*(z+2.31))/.512,(.302-y)/.246)
        panel(.881*q,.026,[(-2.574,.115),(-2.507,.146),(-2.32,.259),(-2.144,.292),
                           (-2.133,.096),(-2.344,.068),(-2.572,.083)],endplate)
        if not low:
            panel(q*.901,.084,[(-2.58,.081),(-2.531,.079),(-2.14,.087),(-2.127,.106),(-2.517,.102)],CARBON)
            pipe((q*.89,.111,-2.46),(q*.945,.122,-2.144),.009,ACCENT,6,.45)
            for x in [.193,.545,.741]:
                panel(q*x,.008,[(-2.39,.118),(-2.327,.21),(-2.218,.238),(-2.244,.115)],CARBON)

def fore_flap():
    for q in sides:
        wings=[]
        for x,h in [(.162,0),(.298,.046),(.616,.091),(.881,.068)]:
            wings.append([(q*x,y+h,-2.349+z) for y,z in
                       [(.142,0),(.158,.014),(.206,.195),(.194,.183),(.137,.025)]])
        loft(wings,lambda p: ink('flap',.5-p[0]/1.766,(-2.15-p[2])/.20))

def rear():
    for q in sides:
        panel(q*.098,.029,[(1.67,.389),(1.714,.469),(1.865,.664),(1.872,.747),
                           (2.063,.748),(2.01,.679),(1.953,.409),(1.886,.273)],CARBON)
        def endplate(p,q=q):
            x,y,z=p
            return ink('plate',.5-q*(z-2.082)/.48,(.98-y)/.38)
        panel(q*.544,.029,[(1.836,.735),(1.92,.767),(2.134,.846),(2.286,.975),
                           (2.342,.975),(2.339,.686),(2.169,.603),(1.933,.64)],endplate)
        if not low:
            panel(q*.565,.021,[(1.952,.661),(2.219,.689),(2.343,.729),(2.339,.713),(2.146,.663)],BODY)
            panel(q*.544,.032,[(1.912,.647),(2.284,.663),(2.308,.697),(1.983,.681)],CARBON)
            box(q*.544,.85,2.351,.019,.152,.014,LED)
    panel(0,1.08,[(1.834,.718),(1.864,.734),(2.051,.755),(2.114,.796),
                  (2.084,.759),(1.943,.702),(1.875,.699)],CARBON)
    if not low:
        for q in [-1,0,1]:
            panel(q*.417,.008,[(1.947,.723),(2.059,.827),(2.153,.838),(2.089,.771)],METAL)
        pipe((0,.761,1.918),(0,.824,2.144),.03,CARBON,8,.64,width=.014)

def aft_flap():
    # Верхние две створки поворачиваются относительно точки (0,.774,2.057).
    panel(0,1.059,[(2.054,.764),(2.061,.788),(2.283,.985),(2.298,.981),
                    (2.212,.886),(2.139,.805),(2.076,.763)],
          [AFT,lambda p: ink('rear',.5-p[0]/1.06,(.977-p[1])/.204),AFT]+
          [lambda p: ink('rear',.5+p[0]/1.06,(.977-p[1])/.204)]*3+[AFT,AFT,AFT])
    if not low:
        box(0,.981,2.293,1.06,.009,.025,AFT)
        box(0,.797,2.125,1.06,.009,.03,AFT)

def wheel(rear):
    # 18-дюймовый диск. Ось ступицы X, фронтальная грань направлена вправо.
    # Развёртка включает боковину, протектор и шесть проб для металла диска.
    n=16 if low else 40
    w=.185 if rear else .14
    r=.355 if rear else .3525
    def sidewall(p):
        return ((182-p[2]*174/r)/512,1-(182-p[1]*174/r)/512)
    def tread(p):
        from math import atan2
        a=atan2(p[2],p[1])/tau % 1
        return ((438+66*p[0]/w)/512,1-(6+386*a)/512)
    def seam(p):
        x,y=tread(p)
        return x, (y if y<.5 else y-386/512)
    def metal(i):
        return lambda p: ((380+23*i)/512,1-455/512)
    def lathe(section,patch):
        rings=[[(x,radius*cos(tau*j/n),radius*sin(tau*j/n)) for j in range(n)]
                for x,radius in section]
        loft(rings, patch, True, True)
    if low:
        section=[(w-.015,.01),(w-.001,r-.016),(w-.023,r),(-w+.023,r),(-w+.006,r-.016),(-w+.006,.01)]
        patches=[sidewall,sidewall,tread,sidewall,sidewall,metal(0)]
    else:
        section=[(w-.004,.222),(w,.248),(w,.32),(w-.006,r-.017),(w-.012,r-.007),
                 (w-.028,r-.001),(0,r),(-w+.028,r-.001),(-w+.018,r-.003),
                 (-w+.005,r-.016),(-w+.002,.29),(-w+.002,.222)]
        patches=[sidewall]*4+[tread]*4+[metal(0)]*4
    lathe(section,[seam if k==tread and j==n-1 else k for k in patches for j in range(n)])
    if low:
        return
    lathe([(w-.036,.18),(w-.036,.223),(w,.233),(w,.218),(w-.021,.208),(w-.021,.18)],metal(2))
    pipe((-w+.001,0,0),(w-.038,0,0),.223,metal(1),n)
    pipe((w-.041,0,0),(w-.032,0,0),.168,metal(3),n)
    pipe((w-.028,0,0),(w-.014,0,0),.071,metal(1),24)
    pipe((w-.019,0,0),(w+.002,0,0),.043,metal(4),12)
    pipe((w+.001,0,0),(w+.004,0,0),.03,metal(1),12)
    for i in range(10):
        t=tau*i/10
        a=(w-.019,.053*sin(t),.053*cos(t))
        for q in sides:
            b=(w-.012,.204*sin(t+q*.134),.204*cos(t+q*.134))
            pipe(a,b,.012,metal(2),6,.70,width=.009)
        pipe((w-.028,.139*sin(t),.139*cos(t)),(w-.03,.139*sin(t),.139*cos(t)),.006,metal(1),6)

# Обе детализации хранятся в одном GLB с общей для всех команд механикой.
parts={}
for low in (False,True):
    prefix='L' if low else 'H'
    for name,pieces in [('Shared',[base,cockpit]), ('Front',[front]),('FrontFlap',[fore_flap]),
                        ('Rear',[rear]), ('RearFlap',[aft_flap]),
                        ('TyreF',[lambda:wheel(False)]), ('TyreR',[lambda:wheel(True)])]:
        part=Part(prefix+name)
        for build in pieces:
            build()
        parts[part.name]=part.emit()
    for k in range(len(types)):
        part=Part(prefix+'Body'+str(k))
        chassis(k)
        parts[part.name]=part.emit()

bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_animations=False,
    export_yup=True,export_materials='NONE',export_normals=True,export_texcoords=True)
size=len(gzip.compress(out.read_bytes()))
print('Байт после gzip:',size)
assert size<1000000, 'Превышен бюджет загрузки GLB'

# Редактируемая сцена. По одной коллекции и одному корню на шасси, отдельные
# объекты для каждого колеса, неподвижных частей крыльев и поворотных створок.
scenes=Path(os.environ.get('PLAYNE_SCENES',root/'blender'/'scenes'))
scenes.mkdir(parents=True,exist_ok=True)
textures=scenes/'gp26-paint'
scene=bpy.context.scene
scene.name='Playne GP • 2026'
scene.unit_settings.system='METRIC'
scene.render.engine='BLENDER_EEVEE_NEXT'
scene.render.resolution_x=1920
scene.render.resolution_y=1080

def material(slot,name,base,rough):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    col=tuple((int(base[k:k+2],16)/255.)**2.2 for k in (0,2,4))+(1.,)
    mat.diffuse_color=col
    nodes=mat.node_tree.nodes
    surface=nodes.get('Principled BSDF')
    surface.inputs['Base Color'].default_value=col
    surface.inputs['Roughness'].default_value=rough
    if rough<.5:
        surface.inputs['Coat Weight'].default_value=1
        surface.inputs['Coat Roughness'].default_value=.11
    path=textures/(str(slot)+'.png')
    if path.exists():
        node=nodes.new('ShaderNodeTexImage')
        node.image=bpy.data.images.load(str(path))
        node.image.pack()
        node.location=(-425,300)
        mat.node_tree.links.new(node.outputs['Color'],surface.inputs['Base Color'])
    return mat

rubber=material(len(types),'Шины • M','1b1c21',.9)
for i,(name,*_) in enumerate(types):
    collection=bpy.data.collections.new(f'{i+1:02d} • {name}')
    scene.collection.children.link(collection)
    master=bpy.data.objects.new(name,None)
    master.empty_display_type='PLAIN_AXES'
    master.empty_display_size=.33
    master.location=((i%4-1.5)*2.87,(i//4-1)*6.35,0)
    collection.objects.link(master)
    skin=material(i,name+' • Ливрея',paint[i][0],.25)
    for key in ['Shared','Body'+str(i),'Rear','RearFlap','Front','FrontFlap','TyreF','TyreR']:
        mesh=parts['H'+key].data
        iswheel=key.startswith('Tyre')
        if not mesh.materials:
            mesh.materials.append(rubber if iswheel else skin)
        for q in sides if iswheel else [0]:
            suffix=key if not iswheel else key+('L' if q<0 else 'R')
            obj=bpy.data.objects.new(name+' • '+suffix,mesh)
            obj.parent=master
            collection.objects.link(obj)
            if iswheel:
                rear=key.endswith('R')
                obj.location=(q*(.765 if rear else .804),-1.7 if rear else 1.7,.355 if rear else .3525)
                obj.rotation_euler.z=pi if q<0 else 0
            else:
                obj.material_slots[0].link='OBJECT'
                obj.material_slots[0].material=skin
            if key.endswith('Flap'):
                # Перенос оси шарнира не меняет мировых координат вершин.
                hinge=vec((0,-2.057,.774) if key=='RearFlap' else (0,2.35,.148))
                obj.location=hinge
                if i==0:
                    for vert in mesh.vertices:
                        vert.co-=hinge
for obj in parts.values():
    bpy.data.objects.remove(obj,do_unlink=True)
bpy.data.orphans_purge(do_recursive=True)

studio=bpy.data.collections.new('Свет и камера')
scene.collection.children.link(studio)
def place(name,data,location):
    obj=bpy.data.objects.new(name,data)
    obj.location=location
    obj.rotation_euler=(-vec(location)).to_track_quat('-Z','Y').to_euler()
    studio.objects.link(obj)
    return obj

scene.world=bpy.data.worlds.new('Студия')
scene.world.color=(.135,.145,.186)
camera=bpy.data.cameras.new('Галерея')
camera.type='ORTHO'
camera.ortho_scale=29
scene.camera=place('Галерея',camera,(-21,9,21))
for k,xyz,watt,size in [(0,(-6,4,8),2240,10),(1,(4,2,7),1600,8),(2,(1,-8,6),1300,7)]:
    light=bpy.data.lights.new('Панель '+str(k),'AREA')
    light.energy=watt
    light.size=size
    place(light.name,light,xyz)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        view=area.spaces.active
        view.shading.type='SOLID'
        view.shading.color_type='TEXTURE'
        view.overlay.show_extras=False
        view.region_3d.view_distance=21
        view.region_3d.view_rotation=scene.camera.rotation_euler.to_quaternion()
        view.region_3d.view_perspective='ORTHO'
bpy.ops.wm.save_as_mainfile(filepath=str(scenes/'gp26.blend'),compress=True)
