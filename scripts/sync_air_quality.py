"""Mirror the Kuan Kreng public ET-PM2.5 and FIRMS outputs only.

Scientific values, geometries, observation times and ET provenance are preserved.
No model files, model inference, CAMS Direct substitution or smoke data are used.
"""
from __future__ import annotations
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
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
    from scripts.fire_countries import country,COUNTRIES
except ModuleNotFoundError:
    from sync_data import open_url
    from fire_countries import country,COUNTRIES

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://rachane16.github.io/kuan-kreng-monitoring-platform/data/thailand/'
CACHE = ROOT/'_air-cache'
OUT = ROOT/'data/live'
THAI = timezone(timedelta(hours=7))
NEIGHBOUR_FEEDS={
    'neighbours/modis.csv':'modis-c6.1/csv/MODIS_C6_1_SouthEast_Asia_7d.csv',
    'neighbours/noaa20.csv':'noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_7d.csv',
    'neighbours/noaa21.csv':'noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_7d.csv',
}


def stamp():
    return datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')


def instant(value):
    result = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.utcoffset() is None:
        raise ValueError('Air/fire timestamp lacks timezone')
    return result


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def read(path):
    if path in NEIGHBOUR_FEEDS:
        url='https://firms.modaps.eosdis.nasa.gov/data/active_fire/'+NEIGHBOUR_FEEDS[path]
        with open_url(urllib.request.Request(url,headers={'User-Agent':'RMWeather neighbouring FIRMS observations'}),timeout=35) as response:raw=response.read(20*1024*1024+1)
        if len(raw)>20*1024*1024:raise ValueError('Neighbour FIRMS CSV byte budget')
        return raw.decode('utf-8-sig')
    if not re.fullmatch(r'(?:status\.json|cams\.json\.gz|cams-grid\.geojson\.gz|fire/index\.json|fire/\d{4}-\d{2}-\d{2}\.geojson\.gz)', path):
        raise ValueError('Unapproved ET/fire public path')
    request = urllib.request.Request(BASE+path, headers={'User-Agent': 'RMWeather ET-PM2.5 public snapshot', 'Accept': 'application/json,application/gzip'})
    with open_url(request, timeout=25) as response:
        raw = response.read(4*1024*1024+1)
    if len(raw) > 4*1024*1024:
        raise ValueError('Compressed ET/fire byte budget')
    if raw.startswith(b'\x1f\x8b'):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
            raw = stream.read(20*1024*1024+1)
    if len(raw) > 20*1024*1024:
        raise ValueError('Decoded ET/fire byte budget')
    return json.loads(raw)


def plan(fetch=read):
    status = fetch('status.json')
    if status.get('schema_version') != 1 or status.get('mock') is not False:
        raise ValueError('Invalid upstream ET/fire status')
    components = status['components']
    times = [components.get(k, {}).get('completed_at_utc') for k in ('cams', 'firms')]
    if not all(times):
        raise ValueError('Upstream ET/fire refresh time unavailable')
    for value in times:
        instant(value)
    fingerprint = hashlib.sha256(json.dumps(['hourly-et-five-fire-days-v4-direct-neighbours', *times,int(datetime.now(timezone.utc).timestamp())//1800]).encode()).hexdigest()[:20]
    return dict(fingerprint=fingerprint, cache_key='et-fire-v3-'+fingerprint)


def coordinates(value):
    if isinstance(value, list) and value and isinstance(value[0], (int, float)):
        if len(value) != 2 or not all(finite(x) for x in value) or not -180 <= value[0] <= 180 or not -90 <= value[1] <= 90:
            raise ValueError('Invalid ET geometry coordinate')
        return 1
    if not isinstance(value, list) or not value:
        raise ValueError('Invalid ET geometry')
    return sum(coordinates(child) for child in value)


def normalize_air(cams, grid):
    if cams.get('schema_version') != 1 or cams.get('mock') is not False:
        raise ValueError('Invalid upstream ET dataset')
    product = cams.get('products', {}).get('cams_et_pm25')
    if not product or product.get('id') != 'cams_et_pm25' or product.get('status') != 'available':
        raise ValueError('ET-PM2.5 unavailable; another PM2.5 product cannot substitute')
    if product.get('unit') != 'ug/m3' or product.get('native_resolution_degrees') != .4:
        raise ValueError('Unexpected ET units or resolution')
    instant(product['retrieved_at_utc']);instant(cams['generated_at_utc'])
    features = grid.get('features', [])
    if grid.get('type') != 'FeatureCollection' or not 1 <= len(features) <= 700:
        raise ValueError('Invalid native ET grid')
    ids = set();vertices = 0
    for feature in features:
        p, geometry = feature['properties'], feature['geometry']
        identity = p['grid_id']
        if identity in ids or not re.fullmatch(r'CAMS_\d+\.\d+_\d+\.\d+', identity) or p.get('native_resolution_degrees') != .4:
            raise ValueError('Invalid/duplicate native ET cell')
        if geometry['type'] not in ('Polygon', 'MultiPolygon'):
            raise ValueError('ET grid must preserve original polygon geometry')
        ids.add(identity);vertices += coordinates(geometry['coordinates'])
        if vertices > 200000:
            raise ValueError('Native ET geometry budget')
    frames = [];seen = set()
    for frame in product.get('frames', []):
        when = instant(frame['valid_time_utc'])
        if frame['valid_time_utc'] in seen:
            raise ValueError('Duplicate ET valid time')
        seen.add(frame['valid_time_utc'])
        if when.minute or when.second or when.microsecond:
            raise ValueError('ET provider frame is not hourly')
        rows = frame.get('cells', []);used = set()
        for row in rows:
            if len(row) != 2 or row[0] not in ids or row[0] in used or not finite(row[1]) or row[1] < 0:
                raise ValueError('Invalid ET cell value')
            used.add(row[0])
        frames.append(dict(valid_time_utc=frame['valid_time_utc'], cells=rows))
    frames.sort(key=lambda frame: instant(frame['valid_time_utc']))
    if not 1 <= len(frames) <= 200 or not any(f['cells'] for f in frames):
        raise ValueError('No hourly ET frames')
    metadata = {k: product.get(k) for k in ('id', 'title', 'unit', 'native_resolution_degrees', 'native_timestep_hours', 'provider_timestep_hours', 'model_run_time_utc', 'model_run_status', 'retrieved_at_utc', 'experimental_transfer', 'feature', 'input_wavelength_nm')}
    metadata.update(status='available', source_url=BASE+'cams.json.gz', generated_at_utc=cams['generated_at_utc'], scientific_validation=cams.get('scientific_validation'), model_sha256=cams.get('model_sha256'), selection='exact_hourly_provider_values', frames=frames)
    return dict(metadata=metadata, grid=grid)


def normalize_day(payload, day, now=None):
    now = now or datetime.now(timezone.utc)
    if payload.get('mock') is not False or payload.get('type') != 'FeatureCollection' or payload.get('date') != day or payload.get('time_zone') != 'Asia/Bangkok' or payload.get('quantity') != 'active_fire_detections':
        raise ValueError('Invalid daily FIRMS contract')
    instant(payload['generated_at_utc'])
    features = [];neighbours=[];seen = set()
    if len(payload.get('features', [])) > 30000:
        raise ValueError('Daily FIRMS point budget')
    for feature in payload['features']:
        p, g = feature['properties'], feature['geometry']
        if g.get('type') != 'Point' or coordinates(g['coordinates']) != 1:
            raise ValueError('Invalid FIRMS point')
        acquired = instant(p['acquired_utc'])
        if acquired.astimezone(THAI).date().isoformat() != day or p.get('thai_date') != day or acquired > now+timedelta(minutes=5):
            raise ValueError('Wrong Thai day or future FIRMS acquisition')
        if not isinstance(p.get('inside_thailand'), bool) or not re.fullmatch(r'[a-f0-9]{24}', p['id']) or p['id'] in seen:
            raise ValueError('Invalid/duplicate FIRMS identity')
        if p.get('frp_mw') is not None and (not finite(p['frp_mw']) or p['frp_mw'] < 0):
            raise ValueError('Invalid FIRMS FRP')
        seen.add(p['id'])
        if p['inside_thailand']:
            features.append(feature)
        else:
            code=country(*g['coordinates'])
            if code:neighbours.append(dict(feature,properties=dict(p,country_code=code,country_name=COUNTRIES[code])))
    if len(features) != payload.get('national_count'):
        raise ValueError('FIRMS national count mismatch')
    return dict(date=day, generated_at_utc=payload['generated_at_utc'], features=features, national_count=len(features),neighbour_features=neighbours)


def collect_fire(fetch=read):
    index = fetch('fire/index.json')
    if index.get('schema_version') != 1 or index.get('mock') is not False:
        raise ValueError('Invalid FIRMS day index')
    instant(index['generated_at_utc'])
    days = sorted(index['days'], key=lambda day: day['date'])[-5:]
    if not days or len({d['date'] for d in days}) != len(days):
        raise ValueError('Missing/duplicate FIRMS days')
    for day in days:
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day['date']) or day['path'] != 'fire/'+day['date']+'.geojson.gz':
            raise ValueError('Unsafe FIRMS day path')
    with ThreadPoolExecutor(max_workers=4) as pool:
        payloads = list(pool.map(fetch, [d['path'] for d in days]))
    normalized = [normalize_day(payload, d['date']) for payload, d in zip(payloads, days)]
    if any(day['national_count'] != record.get('national_count') for day, record in zip(normalized, days)):
        raise ValueError('FIRMS index/day changed during refresh')
    neighbours=[dict(date=d['date'],generated_at_utc=d['generated_at_utc'],features=d.pop('neighbour_features'),country_codes=list(COUNTRIES)) for d in normalized]
    for d in neighbours:d['neighbour_count']=len(d['features'])
    thai_ids={f['properties']['id'] for d in normalized for f in d['features']}
    sources=[];warning=None
    try:neighbours,sources=collect_neighbours(fetch,thai_ids)
    except (OSError,ValueError,KeyError,TypeError):warning='direct_firms_unavailable_using_retained_regional_coverage'
    return dict(status='available', source_url=BASE+'fire/index.json', generated_at_utc=index['generated_at_utc'], sources=index.get('sources', []), time_zone='Asia/Bangkok', quantity='active_fire_detections', days=normalized,neighbour_days=neighbours,neighbour_countries=COUNTRIES,neighbour_sources=sources,neighbour_warning=warning)


def collect_neighbours(fetch=read,thai_ids=None,now=None):
    """Unclipped regional CSVs include northern Myanmar; do not alter smoke domain."""
    now=now or datetime.now(timezone.utc);today=now.astimezone(THAI).date();first=today-timedelta(days=4)
    days={(first+timedelta(days=i)).isoformat():{} for i in range(5)};sources=[]
    def one(path):
        try:return path,fetch(path),None
        except (OSError,ValueError,KeyError,TypeError) as error:return path,None,type(error).__name__
    with ThreadPoolExecutor(max_workers=3) as pool:results=list(pool.map(one,NEIGHBOUR_FEEDS))
    for path,text,error in results:
        if error:sources.append(dict(path=path,status='unavailable',reason=error));continue
        rows=list(csv.DictReader(io.StringIO(text)))
        if len(rows)>100000:raise ValueError('Neighbour FIRMS source row budget')
        if not rows and not all(k in (text.splitlines()[0] if text else '') for k in ['latitude','longitude','acq_date','acq_time']):raise ValueError('Invalid FIRMS CSV header')
        for row in rows:
            lon,lat=float(row['longitude']),float(row['latitude']);clock=str(row['acq_time']).zfill(4)
            at=instant(row['acq_date']+'T'+clock[:2]+':'+clock[2:]+':00+00:00');day=at.astimezone(THAI).date().isoformat()
            if day not in days or at>now:continue
            if not finite(lon) or not finite(lat) or not -180<=lon<=180 or not -90<=lat<=90:raise ValueError('Invalid FIRMS coordinate')
            code=country(lon,lat)
            if not code:continue
            product={'neighbours/modis.csv':'MODIS','neighbours/noaa20.csv':'NOAA-20','neighbours/noaa21.csv':'NOAA-21'}[path];satellite=row.get('satellite') or product
            identity=hashlib.sha256(f'{satellite}|{at.isoformat()}|{lon}|{lat}|{row.get("instrument","")}'.encode()).hexdigest()[:24]
            if identity in (thai_ids or set()):continue
            frp=float(row['frp']) if row.get('frp') else None
            if frp is not None and (not finite(frp) or frp<0):raise ValueError('Invalid neighbour FRP')
            days[day][identity]=dict(type='Feature',geometry=dict(type='Point',coordinates=[lon,lat]),properties=dict(id=identity,satellite=satellite,product=product,acquired_utc=at.isoformat().replace('+00:00','Z'),thai_date=day,frp_mw=frp,confidence=row.get('confidence'),inside_thailand=False,country_code=code,country_name=COUNTRIES[code]))
        sources.append(dict(path=path,status='available',url='https://firms.modaps.eosdis.nasa.gov/data/active_fire/'+NEIGHBOUR_FEEDS[path],sha256=hashlib.sha256(text.encode()).hexdigest()))
    if not any(s['status']=='available' for s in sources):raise ValueError('No real neighbouring FIRMS feed available')
    generated=stamp()
    return [dict(date=day,features=list(points.values()),neighbour_count=len(points),generated_at_utc=generated,country_codes=list(COUNTRIES)) for day,points in sorted(days.items())],sources


def atomic(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix+'.tmp')
    temporary.write_bytes(raw);temporary.replace(path)


def publish(bundle, output=OUT):
    raw = gzip.compress(json.dumps(bundle, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode(), mtime=0)
    digest = hashlib.sha256(raw).hexdigest()
    path = 'air-quality/snapshot-'+digest[:20]+'.json.gz'
    atomic(output/path, raw)
    index = dict(schema_version=2, pack='data/live/'+path, sha256=digest,
                 air=bundle.get('air', {}).get('metadata', {}).get('status', 'unavailable'),
                 hotspots=bundle.get('fire', {}).get('status', 'unavailable'),
                 source='Kuan Kreng public ET-PM2.5 / FIRMS', warnings=bundle.get('warnings', {}))
    atomic(output/'air-quality.json', json.dumps(index, separators=(',', ':')).encode())
    return index


def sync(selection=None, cache=CACHE, output=OUT, fetch=read):
    previous = cache/'last-good.json.gz'
    old = json.loads(gzip.decompress(previous.read_bytes())) if previous.exists() else {}
    if not old:
        # First cache miss may restore the last public release without changing its source times.
        try:
            with open_url(urllib.request.Request('https://rachane16.github.io/RMWeather/data/live/air-quality.json'), timeout=15) as response:
                index = json.load(response)
            if re.fullmatch(r'data/live/air-quality/snapshot-[a-f0-9]{20}\.json\.gz', index['pack']):
                with open_url(urllib.request.Request('https://rachane16.github.io/RMWeather/'+index['pack']), timeout=15) as response:
                    raw = response.read(4*1024*1024)
                if hashlib.sha256(raw).hexdigest() == index['sha256']:
                    old = json.loads(gzip.decompress(raw))
        except (OSError, ValueError, KeyError):
            pass
    if old.get('schema_version') != 2:
        old = {}
    if selection and old.get('fingerprint') == selection.get('fingerprint'):
        publish(old, output);return old
    bundle = dict(schema_version=2, mock=False, warnings={})
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            cams, grid = list(pool.map(fetch, ['cams.json.gz', 'cams-grid.geojson.gz']))
        bundle['air'] = normalize_air(cams, grid)
    except (OSError, ValueError, KeyError, TypeError) as error:
        if old.get('air'):
            bundle['air'] = old['air']
        bundle['warnings']['air'] = type(error).__name__
    try:
        bundle['fire'] = collect_fire(fetch)
    except (OSError, ValueError, KeyError, TypeError) as error:
        if old.get('fire'):
            bundle['fire'] = old['fire']
        bundle['warnings']['fire'] = type(error).__name__
    if not bundle.get('air') and not bundle.get('fire'):
        raise ValueError('No validated ET-PM2.5 or FIRMS publication')
    bundle['fingerprint'] = selection.get('fingerprint') if selection and not bundle['warnings'] else None
    publish(bundle, output)
    atomic(previous, gzip.compress(json.dumps(bundle, separators=(',', ':'), allow_nan=False).encode(), mtime=0))
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as handle:
            handle.write('cacheable='+str(not bool(bundle['warnings'])).lower()+'\n')
    print('ET-PM2.5: '+str(len(bundle.get('air', {}).get('metadata', {}).get('frames', [])))+' hourly frames; FIRMS: '+str(len(bundle.get('fire', {}).get('days', [])))+' daily snapshots', flush=True)
    return bundle


def main():
    parser = argparse.ArgumentParser();parser.add_argument('--prepare', action='store_true');args = parser.parse_args()
    if args.prepare:
        try:
            selection = plan()
        except (OSError, ValueError, KeyError):
            selection = None
        atomic(ROOT/'_air-plan.json', json.dumps(selection).encode())
        key = selection['cache_key'] if selection else 'et-fire-v3-unavailable'
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a') as handle:
                handle.write('cache_key='+key+'\n')
        print(key);return
    path = ROOT/'_air-plan.json'
    selection = json.loads(path.read_text()) if path.exists() else None
    sync(selection)


if __name__ == '__main__':
    main()
