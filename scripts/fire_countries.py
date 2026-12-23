"""Land-only display classification; upstream Thai boundary always takes precedence."""
import gzip,json
from functools import lru_cache
from pathlib import Path

COUNTRIES={'LA':'ลาว','KH':'กัมพูชา','MM':'พม่า','MY':'มาเลเซีย','ID':'อินโดนีเซีย'}
BOUNDARIES=Path(__file__).resolve().parents[1]/'data/neighbour-fire-countries.geojson.gz'

@lru_cache(maxsize=1)
def polygons():
    data=json.loads(gzip.decompress(BOUNDARIES.read_bytes()));result=[]
    for f in data['features']:
        code=f['properties']['country_code']
        if code not in COUNTRIES:raise ValueError('Unexpected neighbour country')
        g=f['geometry'];parts=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
        for rings in parts:
            outer=rings[0];xs=[p[0] for p in outer];ys=[p[1] for p in outer]
            result.append((code,(min(xs),min(ys),max(xs),max(ys)),rings))
    return result

def in_ring(x,y,ring):
    inside=False
    for a,b in zip(ring,ring[1:]):
        if (a[1]>y)!=(b[1]>y) and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:inside=not inside
    return inside

def country(lon,lat):
    for code,(w,s,e,n),rings in polygons():
        if w<=lon<=e and s<=lat<=n and in_ring(lon,lat,rings[0]) and not any(in_ring(lon,lat,h) for h in rings[1:]):return code
    return None
