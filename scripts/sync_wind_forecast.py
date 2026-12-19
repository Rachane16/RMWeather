"""Native GFS 10 m U/V, adapted from Kuan Kreng's smoke_meteorology/thailand_wind.

Only wind is acquired: one verified run, 73 hourly frames, original RMWeather AOI.
No smoke/HPBL/model credentials or other datasets are used by this adapter.
"""
from __future__ import annotations
import argparse
import datetime as dt
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import time
import urllib.parse
import urllib.request
try:
    from scripts.sync_data import open_url
except ModuleNotFoundError:
    from sync_data import open_url

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'_wind-cache'
OUT = ROOT/'data/live'
BOUNDS = (97., 5., 106., 21.)
FILTER = 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl'
HOURLY = 3600


def iso(stamp):
    return dt.datetime.fromtimestamp(stamp, dt.timezone.utc).isoformat().replace('+00:00', 'Z')


def epoch(value):
    parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        raise ValueError('Wind timestamps must include timezone')
    return int(parsed.timestamp())


def read_url(url, limit=2*1024*1024):
    request = urllib.request.Request(url, headers={'User-Agent': 'RMWeather NOAA GFS 10m forecast', 'Accept': '*/*'})
    with open_url(request, timeout=40) as response:
        raw = response.read(limit+1)
    if len(raw) > limit:
        raise ValueError('Wind download exceeds regional byte budget')
    return raw


def plan(reference=None):
    reference = (reference if reference is not None else int(time.time()))//HOURLY*HOURLY
    cycle = reference//21600*21600
    if reference-cycle < 4*HOURLY:
        cycle -= 21600
    for run in (cycle, cycle-21600, cycle-43200):
        first = (reference-run)//HOURLY
        if not 0 <= first <= 24:
            continue
        date = dt.datetime.fromtimestamp(run, dt.timezone.utc)
        url = f'https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod/gfs.{date:%Y%m%d}/{date:%H}/atmos/gfs.t{date:%H}z.pgrb2.0p25.f{first+72:03d}.idx'
        try:
            inventory = read_url(url, 200000).decode()
            for name in ('UGRD', 'VGRD'):
                if not re.search(rf':{name}:10 m above ground:{first+72} hour fcst:', inventory):
                    raise ValueError('Missing instantaneous 10m wind forecast')
            return dict(run=run, reference=reference, first=first, last=first+72,
                        cache_key=f'gfs10m-v1-{date:%Y%m%d%H}-{first+72:03d}')
        except (OSError, ValueError):
            continue
    raise ValueError('No recent GFS run with a complete 72h horizon')


def field_url(run, lead):
    date = dt.datetime.fromtimestamp(run, dt.timezone.utc)
    params = dict(file=f'gfs.t{date:%H}z.pgrb2.0p25.f{lead:03d}',
                  dir=f'/gfs.{date:%Y%m%d}/{date:%H}/atmos',
                  var_UGRD='on', var_VGRD='on', lev_10_m_above_ground='on',
                  subregion='', leftlon=BOUNDS[0], rightlon=BOUNDS[2],
                  bottomlat=BOUNDS[1], toplat=BOUNDS[3])
    return FILTER+'?'+urllib.parse.urlencode(params)


def decode(raw, run, lead):
    import numpy as np
    from eccodes import codes_new_from_message, codes_get, codes_get_array, codes_release
    result = {}
    axes = None
    offset = 0
    while offset < len(raw):
        if raw[offset:offset+4] != b'GRIB' or len(raw)-offset < 16 or raw[offset+7] != 2:
            raise ValueError('Not GRIB2')
        length = int.from_bytes(raw[offset+8:offset+16], 'big')
        if length < 20 or offset+length > len(raw) or raw[offset+length-4:offset+length] != b'7777':
            raise ValueError('Truncated wind GRIB2')
        message = codes_new_from_message(raw[offset:offset+length])
        offset += length
        try:
            get = lambda key: codes_get(message, key)
            parameter = get('parameterNumber')
            if (get('discipline'), get('parameterCategory')) != (0, 2) or parameter not in (2, 3) or parameter in result:
                raise ValueError('Unexpected/duplicate U/V field')
            if get('typeOfLevel') != 'heightAboveGround' or get('level') != 10 or get('units') not in ('m s**-1', 'm/s'):
                raise ValueError('Wrong wind level or units')
            model = dt.datetime.strptime(str(get('dataDate'))+f"{get('dataTime'):04d}", '%Y%m%d%H%M').replace(tzinfo=dt.timezone.utc)
            valid = dt.datetime.strptime(str(get('validityDate'))+f"{get('validityTime'):04d}", '%Y%m%d%H%M').replace(tzinfo=dt.timezone.utc)
            if int(model.timestamp()) != run or int(valid.timestamp()) != run+lead*HOURLY:
                raise ValueError('Wrong wind model run or valid time')
            if get('stepType') != 'instant' or get('startStep') != lead or get('endStep') != lead:
                raise ValueError('Wind is not an instantaneous forecast')
            if get('gridType') != 'regular_ll' or any(get(key) for key in ('iScansNegatively', 'jPointsAreConsecutive', 'alternativeRowScanning', 'uvRelativeToGrid')):
                raise ValueError('Unsupported wind grid/vector orientation')
            if any(abs(float(get(key))-.25) > 1e-8 for key in ('iDirectionIncrementInDegrees', 'jDirectionIncrementInDegrees')):
                raise ValueError('Wind must be native 0.25 degree')
            nx, ny = int(get('Ni')), int(get('Nj'))
            if not 4 <= nx*ny <= 20000:
                raise ValueError('Wind grid budget')
            lon = float(get('longitudeOfFirstGridPointInDegrees'))+np.arange(nx)*.25
            lat = float(get('latitudeOfFirstGridPointInDegrees'))+np.arange(ny)*(.25 if get('jScansPositively') else -.25)
            if abs(lat[-1]-float(get('latitudeOfLastGridPointInDegrees'))) > 1e-6 or abs(lon[-1]-float(get('longitudeOfLastGridPointInDegrees'))) > 1e-6:
                raise ValueError('Wind grid endpoints are inconsistent')
            current = [sorted(lat.tolist()), lon.tolist()]
            if [lon[0], min(lat), lon[-1], max(lat)] != list(BOUNDS) or nx != 37 or ny != 65:
                raise ValueError('Wind regional footprint changed')
            if axes is not None and axes != current:
                raise ValueError('Mismatched U/V axes')
            axes = current
            values = np.asarray(codes_get_array(message, 'values')).reshape(ny, nx)
            if not np.isfinite(values).all() or (abs(values) >= 150).any():
                raise ValueError('Missing/invalid wind vectors')
            result[parameter] = values[np.argsort(lat), :].ravel().round(8).tolist()
        finally:
            codes_release(message)
    if set(result) != {2, 3}:
        raise ValueError('Incomplete U/V wind field')
    return dict(run=iso(run), lead=lead, axes=axes, u=result[2], v=result[3],
                source_url=field_url(run, lead), source_sha256=hashlib.sha256(raw).hexdigest(),
                retrieved_at_utc=iso(int(time.time())))


def validate(data):
    if data.get('schema_version') != 2 or data.get('dataset_id') != 'noaa_gfs_10m_wind' or data.get('height_m') != 10 or data.get('unit') != 'm/s' or data.get('native_resolution_degrees') != .25:
        raise ValueError('Invalid wind contract')
    if (data.get('row_order'), data.get('column_order'), data.get('flattening')) != ('south_to_north', 'west_to_east', 'row_major'):
        raise ValueError('Invalid wind row order')
    ys, xs = data['latitudes'], data['longitudes']
    if xs != [97+i*.25 for i in range(37)] or ys != [5+i*.25 for i in range(65)]:
        raise ValueError('Invalid wind coverage')
    run, start = epoch(data['model_run_time']), epoch(data['window_start_utc'])
    if not 0 <= start-run <= 24*HOURLY or epoch(data['window_end_utc']) != start+72*HOURLY or len(data['frames']) != 73:
        raise ValueError('Incomplete 72h wind coverage')
    for i, frame in enumerate(data['frames']):
        if frame['model_run_time'] != data['model_run_time'] or epoch(frame['valid_time']) != start+i*HOURLY or frame['forecast_hour'] != (start-run)//HOURLY+i:
            raise ValueError('Mixed wind runs or missing hourly frames')
        for values in (frame['u'], frame['v']):
            if len(values) != 2405 or any(type(v) not in (int, float) or not math.isfinite(v) or abs(v) >= 150 for v in values):
                raise ValueError('Invalid wind vector array')
    return data


def atomic(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix+'.tmp')
    temp.write_bytes(raw)
    temp.replace(path)


def publish(data, output=OUT):
    validate(data)
    identity = dt.datetime.fromtimestamp(epoch(data['model_run_time']), dt.timezone.utc).strftime('%Y%m%d%H')
    first, last = data['frames'][0]['forecast_hour'], data['frames'][-1]['forecast_hour']
    relative = f'wind-forecast/gfs-{identity}-f{first:03d}-{last:03d}.json.gz'
    raw = gzip.compress(json.dumps(data, separators=(',', ':')).encode(), mtime=0)
    atomic(output/relative, raw)
    index = {key: data[key] for key in ('schema_version', 'dataset_id', 'model_run_time', 'retrieved_at_utc', 'window_start_utc', 'window_end_utc', 'height_m', 'unit', 'native_resolution_degrees')}
    index.update(pack='data/live/'+relative, sha256=hashlib.sha256(raw).hexdigest(), frames=73)
    atomic(output/'wind-forecast.json', json.dumps(index, separators=(',', ':')).encode())
    return index


def sync(selection, cache=CACHE, output=OUT, fetch=read_url, wait=time.sleep):
    run, first, last = selection['run'], selection['first'], selection['last']
    if first != (selection['reference']-run)//HOURLY or last != first+72:
        raise ValueError('Invalid 72h acquisition plan')
    folder = cache/str(run)
    records = []
    for lead in range(first, last+1):
        path = folder/f'f{lead:03d}.json.gz'
        if path.exists():
            value = json.loads(gzip.decompress(path.read_bytes()))
        else:
            for attempt in range(3):
                try:
                    value = decode(fetch(field_url(run, lead)), run, lead)
                    break
                except (OSError, ValueError):
                    if attempt == 2:
                        raise
                    wait(2**attempt)
            atomic(path, gzip.compress(json.dumps(value, separators=(',', ':')).encode(), mtime=0))
            wait(.65)  # NOMADS requests serialized and paced, as in Kuan Kreng.
        if value['run'] != iso(run) or value['lead'] != lead or value['axes'] != [[5+i*.25 for i in range(65)], [97+i*.25 for i in range(37)]]:
            raise ValueError('Immutable wind cache has wrong run/hour/grid')
        records.append(value)
        if len(records) % 24 == 0:
            print(f'NOAA wind: {len(records)}/73 verified hours', flush=True)
    data = dict(schema_version=2, dataset_id='noaa_gfs_10m_wind', provider='NOAA NOMADS GFS',
                model_run_time=iso(run), retrieved_at_utc=max(r['retrieved_at_utc'] for r in records),
                native_resolution_degrees=.25, height_m=10, unit='m/s',
                row_order='south_to_north', column_order='west_to_east', flattening='row_major',
                latitudes=records[0]['axes'][0], longitudes=records[0]['axes'][1], bounds=list(BOUNDS),
                window_start_utc=iso(selection['reference']), window_end_utc=iso(selection['reference']+72*HOURLY),
                frames=[dict(model_run_time=iso(run), forecast_hour=r['lead'], valid_time=iso(run+r['lead']*HOURLY), u=r['u'], v=r['v']) for r in records],
                provenance=[{k: r[k] for k in ('source_url', 'source_sha256', 'retrieved_at_utc')} for r in records])
    index = publish(data, output)
    atomic(cache/'last-good.json.gz', gzip.compress(json.dumps(data, separators=(',', ':')).encode(), mtime=0))
    # Keep only this task's current immutable cycle, plus the last-good pack.
    for old in cache.iterdir():
        if old.is_dir() and not old.is_symlink() and re.fullmatch(r'\d{10}', old.name) and old.name != str(run):
            if old.resolve().parent != cache.resolve():
                raise ValueError('Unsafe wind cache retention path')
            shutil.rmtree(old)
    print(f'NOAA wind published: {index["window_start_utc"]} to {index["window_end_utc"]}', flush=True)
    return data


def restore(cache=CACHE, output=OUT):
    path = cache/'last-good.json.gz'
    if path.exists():
        data = validate(json.loads(gzip.decompress(path.read_bytes())))
    else:
        # Independent Pages deployments retain the actual prior wind publication.
        index = json.loads(read_url('https://rachane16.github.io/RMWeather/data/live/wind-forecast.json'))
        if not re.fullmatch(r'data/live/wind-forecast/gfs-\d{10}-f\d{3}-\d{3}\.json\.gz', index['pack']):
            raise ValueError('Invalid previous wind snapshot path')
        data = validate(json.loads(gzip.decompress(read_url('https://rachane16.github.io/RMWeather/'+index['pack']))))
    publish(data, output)  # Keep original run/valid/retrieval times, never relabel.
    print('NOAA wind: retained dated last-good forecast', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--prepare', action='store_true')
    args = parser.parse_args()
    if args.prepare:
        try:
            selection = plan()
            atomic(ROOT/'_wind-plan.json', json.dumps(selection).encode())
            outputs = f'cache_key={selection["cache_key"]}\n'
        except (OSError, ValueError):
            atomic(ROOT/'_wind-plan.json', b'null')
            outputs = 'cache_key=gfs10m-v1-unavailable\n'
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a') as handle:
                handle.write(outputs)
        print(outputs.strip())
        return
    try:
        path = ROOT/'_wind-plan.json'
        selection = (json.loads(path.read_text()) if path.exists() else None) or plan()
        sync(selection)
    except (OSError, ValueError, KeyError) as error:
        print('NOAA wind refresh unavailable: '+type(error).__name__, flush=True)
        restore()


if __name__ == '__main__':
    main()
