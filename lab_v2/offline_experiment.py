"""Reproducible cached/synthetic chunk experiment; no downloads/cloud writes."""
import json
import struct
from pathlib import Path

from .chunks import pack, decode, select_chunks
from .policy import CACHE, ROOT


def synthetic(model):
    spacing, hours, count = (.1, 3, 40) if model == 'ecmwf_ifs' else (.25, 1, 120)
    nx, ny = 11, 9
    return dict(model_id=model, model_run_at=0, stage='synthetic-fixture-not-weather',
                grid=dict(west=100, north=8, step=spacing, nx=nx, ny=ny),
                frames=[dict(start=t*hours*3600, time=(t+1)*hours*3600,
                             rain_mm=[None if i%17==0 else (i+t)%25/3 for i in range(nx*ny)],
                             u=[(i%7-3)/2 for i in range(nx*ny)],v=[(i%5-2)/3 for i in range(nx*ny)]) for t in range(count)])


def experiment():
    report={'scope':'lab-v2-offline-chunk-experiment','network_requests':0,
            'cloud_execution_enabled':False,'cached':{},'synthetic':{},
            'limits':['Synthetic compression is not a real forecast size prediction',
                      'Offline chunk protocol and retention are not connected to R2/uploader',
                      'Cached GFS remains one 3h interval; synthetic GFS has explicit 1h fixtures']}
    for model in ('ecmwf_ifs','gfs_global'):
        cached=json.loads((CACHE/'local-poc'/f'{model}.json').read_text(encoding='utf-8'))
        for kind,dataset in [('cached',cached),('synthetic',synthetic(model))]:
            rows=[]
            for tile in (4,8,240):
                for temporal in (1,2,4):
                    try:
                        manifest,objects=pack(dataset,tile,temporal)
                    except ValueError as error:
                        if str(error)!='Too many offline chunks': raise
                        rows.append(dict(tile_cells=tile,frames_per_chunk=temporal,rejected=str(error),
                                         actual_frames=len(dataset['frames'])))
                        continue
                    raw_bytes=sum(c['count']*4+(c['count']+7)//8 for c in manifest['chunks'])
                    # Compare real cached/synthetic values after the explicit
                    # float32 cast, including orientation, field order and nulls.
                    for c in manifest['chunks']:
                        restored=decode(objects[c['key']],c['count'])
                        original=[dataset['frames'][t][field][y*dataset['grid']['nx']+x]
                                  for t in range(c['first'],c['first']+c['frames']) for field in ('rain_mm','u','v')
                                  for y in range(c['y'],c['y']+c['height']) for x in range(c['x'],c['x']+c['width'])]
                        expected=[None if v is None else struct.unpack('<f',struct.pack('<f',v))[0] for v in original]
                        if expected!=restored:raise ValueError('Chunk round-trip mismatch')
                    g=manifest['grid'];keys=select_chunks(manifest,[g['west'],g['north'],g['west'],g['north']],0)
                    rows.append(dict(tile_cells=tile,frames_per_chunk=temporal,
                                     actual_frames=len(manifest['intervals']),
                                     actual_first_interval_hours=(manifest['intervals'][0]['time']-manifest['intervals'][0]['start'])/3600,
                                     objects=len(objects),raw_bytes=raw_bytes,gzip_bytes=sum(map(len,objects.values())),
                                     roundtrip_verified=True,
                                     first_point_lazy_objects=len(keys),first_point_lazy_bytes=sum(len(objects[k]) for k in keys)))
            report[kind][model]=rows
    return report


if __name__=='__main__':
    report=experiment()
    output=ROOT/'lab_v2/offline-experiment-results.json'
    output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print('Offline experiment complete: 36 cached/synthetic layouts; no network or cloud writes')
