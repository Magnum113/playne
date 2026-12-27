"""Generate metric GP centre lines for the Blender scene and runtime.

Run with Python (numpy, scipy). Optional argument is a path to the pinned
f1-circuits.geojson. Source attribution in src/assets/gp-tracks-LICENSE.txt.
Lengths and start locations correspond to the 2026 layouts. Elevation curves
are artistic samples for driving, not surveyed altimetry.
"""
from pathlib import Path
import math
import hashlib
import json
import sys
import urllib.request

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d

ROOT = Path(__file__).resolve().parents[1]
GPS = 'https://raw.githubusercontent.com/bacinger/f1-circuits/fda4a2f74728fa033c81ba8d3b628966a4a095d2/f1-circuits.geojson'
DIGEST = '71b8ca6b456994c34320f39c1f5682a09cab87f632e4eb3f5b318106ba609c63'
# GeoJSON id, length (m), distance to timing line, (distance, height) pairs.
ROUTES = {
    'monza': ('it-1922', 5793, 0,
        [(475,2), (845,3), (1700,5), (2160,8), (2540,8.5), (3150,-1),
         (3420,3.8), (3750,3.2), (4500,-2.5), (4880,-4.3), (5200,-3.3)]),
    'spa': ('be-1925', 7004, 0,
        [(238,3.6), (540,-12), (865,-34), (922,-35.7), (1040,-18),
         (1145,-2.5), (1280,2.5), (1610,15), (2180,48), (2410,52.2),
         (2740,42), (2950,21), (3250,3.8), (3660,-21), (3820,-24),
         (4210,-33), (4620,-43), (5020,-50), (5350,-45), (5900,-32),
         (6200,-23), (6430,-10.4), (6650,-4.3)]),
    'silverstone': ('gb-1948', 5891, 3180,
        [(255,0), (600,-2.8), (935,-4.1), (1190,-2.7), (1530,-2.2),
         (1950,-5), (2300,-3.7), (2940,0), (3340,1.3), (3660,.4),
         (3970,3.3), (4460,6.8), (4810,6.3), (4980,5.1), (5430,-1.7), (5650,-1.1)]),
    'spielberg': ('at-1969', 4326, 0,
        [(105,2), (231,9.3), (335,16.9), (501,14), (840,20), (1010,36.4),
         (1220,59.9), (1280,65), (1360,61.8), (1650,38.3), (1830,24.3),
         (2090,15), (2290,16.2), (2400,17), (2720,9), (3030,4),
         (3350,13), (3600,17.1), (3790,13.4), (4000,2.5), (4170,.3)]),
    'suzuka': ('jp-1962', 5807, 0,
        [(210,-9.6), (485,-18.7), (615,-19), (1010,-8), (1450,1),
         (1890,11), (2070,6.7), (2260,.7), (2380,-.8), (2680,8.7),
         (2810,8), (3100,6.7), (3580,18.3), (3880,21.4), (4210,17),
         (4540,10.8), (4740,9.8), (5190,14.4), (5360,13.1), (5650,6)]),
    'interlagos': ('br-1940', 4309, 0,
        [(280,3), (495,-13), (755,-24), (946,-26), (1390,-36), (1560,-40),
         (1760,-36), (2090,-20), (2220,-7), (2330,-6), (2530,-13), (2670,-22),
         (2780,-23), (2910,-21), (3160,-32), (3260,-32.8), (3650,-13), (4050,-3)]),
    'austin': ('us-2012', 5513, 0,
        [(60,.8), (245,18.2), (343,30.5), (433,24), (672,8.7), (1100,13),
         (1450,11.4), (1890,5), (2190,6), (2410,4), (2900,10.3), (3270,15.2),
         (3490,13.7), (3780,5.7), (4130,4.7), (4410,9), (4870,2.2), (5040,-.4), (5390,-.2)]),
    'melbourne': ('au-1953',5278,0,
        [(120,0),(540,2.1),(1050,-1.7),(1650,-2.1),(2110,-1.5),(2690,-3),
         (3260,-.8),(3680,2.4),(4070,3.8),(4460,1.1),(4810,.5)]),
    'shanghai': ('cn-2004',5451,5180,
        [(80,0),(362,1.4),(476,9),(560,10.8),(750,4.1),(1170,1.3),(1670,2),
         (2030,7),(2260,3),(2510,.8),(3170,-1.5),(3590,2.5),(4200,3.6),(4690,-1.9),(5200,.1)]),
    'miami': ('us-2022',5412,0,
        [(80,0),(451,-.8),(965,1.1),(1612,.3),(2420,1.4),(2880,3.5),(3100,6.9),
         (3216,5.8),(3390,0),(4190,.6),(4950,1.6)]),
    'montreal': ('ca-1978',4361,112,
        [(115,0),(516,1.8),(816,-1.2),(1050,1.9),(1240,3),(1510,-1),(2080,2.6),
         (2460,-.3),(2800,-1.4),(3320,1.3),(3820,1.2),(4070,.3)]),
    'monaco': ('mc-1929',3337,2406,
        [(45,.2),(212,1.3),(278,5.1),(466,20.2),(626,34.4),(759,40),(856,39.4),
         (956,36.3),(1080,26.8),(1170,20.2),(1258,13.8),(1320,11.9),(1420,4.8),
         (1510,3.1),(1650,2.3),(1890,4.7),(2070,.1),(2190,-1.2),(2400,-1.2),
         (2680,-.8),(2820,-.6),(2980,.8),(3125,.9),(3270,0)]),
    'barcelona': ('es-1991',4657,0,
        [(72,-2),(610,-14),(729,-14.4),(1060,-1.8),(1420,9.3),(1680,12.4),(1920,8),
         (2050,-1),(2270,-9),(2440,-12.1),(2710,4.2),(2870,14.4),
         (3290,-1.6),(3560,1.8),(3820,9.7),(4010,5),(4360,2.1)]),
    'hungaroring': ('hu-1986',4381,0,
        [(42,-.8),(342,-12.8),(710,-22.2),(890,-24),(1180,-17.5),(1530,6.4),(1780,9.6),
         (2250,7.3),(2570,10.4),(2880,7.1),(3210,2.6),(3540,-6.8),(3890,-3.1),(4127,.6)]),
    'zandvoort': ('nl-1948',4259,132,
        [(35,0),(326,-2.2),(642,.5),(832,-2.7),(1030,4.5),(1300,13.1),(1540,8.5),
         (1790,2.1),(2020,.6),(2140,4.5),(2400,2.7),(2770,8.4),(3150,.8),
         (3390,-.6),(3620,.4),(3870,1.5)]),
    'madrid': ('es-2026',5414,0,
        [(15,.2),(308,2.7),(822,4.8),(1210,3.6),(1580,-7.3),(1770,-4),
         (1980,9),(2180,12.7),(2450,10.2),(2870,-3.1),(3040,-5.7),(3460,1.4),
         (3716,10.4),(4050,13.7),(4330,4.7),(4700,1.2),(4995,-.4)]),
    'baku': ('az-2016',6003,5910,
        [(90,.4),(786,2.7),(1550,5.2),(1770,6.2),(2050,9.1),(2470,12.4),
         (2640,14),(2790,24.5),(2980,26.4),(3230,24.1),(3620,18.3),
         (3870,16.3),(4140,-1.3),(4660,-.6),(5430,.2)]),
    'sepang': ('my-1999',5543,0,
        [(45,-1),(352,-6.1),(640,-13.1),(920,-9.6),(1350,5.4),(1580,3.3),(1810,-3.6),
         (2310,-7.4),(2590,-9.7),(2920,-14.3),(3200,-3.4),(3700,3.8),(4050,-1.3),
         (4530,-4.8),(4835,-.6),(5210,2.4)]),
    'singapore': ('sg-2008',4927,0,
        [(93,0),(371,.8),(876,-.3),(1480,1.3),(1860,3.6),(2020,.1),(2450,.5),(2800,4.1),
         (3030,-.5),(3320,1.2),(3580,3.5),(3900,2.4),(4230,-.5),(4640,.2)]),
    'mexico': ('mx-1962',4304,302,
        [(50,0),(814,-1.9),(1330,-1.1),(1900,.8),(2340,-.5),(2900,1.4),(3210,2.6),
         (3560,.3),(3940,-.7)]),
    'vegas': ('us-2023',6201,6180,
        [(12,-.2),(320,-1.3),(868,-2.7),(1470,-6),(1960,-9.3),(2280,-6.9),
         (2660,-3.2),(3020,3.2),(3620,5.2),(4100,8.3),(4670,7.1),(5130,5.8),
         (5400,4.5),(5820,1.3),(6050,.8)]),
    'lusail': ('qa-2004',5419,0,
        [(105,0),(515,-2.6),(831,-1.9),(1440,1.7),(1950,2.4),(2470,4.8),(2930,.2),
         (3320,-3.2),(3680,-3.5),(4200,2.1),(4680,1.3),(4990,-.7)]),
    'yasmarina': ('ae-2009',5281,0,
        [(45,.1),(280,1.2),(507,8.5),(655,9.1),(884,3.1),(1330,.3),(2220,1.2),
         (2580,-.5),(3240,1.2),(3560,.1),(4090,-.7),(4520,-.5),(4830,1.2),(5080,.6)]),
}

def distances(xy):
    return np.cumsum([0, *np.linalg.norm(np.diff(xy, axis=0), axis=1)])


def build(key, coordinates, length, offset, profile):
    # Local tangent plane; centimetre-scale resolution is plenty for a lap.
    if key == 'singapore':
        coordinates = coordinates[::-1]
    origin = coordinates[0]
    xy = (coordinates - origin) * 111194.9 * [math.cos(np.deg2rad(origin[1])), 1]
    d = distances(xy)
    s = np.arange(0, d[-1], .5)
    poly = np.stack([np.interp(s, d, v) for v in xy.T], axis=1)
    # Smooth the tangent angles instead of cutting the apexes off chicanes.
    # Compensate the small integration drift locally over the adjoining straights.
    tangent = np.arctan2(*np.diff(np.vstack((poly, poly[0])), axis=0).T)
    smooth = np.unwrap(np.tile(tangent, 3))
    h = gaussian_filter1d(smooth, 29)[len(s):2*len(s)]
    h = np.unwrap(h)
    turn = np.abs(np.gradient(h))
    ease = np.clip((.0011-gaussian_filter1d(turn, 65, mode='wrap'))/.0011, 0, 1)
    broad = gaussian_filter1d(smooth, 65)[len(s):2*len(s)]
    h += ease**2 * np.arctan2(np.sin(broad-h), np.cos(broad-h))
    dif = np.diff(np.vstack((poly, poly[0])), axis=0)
    correction = gaussian_filter1d(dif - np.stack((np.sin(h), np.cos(h)), axis=1)*.5,
                                    110, axis=0, mode='wrap')
    points = np.cumsum(np.vstack(([0,0], .5*np.stack((np.sin(h), np.cos(h)), axis=1) + correction)), axis=0)
    # The two sides of the divided promenade in Baku share one narrow
    # centre barrier. Allow both ribbons a kerb, runoff and enough clearance
    # for the game camera. Apply a smooth lateral shift to the affected blocks.
    if key == 'baku':
        from scipy.spatial import cKDTree
        for _ in range(3):
            neighbours = cKDTree(points[::6])
            ds, idx = neighbours.query(points, k=19)
            diff = abs(np.arange(len(points))[:,None] - idx*6)
            ds[np.minimum(diff,len(points)-diff)<80]=1e6
            hit = np.argmin(ds,axis=1)
            near = points[idx[np.arange(len(points)),hit]*6]
            radius = np.min(ds,axis=1)[:,None]
            change = (points-near)*np.maximum(0,(18.5-radius)*.58)/np.maximum(.05,radius)
            points += gaussian_filter1d(change,42,axis=0,mode='wrap')
    d = distances(points)
    s = np.arange(0, length, .5)
    start = np.interp(offset, np.arange(len(d))*.5, d)
    xy = np.stack([np.interp((s*d[-1]/length + start) % d[-1], d, v) for v in points.T], axis=1)
    xy = (xy - xy[0])*length/d[-1]
    heading = np.unwrap(np.arctan2(*(np.roll(xy,-1,axis=0)-np.roll(xy,1,axis=0)).T))
    a = heading[0]
    x, z = (xy @ [[np.cos(a), -np.sin(a)], [-np.sin(a), -np.cos(a)]]).T
    heading -= a
    # Fit the vertical profile smoothly through the lap seam.
    knots, heights = np.array(profile).T
    knots = np.r_[knots-length, knots, knots+length]
    y = gaussian_filter1d(PchipInterpolator(knots, np.tile(heights,3))(s), 30, mode='wrap')
    y -= y[0]
    idx = np.arange(0, len(s), 8)
    data = np.column_stack((x, y, z, heading))[idx] * (1000,1000,1000,1000000)
    winding = round(heading[-1]/(2*np.pi))
    print('%-13s %4sm, elevation %.1fm, gradient %.1f%%...%.1f%%, min radius %.1fm' % (
        key, length, np.ptp(y), np.gradient(y).min()*200, np.gradient(y).max()*200,
        .5 / np.max(np.abs(np.gradient(heading)))))
    # Store second differences of the rounded coordinates. Long straights
    # compress to near zero. Two integer prefix sums restore them losslessly.
    coords = np.rint(data).astype(int)
    dd = np.diff(coords, n=2, axis=0, prepend=np.zeros((2,4),dtype=int))
    return dict(length=length, winding=winding, dd=dd.flatten().tolist())


if __name__ == '__main__':
    raw = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(GPS).read()
    assert hashlib.sha256(raw).hexdigest() == DIGEST
    paths = {f['properties']['id']: f['geometry']['coordinates'] for f in json.loads(raw)['features']}
    routes = {}
    for key, (location, length, shift, profile) in ROUTES.items():
        routes[key] = build(key, np.asarray(paths[location]), length, shift, profile)
    (ROOT/'src/gp/routes.json').write_text(json.dumps(routes, separators=(',',':'))+'\n')
