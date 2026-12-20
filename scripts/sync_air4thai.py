"""Mirror the official public Air4Thai station/AQILast PM2.5 feed.

The endpoint is public and requires no browser credential or API key.
Station measurement times remain separate from retrieval time.
"""
from datetime import datetime, timezone, timedelta
import json
import math
from pathlib import Path
import re
import ssl
import urllib.request
try:
    from scripts.sync_data import open_url
    from scripts.sync_air_quality import atomic
except ModuleNotFoundError:
    from sync_data import open_url
    from sync_air_quality import atomic

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'data/live/air4thai.json'
URL = 'https://air4thai.pcd.go.th/services/getNewAQI_JSON.php'
THAI = timezone(timedelta(hours=7))


def tls_context():
    # The upstream server omits part of its Let's Encrypt chain. Complete it
    # locally, still requiring a full path to a normal trusted root and hostname.
    context = ssl.create_default_context()
    try:
        import certifi
        context.load_verify_locations(cafile=certifi.where())
    except ImportError:
        pass
    context.load_verify_locations(cafile=str(ROOT/'scripts/certs/air4thai-intermediates.pem'))
    context.verify_flags &= ~getattr(ssl, 'VERIFY_X509_PARTIAL_CHAIN', 0)
    return context


def read(url=URL):
    request = urllib.request.Request(url, headers={'User-Agent': 'RMWeather Air4Thai public snapshot', 'Accept': 'application/json'})
    response = urllib.request.urlopen(request, timeout=25, context=tls_context()) if url == URL else open_url(request, timeout=25)
    with response:
        raw = response.read(2*1024*1024+1)
    if len(raw) > 2*1024*1024:
        raise ValueError('Air4Thai payload budget')
    return json.loads(raw)


def nonnegative(value):
    try:
        result = float(value)
        return result if math.isfinite(result) and result >= 0 else None
    except (TypeError, ValueError):
        return None


def normalize(payload, now=None):
    now = now or datetime.now(timezone.utc)
    rows = payload.get('stations')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1000:
        raise ValueError('Invalid Air4Thai station list')
    stations = [];seen = set();invalid = 0
    for row in rows:
        try:
            identity = row['stationID']
            lat, lon = float(row['lat']), float(row['long'])
            if not re.fullmatch(r'[A-Za-z0-9_-]{1,32}', identity) or identity in seen or not (5 <= lat <= 21 and 97 <= lon <= 107):
                raise ValueError('Invalid/duplicate Air4Thai location')
            latest = row.get('AQILast') or {}
            observed = None
            try:
                when = datetime.fromisoformat(latest['date']+'T'+latest['time']).replace(tzinfo=THAI)
                if when > now.astimezone(THAI)+timedelta(minutes=5):
                    raise ValueError('Future Air4Thai observation')
                observed = when.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')
            except (KeyError, TypeError, ValueError):
                pass
            pm = latest.get('PM25') or {}
            station = {k: row.get(k, '') for k in ('stationID', 'nameTH', 'nameEN', 'areaTH', 'areaEN', 'stationType')}
            station.update(lat=lat, long=lon, observed_at_utc=observed,
                           pm25=nonnegative(pm.get('value')) if observed else None,
                           AQILast={'date': latest.get('date'), 'time': latest.get('time'),
                                    'PM25': {k: pm.get(k) for k in ('value', 'aqi', 'color_id')}})
            for key in ('PM10', 'O3', 'CO', 'NO2', 'SO2', 'AQI'):
                value = latest.get(key)
                if isinstance(value, dict):
                    fields = ('aqi', 'color_id', 'param') if key == 'AQI' else ('value', 'aqi', 'color_id')
                    station['AQILast'][key] = {k: value.get(k) for k in fields if k in value}
            seen.add(identity);stations.append(station)
        except (KeyError, TypeError, ValueError):
            invalid += 1
    if not stations or not any(s['pm25'] is not None for s in stations):
        raise ValueError('No valid Air4Thai PM2.5 observations')
    return dict(schema_version=1, source='Air4Thai / Pollution Control Department', source_url=URL,
                retrieved_at_utc=now.isoformat().replace('+00:00', 'Z'), unit='ug/m3',
                quantity='pm25', time_zone='Asia/Bangkok', stations=stations,
                skipped_invalid_stations=invalid, warning=None)


def sync(fetch=read, output=OUT):
    try:
        result = normalize(fetch(URL))
    except (OSError, ValueError, KeyError, TypeError):
        if output.exists():
            result = json.loads(output.read_text(encoding='utf-8'))
        else:
            result = fetch('https://rachane16.github.io/RMWeather/data/live/air4thai.json')
        if result.get('schema_version') != 1 or not result.get('stations'):
            raise ValueError('No validated Air4Thai fallback')
        result['warning'] = 'source_unavailable_retained_previous_observations'
    atomic(output, json.dumps(result, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode())
    print('Air4Thai: '+str(len(result['stations']))+' stations; source times preserved', flush=True)
    return result


if __name__ == '__main__':
    sync()
