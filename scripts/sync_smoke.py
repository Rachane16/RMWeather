"""Mirror complete public Kuan Kreng 2m smoke contours and massless tracks.

No model runs, invented emissions, ambient-PM sums, or scientific resampling.
An immutable run is published only after all 73 frame pairs validate.
"""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime
import argparse
import gzip
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import urllib.request
try:
    from scripts.sync_data import open_url
    from scripts.sync_air_quality import atomic
except ModuleNotFoundError:
    from sync_data import open_url
    from sync_air_quality import atomic

ROOT=Path(__file__).resolve().parents[1]
BASE='https://rachane16.github.io/kuan-kreng-monitoring-platform/data/thailand/smoke/'
PUBLIC='https://rachane16.github.io/RMWeather/'
CACHE=ROOT/'_smoke-cache'
OUT=ROOT/'data/live'
PATH=re.compile(r'runs/\d{10}-[a-f0-9]{16}/(?:surface|trajectories)/f\d{3}\.geojson\.gz')
BANDS=[(1,5),(5,15),(15,25),(25,37.5),(37.5,75),(75,None)]


def instant(value):
    result=datetime.fromisoformat(value.replace('Z','+00:00'))
    if result.utcoffset() is None:raise ValueError('Smoke timestamp needs timezone')
    return result


def read(url):
    if not (url==BASE+'manifest.json' or url.startswith(BASE) and PATH.fullmatch(url[len(BASE):]) or url.startswith(PUBLIC+'data/live/smoke')):
        raise ValueError('Unapproved public smoke path')
    with open_url(urllib.request.Request(url,headers={'User-Agent':'RMWeather public 2m smoke mirror'}),timeout=30) as response:
        raw=response.read(2*1024*1024+1)
    if len(raw)>2*1024*1024:raise ValueError('Smoke compressed byte budget')
    return raw


def decode(raw):
    if raw.startswith(b'\x1f\x8b'):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:raw=stream.read(10*1024*1024+1)
    if len(raw)>10*1024*1024:raise ValueError('Smoke decoded byte budget')
    return json.loads(raw)


def validate_manifest(m):
    if m.get('schema_version')!=1 or m.get('mock') is not False or m.get('scientific_mode')!='quasi_3d_gaussian_puff' or m.get('concentration_available') is not True:
        raise ValueError('A real quantitative surface run is required')
    if m.get('physics',{}).get('vertical',{}).get('receptor_height_agl_m')!=2 or m.get('output_grid_m')!=5000 or m.get('trajectory_mode')!='massless_firms_trajectories':
        raise ValueError('Smoke height, resolution or track contract changed')
    reference=instant(m['reference_time_utc']);instant(m['generated_at_utc'])
    if len(m.get('frames',[]))!=73 or not 0<m.get('display_source_count',0)<=128:raise ValueError('Incomplete smoke run')
    for i,f in enumerate(m['frames']):
        if f.get('forecast_hour')!=i or (instant(f['valid_time_utc'])-reference).total_seconds()!=i*3600:raise ValueError('Smoke chronology mismatch')
        for key,kind in [('concentration_path','surface'),('trajectory_path','trajectories')]:
            if not PATH.fullmatch(f.get(key,'')) or not f[key].endswith('/'+kind+f'/f{i:03}.geojson.gz'):raise ValueError('Unsafe or mismatched smoke frame path')
        b=f['mass_balance']
        if not all(type(v) in (int,float) and math.isfinite(v) for v in b.values()) or abs(b['residual_kg'])>max(1,b['released_kg'])*1e-7 or b.get('unresolved_kg')!=0:
            raise ValueError('Upstream mass-accounting gate failed')
        if f.get('surface_display_state') not in ('available','below_display_threshold','no_active_smoke'):raise ValueError('Unknown smoke availability')
    return m


def coordinates(value):
    if isinstance(value,list) and value and isinstance(value[0],(int,float)):
        if len(value)!=2 or not all(type(x) in (int,float) and math.isfinite(x) for x in value) or not -180<=value[0]<=180 or not -90<=value[1]<=90:raise ValueError('Invalid smoke coordinate')
        return 1
    if not isinstance(value,list) or not value:raise ValueError('Invalid smoke geometry')
    return sum(coordinates(child) for child in value)


def validate_surface(data,frame):
    if data.get('type')!='FeatureCollection' or data.get('bands_exclusive') is not True or data.get('concentration_available') is not True or data.get('geometry_representation')!='exclusive_isobands':raise ValueError('Wrong smoke quantity/geometry')
    if data.get('diagnostics',{}).get('receptor_height_agl_m')!=2 or data['diagnostics'].get('grid_resolution_m')!=5000 or data.get('display_state')!=frame['surface_display_state']:raise ValueError('Wrong surface receptor or availability')
    features=data.get('features',[])
    if len(features)>6 or not features and data['display_state']=='available':raise ValueError('Missing surface polygons')
    used=set();vertices=0
    for f in features:
        p=f['properties'];band=p.get('concentration_band')
        if type(band)!=int or band not in range(1,7) or band in used:raise ValueError('Invalid smoke band')
        used.add(band)
        if (p.get('concentration_lower_ugm3'),p.get('concentration_upper_ugm3'))!=BANDS[band-1] or p.get('unit')!='ug/m3' or p.get('quantity')!='source_specific_surface_smoke_pm25' or p.get('receptor_height_agl_m')!=2:raise ValueError('Smoke concentration unit/height mismatch')
        if instant(p['valid_time_utc'])!=instant(frame['valid_time_utc']) or p.get('forecast_hour')!=frame['forecast_hour']:raise ValueError('Wrong surface valid time')
        if f['geometry']['type'] not in ('Polygon','MultiPolygon'):raise ValueError('Invalid surface polygon')
        vertices+=coordinates(f['geometry']['coordinates'])
        if vertices>150000:raise ValueError('Surface geometry budget')
    return data


def validate_tracks(data,frame):
    if data.get('type')!='FeatureCollection' or not isinstance(data.get('features'),list) or len(data['features'])>128:raise ValueError('Invalid representative tracks')
    seen=set();valid=instant(frame['valid_time_utc'])
    for f in data['features']:
        p=f['properties'];g=f['geometry'];times=p['point_times_utc']
        if p.get('quantity')!='massless_trajectory' or p['source_id'] in seen or not re.fullmatch(r'[a-f0-9]{24}',p['source_id']):raise ValueError('Invalid track identity/quantity')
        seen.add(p['source_id'])
        if g.get('type')!='LineString' or not 1<=len(g['coordinates'])<=250 or len(times)!=len(g['coordinates']):raise ValueError('Invalid track coordinates/times')
        coordinates(g['coordinates']);stamps=[instant(t) for t in times]
        if instant(p['valid_time_utc'])!=valid or stamps!=sorted(stamps) or stamps[0]!=instant(p['acquired_utc']) or stamps[-1]!=instant(p['terminal_time_utc']) or stamps[-1]>valid:raise ValueError('Track time mismatch or future point')
    return data


def plan(fetch=read):
    raw=fetch(BASE+'manifest.json');m=validate_manifest(decode(raw));identity=hashlib.sha256(raw).hexdigest()[:20]
    return dict(fingerprint=identity,manifest=m,source_sha256=hashlib.sha256(raw).hexdigest(),cache_key='smoke-2m-v1-'+identity)


def receipt_valid(record,cache):
    if not record:return False
    for path,digest in record['files'].items():
        file=cache/path
        if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=digest:return False
    return True


def publish(record,cache,output,warning=None):
    for path in record['files']:atomic(output/'smoke'/path,(cache/path).read_bytes())
    path='data/live/smoke/'+record['manifest_path']
    pointer=dict(schema_version=1,manifest=path,sha256=record['files'][record['manifest_path']],source=BASE+'manifest.json',warning=warning)
    atomic(output/'smoke.json',json.dumps(pointer,separators=(',',':')).encode())
    return pointer


def restore_public(cache,fetch):
    try:
        index=decode(fetch(PUBLIC+'data/live/smoke.json'))
        if not re.fullmatch(r'data/live/smoke/runs/[a-f0-9]{20}/manifest.json',index['manifest']):return None
        raw=fetch(PUBLIC+index['manifest'])
        if hashlib.sha256(raw).hexdigest()!=index['sha256']:return None
        m=decode(raw);files={index['manifest'].removeprefix('data/live/smoke/'):index['sha256']}
        jobs=[(kind,f) for f in m['frames'] for kind in ('concentration_path','trajectory_path')]
        def one(job):
            kind,f=job;path=f[kind]
            if not re.fullmatch(r'data/live/smoke/runs/[a-f0-9]{20}/(?:surface|trajectories)/f\d{3}.geojson.gz',path):raise ValueError('Unsafe prior smoke path')
            b=fetch(PUBLIC+path);d=decode(b)
            (validate_surface if kind=='concentration_path' else validate_tracks)(d,f)
            relative=path.removeprefix('data/live/smoke/');atomic(cache/relative,b);return relative,hashlib.sha256(b).hexdigest()
        with ThreadPoolExecutor(max_workers=8) as pool:files.update(pool.map(one,jobs))
        path=index['manifest'].removeprefix('data/live/smoke/');atomic(cache/path,raw)
        return dict(fingerprint=m['source_manifest_sha256'][:20],manifest_path=path,files=files)
    except (OSError,ValueError,KeyError,TypeError):return None


def sync(selection=None,cache=CACHE,output=OUT,fetch=read):
    previous=cache/'last-good.json';old=json.loads(previous.read_text()) if previous.exists() else None
    if old and not receipt_valid(old,cache):old=None
    if not old:old=restore_public(cache,fetch)
    try:
        selection=selection or plan(fetch)
        if old and old['fingerprint']==selection['fingerprint']:
            publish(old,cache,output);atomic(previous,json.dumps(old,separators=(',',':')).encode())
            if os.environ.get('GITHUB_OUTPUT'):
                with open(os.environ['GITHUB_OUTPUT'],'a') as handle:handle.write('cacheable=true\n')
            print('Smoke 2m: reused 73 complete verified frame pairs',flush=True)
            return old
        manifest=validate_manifest(deepcopy(selection['manifest']));identity=selection['fingerprint'];files={}
        jobs=[(kind,f) for f in manifest['frames'] for kind in ('concentration_path','trajectory_path')]
        def one(job):
            kind,frame=job;source=frame[kind];raw=fetch(BASE+source);data=decode(raw)
            (validate_surface if kind=='concentration_path' else validate_tracks)(data,frame)
            folder='surface' if kind=='concentration_path' else 'trajectories';path=f'runs/{identity}/{folder}/f{frame["forecast_hour"]:03}.geojson.gz'
            atomic(cache/path,raw)
            return kind,frame['forecast_hour'],source,path,hashlib.sha256(raw).hexdigest(),len(raw)
        with ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(one,jobs))
        if sum(r[5] for r in results)>45*1024*1024:raise ValueError('Public smoke run byte budget')
        for kind,i,source,path,digest,size in results:
            manifest['frames'][i]['source_'+kind]=source;manifest['frames'][i][kind]='data/live/smoke/'+path;files[path]=digest
        manifest.update(source_manifest_url=BASE+'manifest.json',source_manifest_sha256=selection['source_sha256'])
        manifest['source_wind_paths']=manifest.pop('wind_paths',[])
        path=f'runs/{identity}/manifest.json';raw=json.dumps(manifest,separators=(',',':'),allow_nan=False).encode();atomic(cache/path,raw);files[path]=hashlib.sha256(raw).hexdigest()
        record=dict(fingerprint=identity,manifest_path=path,files=files)
        publish(record,cache,output);atomic(previous,json.dumps(record,separators=(',',':')).encode());cacheable=True
        print('Smoke 2m: 73 validated surface/trajectory frame pairs',flush=True)
    except (OSError,ValueError,KeyError,TypeError) as error:
        if not old:raise
        publish(old,cache,output,'retained_complete_previous_run');record=old;cacheable=False
        print('Smoke 2m: retained complete dated run ('+type(error).__name__+')',flush=True)
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'],'a') as handle:handle.write('cacheable='+str(cacheable).lower()+'\n')
    return record


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--prepare',action='store_true');args=parser.parse_args();path=ROOT/'_smoke-plan.json'
    if args.prepare:
        try:selection=plan()
        except (OSError,ValueError,KeyError,TypeError):selection=None
        atomic(path,json.dumps(selection).encode());key=selection['cache_key'] if selection else 'smoke-2m-v1-unavailable'
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'],'a') as handle:handle.write('cache_key='+key+'\n')
        print(key)
    else:sync(json.loads(path.read_text()) if path.exists() else None)


if __name__=='__main__':main()
