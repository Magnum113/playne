"""Generate one packed surface mask for Three.js. Run with numpy and Pillow.
R is road spray, G is paint abrasion, B is the fracture pattern in glass.
No colour space conversion, alpha premultiplication or external source images.
"""
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parents[1] / "src/materials/wear.webp"
rng = np.random.default_rng(7633)
size = 384


def field(period):
    v = rng.random((period, period))
    t = np.arange(size)*period / size
    a = t.astype(int)
    b = (a+1) % period
    k = (t-a)**2*(3-2*(t-a))
    cols = v[:, a]*(1-k) + v[:, b]*k
    return cols[a]*(1-k[:, None]) + cols[b]*k[:, None]


def stamp(canvas, coords, ink, width):
    pts = np.array(coords)
    for dx in [-size, 0, size]:
        for dy in [-size, 0, size]:
            q = pts + [dx,dy]
            if np.all(q.max(0)>-width) and np.all(q.min(0)<size+width):
                canvas.line([tuple(p) for p in q], int(ink), width=width)


dirt = .33*field(5) + .27*field(14) + .18*field(37) + .14*field(87) + .08*field(208)
dirt = Image.fromarray((np.clip((dirt-.25)*1.45,0,1)*200).astype('uint8'))
draw = ImageDraw.Draw(dirt)
for i in range(2520):
    # Drops stretch along the direction of the spray, with finer satellites.
    x,y = rng.integers(0,size,2)
    if i<480:
        r = 1 + rng.random()**3*3
        stamp(draw, [(x,y),(x-r*r*1.6,y+r*.7)], rng.integers(107,201), max(1,int(r*.9)))
    else:
        r = .1+rng.random()**5*1.5
    k=int(rng.integers(108,255))
    for ox in [-size,0,size]:
        for oy in [-size,0,size]:
            u,v=x+ox,y+oy
            if -4<=u<=size+4 and -4<=v<=size+4:
                draw.ellipse((u-r,v-r,u+r*1.4,v+r),fill=k)

paint = Image.new("L", (size,size))
draw = ImageDraw.Draw(paint)
for i in range(11):
    x,y = rng.integers(0,size,2)
    slope = rng.uniform(-.18,.16)
    for j in range(32):
        pos = np.array([x+rng.uniform(-74,52),y+rng.normal(0,14)])
        for k in range(rng.integers(2,12)):
            seg = rng.uniform(2,15)
            end = pos+[seg,slope*seg+rng.normal(0,1.3)]
            if rng.random()>.15:
                stamp(draw,[pos,end],rng.integers(78,256),2 if j<6 else 1)
            pos=end

glass = Image.new("L", (size,size))
draw = ImageDraw.Draw(glass)
center = np.array([.50,.50])*size
def ray(a,d):
    return center+np.array([math.cos(a),math.sin(a)])*d


directions = np.arange(19)*math.tau/19+rng.uniform(-.13,.13,19)
for a in directions:
    prev = center
    for i in range(rng.integers(9,24)):
        nr=7+7*i
        end=ray(a+rng.uniform(-.021,.021),nr)
        draw.line([tuple(prev),tuple(end)],fill=int(rng.integers(160,255)),width=2 if i<6 else 1)
        if i>3 and rng.random()<.30:
            draw.line([tuple(prev),tuple(ray(a+rng.uniform(-.23,.23),nr+14))],fill=120)
        prev=end
for radius in [14,27,45,73,109,137]:
    pts=[tuple(ray(a, radius*rng.uniform(.78,1.12))) for a in directions]
    for i,p in enumerate(pts):
        if rng.random()>.08+radius*.004:
            draw.line([pts[i-1],p],fill=int(rng.integers(127,249)))
for _ in range(210):
    x,y=ray(rng.uniform(0,math.tau),rng.random()**2*53)
    draw.ellipse((x-1,y-1,x+1,y+1),fill=int(rng.integers(150,255)))

# Preserve individual thin chips, while keeping the noise channel inexpensive.
red = Image.fromarray((np.asarray(dirt) // 8)*8)
tex = Image.merge("RGB",(red,paint,glass))
out.parent.mkdir(parents=True,exist_ok=True)
tex.save(out, lossless=True,method=6)
assert np.array_equal(np.asarray(tex),np.asarray(Image.open(out)))
print(out, out.stat().st_size)
