"""Private 143-point LAB intake: one model generation, UTC hourly amounts.

No synthetic probability, no silent run merging, no null-to-zero replacement.
"""
import argparse
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse

try:
    from .api_budget import reserve, usage, BudgetDeferred
    from .sync_development import read_url, save, finite
except ImportError:
    from api_budget import reserve, usage, BudgetDeferred
    from sync_development import read_url, save, finite

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT/'scripts/lab_config.json').read_text(encoding='utf-8'))
OUT = ROOT/'data/lab-cache'


def grid(config=CONFIG):
    b, step = config['bounds'], config['grid_spacing']
    g = dict(west=b['west'], north=b['north'], step=step,
             nx=round((b['east']-b['west'])/step)+1, ny=round((b['north']-b['south'])/step)+1)
    if g['nx']*g['ny'] != 143 or step != .75:
        raise ValueError('Only initial 143-point grid approved for intake')
    return g


def hourly_dataset(rows, model, collected_at, config=CONFIG):
    g = grid(config)
    if len(rows) != g['nx']*g['ny']:
        raise ValueError('Incomplete LAB grid')
    times = rows[0]['hourly']['time']
    if not times or len(times) > 168 or any(not isinstance(t, int) for t in times) or any(b-a != 3600 for a, b in zip(times, times[1:])):
        raise ValueError('Invalid hourly timeline')
    requested = ['precipitation', 'wind_speed_10m', 'wind_direction_10m']
    if config['models'][model].get('probability'):
        requested.append('precipitation_probability')
    cells = []
    for k, row in enumerate(rows):
        h = row['hourly']
        if h['time'] != times or any(len(h.get(v, [])) != len(times) for v in requested):
            raise ValueError('Mismatched batches or missing variable')
        units = row.get('hourly_units', {})
        if units.get('precipitation') != 'mm' or units.get('wind_speed_10m') != 'm/s' or units.get('wind_direction_10m') not in ('°', 'degree'):
            raise ValueError('Unexpected API units')
        if 'precipitation_probability' in requested and units.get('precipitation_probability') != '%':
            raise ValueError('Unexpected probability units')
        lat, lon = row.get('latitude'), row.get('longitude')
        expected_lat, expected_lon = g['north']-(k//g['nx'])*g['step'], g['west']+(k%g['nx'])*g['step']
        if not finite(lat) or not finite(lon) or abs(lat-expected_lat) > .5 or abs(lon-expected_lon) > .5:
            raise ValueError('Unexpected source cell ordering/location')
        cells.append([lat, lon])
    frames = []
    for i, valid in enumerate(times):
        rain, u, v, probability = [], [], [], []
        for row in rows:
            h = row['hourly']; amount, speed, direction = [h[key][i] for key in requested[:3]]
            rain.append(round(amount, 3) if finite(amount) and amount >= 0 else None)
            good = finite(speed) and speed >= 0 and finite(direction) and 0 <= direction <= 360
            u.append(round(-speed*math.sin(math.radians(direction)), 3) if good else None)
            v.append(round(-speed*math.cos(math.radians(direction)), 3) if good else None)
            if 'precipitation_probability' in requested:
                p = h['precipitation_probability'][i]
                probability.append(p if finite(p) and 0 <= p <= 100 else None)
        if any(x is not None for x in rain+u+v):
            frames.append(dict(start=valid-3600, time=valid, rain=rain, u=u, v=v,
                               **({'probability': probability} if probability else {})))
    info = config['models'][model]
    value = dict(scope='lab', schema_version=2, model_id=model, name=info['name'], model_run_at=None,
                 collected_at=collected_at, grid=g, source_cells=cells, native_resolution_km=info['native_resolution_km'],
                 temporal_resolution=info['native_timestep'], api_interval_hours=1, native_hourly=False,
                 interval_hours=1, rain_unit='mm', rain_statistic='preceding_hour_sum',
                 source='https://open-meteo.com/', license='CC BY 4.0', status='ready', frames=frames,
                 probability_definition=({'source_model': 'ECMWF IFS ENS 0.25°', 'threshold_mm': .1,
                    'comparison': 'greater_than', 'interval_hours': 1, 'unit': '%',
                    'description': 'Probability >0.1 mm in the preceding hour; official Open-Meteo ECMWF ensemble product'} if info.get('probability') else None))
    validate(value)
    return value


def validate(value):
    g = grid()
    if value.get('scope') != 'lab' or value.get('schema_version') != 2 or value.get('grid') != g or value.get('model_id') not in CONFIG['models'] or value.get('rain_unit') != 'mm' or value.get('rain_statistic') != 'preceding_hour_sum':
        raise ValueError('Invalid LAB schema')
    frames = value.get('frames', [])
    if not frames or len(frames) > 168:
        raise ValueError('Invalid LAB horizon')
    for i, f in enumerate(frames):
        if f['time']-f['start'] != 3600 or i and f['start'] != frames[i-1]['time']:
            raise ValueError('Discontinuous forecast; not mixing generations')
        for key in ('rain', 'u', 'v'):
            if len(f[key]) != 143 or any(x is not None and (not finite(x) or key == 'rain' and x < 0) for x in f[key]):
                raise ValueError('Invalid grid values')
        if 'probability' in f and (not value.get('probability_definition') or len(f['probability']) != 143 or any(x is not None and (not finite(x) or not 0 <= x <= 100) for x in f['probability'])):
            raise ValueError('Invalid probability product')
    if not any(x is not None for f in frames for x in f['rain']):
        raise ValueError('Empty precipitation dataset')
    return value


def fetch_model(model, config=CONFIG, credentials=None, fetch=read_url, sleeper=time.sleep):
    g = grid(config); bsize = config['batch_size']
    positions = [(g['north']-j*g['step'], g['west']+i*g['step']) for j in range(g['ny']) for i in range(g['nx'])]
    now = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0)
    start = now+dt.timedelta(hours=1); end = start+dt.timedelta(hours=167)
    variables = 'precipitation,wind_speed_10m,wind_direction_10m'
    if config['models'][model].get('probability'):
        variables += ',precipitation_probability'
    rows = []
    for offset in range(0, len(positions), bsize):
        batch = positions[offset:offset+bsize]
        query = urllib.parse.urlencode(dict(latitude=','.join(str(p[0]) for p in batch), longitude=','.join(str(p[1]) for p in batch),
            models=model, hourly=variables, start_hour=start.strftime('%Y-%m-%dT%H:%M'), end_hour=end.strftime('%Y-%m-%dT%H:%M'),
            timezone='UTC', timeformat='unixtime', wind_speed_unit='ms', cell_selection='nearest', elevation=','.join(['nan']*len(batch))))
        endpoint = 'https://ensemble-api.open-meteo.com/v1/ensemble' if config['models'][model].get('ensemble_mean') else 'https://api.open-meteo.com/v1/forecast'
        url = endpoint+'?'+query
        for attempt in range(3):
            reserve(url, credentials)  # Reserve every attempt, including failures.
            try:
                result = fetch(url)
                if not isinstance(result, list) or len(result) != len(batch):
                    raise ValueError('Incomplete API batch')
                rows.extend(result); print('LAB batch received:', model, len(rows), '/', len(positions), flush=True); break
            except urllib.error.HTTPError as error:
                if error.code == 429:
                    raise BudgetDeferred('Upstream 429; retain complete previous model') from None
                if error.code < 500 or attempt == 2:
                    raise
                sleeper(2**(attempt+1))
            except (OSError, TimeoutError):
                if attempt == 2:
                    raise
                sleeper(2**(attempt+1))
        sleeper(3)
    return hourly_dataset(rows, model, int(time.time()), config)


def sync(folder=OUT, force=False, credentials=None):
    folder.mkdir(parents=True, exist_ok=True); statuses = []
    for model in CONFIG['models']:
        path = folder/'forecast'/f'{model}.json'
        try:
            old = validate(json.loads(path.read_text(encoding='utf-8'))) if path.exists() else None
        except (ValueError, KeyError):
            old = None
        if old and not force and time.time()-old['collected_at'] < CONFIG['cache_hours']*3600:
            statuses.append(dict(id=model, status='cached')); continue
        try:
            value = fetch_model(model, credentials=credentials); save(path, value)
            statuses.append(dict(id=model, status='updated'))
        except Exception as error:
            reason = 'HTTP '+str(error.code) if isinstance(error, urllib.error.HTTPError) else type(error).__name__
            statuses.append(dict(id=model, status='stale' if old else 'unavailable', error=reason))
            print('LAB intake retained previous complete dataset:', model, reason, flush=True)
    datasets = []
    for model in CONFIG['models']:
        path = folder/'forecast'/f'{model}.json'
        if not path.exists():
            continue
        try:
            raw = path.read_bytes(); value = validate(json.loads(raw))
        except (ValueError, KeyError):
            continue
        datasets.append(dict(id=model, name=value['name'], file='forecast/'+model+'.json', sha256=hashlib.sha256(raw).hexdigest(),
            collected_at=value['collected_at'], first_time=value['frames'][0]['time'], last_time=value['frames'][-1]['time'],
            hours=len(value['frames']), status='stale' if time.time()-value['collected_at'] > 86400 or next((s['status'] for s in statuses if s['id']==model),None)=='stale' else 'ready'))
    save(folder/'settings.json', CONFIG)
    try:
        budget = usage(credentials)
    except Exception:
        budget = None
    save(folder/'health.json', dict(scope='lab', attempted_at=int(time.time()), models=statuses, budget=budget))
    save(folder/'manifest.json', dict(scope='lab', schema_version=1, phase=7, status='ready' if datasets else 'unavailable',
        collected_at=int(time.time()), datasets=datasets, features=dict(authentication=True, private_storage=True,
        forecast=True, accumulation=True, probability=True, animated_wind=True, comparison=True),
        bounds=CONFIG['bounds'], grid=grid(), cache_hours=24))
    print('LAB snapshot prepared:', len(datasets), 'models; hourly intervals only where available', flush=True)
    return datasets


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--output', type=Path, default=OUT)
    parser.add_argument('--force', action='store_true'); parser.add_argument('--stdin-config', action='store_true')
    args = parser.parse_args(); credentials = json.loads(sys.stdin.readline()) if args.stdin_config else None
    sync(args.output, args.force, credentials)
