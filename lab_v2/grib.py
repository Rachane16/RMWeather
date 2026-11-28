"""Decode metadata first. Never relabel a coarser grid as 0.1 degrees."""
import datetime as dt
import math
from pathlib import Path

from .sources import run_time


def utc_epoch(date, time):
    return int(dt.datetime.strptime(f'{int(date):08d}{int(time):04d}', '%Y%m%d%H%M').replace(tzinfo=dt.timezone.utc).timestamp())


def field_kind(meta):
    name = meta['shortName']
    if name == 'tp' and meta['typeOfLevel'] == 'surface':
        return 'rain_mm'
    if name in ('10u', '10v') and meta['typeOfLevel'] == 'heightAboveGround' and meta['level'] == 10:
        return 'u' if name == '10u' else 'v'
    raise ValueError('Unexpected variable or vertical level')


def normalise_field(meta, latitudes, longitudes, values, config, model, run):
    kind = field_kind(meta)
    expected_run = int(run_time(run).timestamp())
    step = config['models'][model]['requested_grid_degrees']
    if (meta['edition'] != 2 or meta['gridType'] != 'regular_ll' or meta['stepUnits'] != 1
            or utc_epoch(meta['dataDate'], meta['dataTime']) != expected_run
            or utc_epoch(meta['validityDate'], meta['validityTime']) != expected_run + 10800
            or meta['endStep'] != 3 or meta['uvRelativeToGrid'] != 0
            or any(abs(meta[k] - step) > 1e-6 for k in ('iDirectionIncrementInDegrees', 'jDirectionIncrementInDegrees'))):
        raise ValueError('GRIB run, time, vector orientation or requested grid does not match')
    if kind == 'rain_mm':
        if meta['stepType'] != 'accum' or meta['startStep'] != 0:
            raise ValueError('PoC needs the complete 0–3h precipitation accumulation')
        if meta['units'] not in ('m', 'mm', 'kg m**-2', 'kg m-2'):
            raise ValueError('Unsupported precipitation unit')
        factor = 1000 if meta['units'] == 'm' else 1
    else:
        if meta['stepType'] != 'instant' or meta['units'] not in ('m s**-1', 'm s-1'):
            raise ValueError('Expected instantaneous earth-relative 10m wind in m/s')
        factor = 1
    if len(values) > config['limits']['decoded_grid_points'] or len(latitudes) != len(values) or len(longitudes) != len(values):
        raise ValueError('Invalid or oversized decoded grid')
    b = config['sample_bounds']
    cells = {}
    for lat, lon, raw in zip(latitudes, longitudes, values):
        lon = (float(lon) + 180) % 360 - 180
        lat = float(lat)
        if not all(math.isfinite(v) for v in (lat, lon)):
            raise ValueError('Non-finite GRIB coordinates')
        if not (b['west'] - 1e-7 <= lon <= b['east'] + 1e-7 and b['south'] - 1e-7 <= lat <= b['north'] + 1e-7):
            continue
        key = (round(lat, 7), round(lon, 7))
        if key in cells:
            raise ValueError('Duplicate source cell')
        number = float(raw)
        value = number * factor if math.isfinite(number) and number != meta['missingValue'] else None
        if kind == 'rain_mm' and value is not None and value < 0:
            raise ValueError('Negative accumulated precipitation')
        cells[key] = round(value, 5) if value is not None else None
    if not cells or len(cells) > config['limits']['max_sample_points']:
        raise ValueError('Empty or oversized PoC crop')
    ys = sorted({lat for lat, _ in cells}, reverse=True)
    xs = sorted({lon for _, lon in cells})
    if len(cells) != len(xs) * len(ys) or any(abs((axis[i+1] - axis[i]) - step) > 1e-6 for axis in (xs, list(reversed(ys))) for i in range(len(axis)-1)):
        raise ValueError('Crop is not a complete regular grid')
    grid = dict(west=xs[0], north=ys[0], step=step, nx=len(xs), ny=len(ys))
    return kind, grid, [cells[(lat, lon)] for lat in ys for lon in xs]


def dataset(fields, config, model, run, collected_at):
    grids = [value[1] for value in fields]
    if len(fields) != 3 or len({value[0] for value in fields}) != 3 or any(g != grids[0] for g in grids):
        raise ValueError('Exactly one rain and two matching wind fields required')
    data = {kind: values for kind, _, values in fields}
    if set(data) != {'rain_mm', 'u', 'v'} or any(not any(v is not None for v in values) for values in data.values()):
        raise ValueError('Missing rain or wind values')
    start = int(run_time(run).timestamp())
    return dict(schema_version=1, scope='lab-v2', stage='small-sample-poc', model_id=model,
                model_run_at=start, collected_at=collected_at, native_grid_degrees=config['models'][model]['requested_grid_degrees'],
                public_bounds=config['public_bounds'], grid=grids[0],
                frames=[dict(start=start, time=start+10800, forecast_lead_hours=3, **data)],
                units=dict(rain_mm='mm/3h', u='m/s', v='m/s'),
                wind_temporality='instantaneous at valid time; not a three-hour mean',
                probability=None, probability_unavailable_reason='Deterministic GRIB2; no ensemble probability product ingested',
                licence=dict(reviewed=config['models'][model]['licence_reviewed'], redistribution='private_poc_only',
                             terms_url='https://www.ecmwf.int/en/forecasts/datasets/open-data' if model=='ecmwf_ifs' else 'https://www.weather.gov/disclaimer'))


def messages(raw):
    """GRIB2 framing in memory avoids ecCodes' cached FILE handles on Windows.

    NOMADS may return an identical APCP message twice when several level
    selectors match. Deduplicate only byte-identical messages; conflicting
    metadata/values remain errors, never arbitrarily select the first field.
    """
    position=0;count=0;seen=set()
    while position<len(raw):
        count+=1
        if count>8 or raw[position:position+4]!=b'GRIB' or raw[position+7:position+8]!=b'\x02':
            raise ValueError('Invalid GRIB2 framing')
        size=int.from_bytes(raw[position+8:position+16],'big')
        if size<20 or position+size>len(raw) or raw[position+size-4:position+size]!=b'7777':
            raise ValueError('Truncated GRIB2 message')
        message=raw[position:position+size];position+=size
        if message not in seen:
            seen.add(message);yield message


def decode(path, config, model, run, collected_at):
    import eccodes as ec  # Optional and imported only after master/source gates.
    fields = []
    keys = ('edition', 'shortName', 'typeOfLevel', 'level', 'gridType', 'stepUnits',
            'dataDate', 'dataTime', 'validityDate', 'validityTime', 'startStep', 'endStep',
            'stepType', 'units', 'iDirectionIncrementInDegrees', 'jDirectionIncrementInDegrees', 'missingValue')
    if Path(path).stat().st_size>config['limits']['download_bytes_per_run']:
        raise ValueError('Cached GRIB exceeds transfer cap')
    for message in messages(Path(path).read_bytes()):
        handle=ec.codes_new_from_message(message)
        try:
            if len(fields) >= 3 or ec.codes_get(handle, 'numberOfPoints') > config['limits']['decoded_grid_points']:
                raise ValueError('Unexpected or oversized GRIB message')
            meta = {key: ec.codes_get(handle, key) for key in keys}
            meta['uvRelativeToGrid'] = ec.codes_get(handle, 'uvRelativeToGrid')
            fields.append(normalise_field(meta, ec.codes_get_array(handle, 'latitudes'),
                                          ec.codes_get_array(handle, 'longitudes'), ec.codes_get_values(handle), config, model, run))
        finally:
            ec.codes_release(handle)
    return dataset(fields, config, model, run, collected_at)
