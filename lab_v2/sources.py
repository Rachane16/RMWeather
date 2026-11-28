"""Explicit-run, bounded GRIB2 retrieval. No latest-run guessing or grid fallback."""
import datetime as dt
import json
import re
import urllib.parse
import urllib.request

HOSTS = {'data.ecmwf.int', 'nomads.ncep.noaa.gov'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError('Redirects are disabled for LAB V2')


def run_time(text):
    if not re.fullmatch(r'\d{10}', text):
        raise ValueError('Run must be YYYYMMDDHH in UTC')
    value = dt.datetime.strptime(text, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc)
    if value.hour not in (0, 6, 12, 18):
        raise ValueError('Expected a 00/06/12/18 UTC run')
    return value


def plan(config, model, run):
    t = run_time(run)
    if model == 'ecmwf_ifs':
        # Requested 0p1 is deliberately not replaced by 0p25. Availability is
        # unverified until a real provider index and GRIB metadata agree.
        base = f'https://data.ecmwf.int/forecasts/{t:%Y%m%d}/{t:%H}z/ifs/0p1/oper/{t:%Y%m%d%H}0000-3h-oper-fc'
        return {'source': model, 'run': run, 'grid_degrees': .1, 'index_url': base + '.index',
                'grib_url': base + '.grib2', 'parameters': ['tp', '10u', '10v'], 'status': 'requested-product-unverified'}
    if model != 'gfs_global':
        raise ValueError('Unsupported source')
    b = config['sample_bounds']
    query = dict(file=f'gfs.t{t:%H}z.pgrb2.0p25.f003', lev_surface='on',
                 lev_10_m_above_ground='on', var_APCP='on', var_UGRD='on', var_VGRD='on',
                 subregion='', leftlon=b['west'], rightlon=b['east'], toplat=b['north'], bottomlat=b['south'],
                 dir=f'/gfs.{t:%Y%m%d}/{t:%H}/atmos')
    return {'source': model, 'run': run, 'grid_degrees': .25,
            'grib_url': 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl?' + urllib.parse.urlencode(query),
            'status': 'requested-product-unverified'}


class Fetcher:
    def __init__(self, limits, opener=None, before_request=lambda: None):
        self.limits, self.opener, self.requests, self.bytes = limits, opener or urllib.request.build_opener(NoRedirect).open, 0, 0
        self.before_request = before_request

    def get(self, url, byte_range=None, max_bytes=None):
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != 'https' or parsed.hostname not in HOSTS or parsed.port not in (None, 443) or parsed.username:
            raise ValueError('Unapproved upstream')
        if self.requests >= self.limits['requests_per_run']:
            raise RuntimeError('Request limit reached')
        remaining = self.limits['download_bytes_per_run'] - self.bytes
        cap = min(remaining, max_bytes or remaining)
        if byte_range:
            first, last = byte_range
            if first < 0 or last < first or last - first + 1 > cap:
                raise ValueError('Range exceeds transfer cap')
            cap = last - first + 1
        if cap < 1:
            raise RuntimeError('Transfer limit reached')
        headers = {'User-Agent': 'RMWeather-LAB-V2-PoC', 'Accept-Encoding': 'identity'}
        if byte_range:
            headers['Range'] = f'bytes={first}-{last}'
        self.before_request()  # Server kill switch checked before every download.
        self.requests += 1  # Failed requests count too; no automatic retries.
        with self.opener(urllib.request.Request(url, headers=headers), timeout=25) as response:
            final = urllib.parse.urlsplit(response.geturl())
            if final.scheme != 'https' or final.hostname != parsed.hostname:
                raise RuntimeError('Redirected to an unapproved source')
            if byte_range and (response.status != 206 or not re.fullmatch(rf'bytes {first}-{last}/\d+', response.headers.get('Content-Range', ''))):
                raise RuntimeError('Exact partial-content response required')
            length = response.headers.get('Content-Length')
            if length and int(length) > cap:
                raise RuntimeError('Upstream response exceeds transfer cap')
            body = response.read(cap + 1)
            self.bytes += len(body)
            if len(body) > cap or byte_range and len(body) != cap:
                raise RuntimeError('Oversized or incomplete upstream response')
            return body


def ecmwf_ranges(index):
    selected = {}
    for line in index.decode('utf-8').splitlines():
        row = json.loads(line)
        param = row.get('param')
        if param in ('tp', '10u', '10v') and str(row.get('step')) == '3' and row.get('type') == 'fc' and row.get('levtype') == 'sfc':
            offset, size = row.get('_offset'), row.get('_length')
            if param in selected or type(offset) is not int or type(size) is not int or offset < 0 or size < 20:
                raise ValueError('Invalid or duplicate GRIB index field')
            selected[param] = (offset, offset + size - 1)
    if set(selected) != {'tp', '10u', '10v'}:
        raise ValueError('Requested 0.1-degree rain and 10m wind fields unavailable')
    return selected


def download(config, model, run, fetcher):
    p = plan(config, model, run)
    if model == 'ecmwf_ifs':
        ranges = ecmwf_ranges(fetcher.get(p['index_url'], max_bytes=512 * 1024))
        if sum(last-first+1 for first,last in ranges.values()) > config['limits']['download_bytes_per_run']-fetcher.bytes:
            raise RuntimeError('Indexed global fields exceed PoC transfer cap; no field downloaded')
        bodies = [fetcher.get(p['grib_url'], ranges[param]) for param in ('tp', '10u', '10v')]
        body = b''.join(bodies)
    else:
        body = fetcher.get(p['grib_url'])
    if not body.startswith(b'GRIB') or body[7:8] != b'\x02' or not body.endswith(b'7777'):
        raise ValueError('Response is not complete GRIB2')
    return body, p
