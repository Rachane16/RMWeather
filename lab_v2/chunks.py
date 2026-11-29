"""Offline-only chunk codec and retention simulator. No network/R2 client.

Float32 is an explicit numerical cast. Missing cells use a validity bitmap;
rain remains an interval amount, never a probability or invented timestep.
This prototype is not imported by the PoC uploader or any deployed service.
"""
import copy
import gzip
import hashlib
import json
import math
import struct
import threading
import uuid
import zlib

FIELDS = ('rain_mm', 'u', 'v')
NAMESPACE = 'lab-v2-offline/'
MAX_RAW = 2 * 1024 * 1024
MAX_OBJECTS = 512


def digest(body):
    return hashlib.sha256(body).hexdigest()


def canonical(value):
    return json.dumps(value, separators=(',', ':'), sort_keys=True, allow_nan=False).encode()


def encode(values):
    mask = bytearray(math.ceil(len(values) / 8))
    numbers = []
    for i, value in enumerate(values):
        if value is None:
            numbers.append(0)
        else:
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError('Non-finite field')
            mask[i // 8] |= 1 << (i % 8)
            numbers.append(value)
    try:
        body = struct.pack('<' + 'f' * len(numbers), *numbers) + mask
    except (OverflowError, struct.error) as error:
        raise ValueError('Value cannot be represented as float32') from error
    if len(body) > MAX_RAW:
        raise ValueError('Chunk exceeds offline bound')
    return gzip.compress(body, compresslevel=6, mtime=0)


def decode(body, count):
    expected = count * 4 + math.ceil(count / 8)
    if not isinstance(count, int) or count < 1 or expected > MAX_RAW or len(body) > MAX_RAW:
        raise ValueError('Invalid bounded chunk')
    decoder = zlib.decompressobj(31)
    raw = decoder.decompress(body, expected + 1)
    if len(raw) != expected or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ValueError('Truncated, oversized or concatenated gzip')
    values = struct.unpack('<' + 'f' * count, raw[:count * 4])
    if any(not math.isfinite(v) for v in values):
        raise ValueError('Non-finite decoded value')
    mask = raw[count * 4:]
    if count % 8 and mask[-1] >> (count % 8):
        raise ValueError('Invalid bitmap padding')
    return [v if mask[i // 8] & (1 << (i % 8)) else None for i, v in enumerate(values)]


def pack(dataset, tile_cells=240, frames_per_chunk=None):
    """Accept explicit real or synthetic intervals; never infer absent frames."""
    model = dataset['model_id']
    if model not in ('ecmwf_ifs', 'gfs_global'):
        raise ValueError('Unsupported model')
    grid = dataset['grid']; frames = dataset['frames']
    step = .1 if model == 'ecmwf_ifs' else .25
    if dataset.get('native_grid_degrees', step) != step:
        raise ValueError('Native grid mismatch')
    rain_unit = dataset.get('units', {}).get('rain_mm', 'mm')
    if rain_unit not in ('mm', 'mm/1h', 'mm/3h'):
        raise ValueError('Rain must be an interval amount, not a rate/dBZ')
    nx, ny = grid['nx'], grid['ny']
    if (type(nx) is not int or type(ny) is not int or nx < 1 or ny < 1 or nx * ny > 152000
            or grid['step'] != step or not 1 <= len(frames) <= 120
            or type(tile_cells) is not int or not 1 <= tile_cells <= 240):
        raise ValueError('Grid or chunk limit')
    if not all(math.isfinite(grid[k]) for k in ('west', 'north')) or grid['west'] < 82 or grid['north'] > 30 or grid['west'] + (nx - 1) * step > 124.000001 or grid['north'] - (ny - 1) * step < -6.000001:
        raise ValueError('Outside LAB domain')
    chunk_frames = frames_per_chunk or (2 if model == 'ecmwf_ifs' else 4)
    if type(chunk_frames) is not int or not 1 <= chunk_frames <= 4:
        raise ValueError('Temporal chunk limit')
    if math.ceil(nx/tile_cells)*math.ceil(ny/tile_cells)*math.ceil(len(frames)/chunk_frames) > MAX_OBJECTS:
        raise ValueError('Too many offline chunks')
    intervals = []
    previous = None
    for frame in frames:
        start, end = frame['start'], frame['time']
        if not all(type(v) is int for v in (start, end)) or end <= start or (previous is not None and start != previous):
            raise ValueError('Missing/overlapping interval')
        if rain_unit != 'mm' and end - start != (3600 if rain_unit == 'mm/1h' else 10800):
            raise ValueError('Rain unit/interval mismatch')
        previous = end
        intervals.append({'start': start, 'time': end})
        for field in FIELDS:
            values = frame[field]
            if len(values) != nx * ny or any(v is not None and (isinstance(v, bool) or not isinstance(v, (float, int)) or not math.isfinite(v) or field == 'rain_mm' and v < 0) for v in values):
                raise ValueError('Invalid field')
    # Initial time must be genuine; keep the cached GFS 3h interval as 3h.
    if intervals[0]['start'] != dataset['model_run_at'] or intervals[-1]['time'] - dataset['model_run_at'] > 120 * 3600:
        raise ValueError('Invalid run/horizon')
    run = str(uuid.uuid4()); prefix = f'{NAMESPACE}{model}/{run}/'
    manifest = dict(schema_version=1, scope='lab-v2-offline-chunks', model_id=model,
                    run=run, model_run_at=dataset['model_run_at'],
                    grid=copy.deepcopy(grid), intervals=intervals,
                    fields=list(FIELDS), codec='f32le-validity-gzip-v1',
                    rain_semantics='amount_over_explicit_interval_mm',
                    probability=None, provenance=dataset.get('stage', 'unspecified'), chunks=[])
    objects = {}
    for first in range(0, len(frames), chunk_frames):
        length = min(chunk_frames, len(frames) - first)
        for y in range(0, ny, tile_cells):
            for x in range(0, nx, tile_cells):
                width, height = min(tile_cells, nx - x), min(tile_cells, ny - y)
                values = [frames[t][field][row * nx + col]
                          for t in range(first, first + length) for field in FIELDS
                          for row in range(y, y + height) for col in range(x, x + width)]
                body = encode(values)
                key = prefix + f't{first}-y{y}-x{x}.bin.gz'
                objects[key] = body
                manifest['chunks'].append(dict(key=key, first=first, frames=length, x=x, y=y,
                                               width=width, height=height, count=len(values),
                                               bytes=len(body), sha256=digest(body)))
    if len(objects) > MAX_OBJECTS:
        raise ValueError('Too many offline chunks')
    verify(manifest, objects)
    return manifest, objects


def verify(manifest, objects):
    if manifest.get('scope') != 'lab-v2-offline-chunks' or manifest.get('codec') != 'f32le-validity-gzip-v1' or manifest.get('fields') != list(FIELDS) or manifest.get('probability') is not None or manifest.get('rain_semantics') != 'amount_over_explicit_interval_mm':
        raise ValueError('Manifest schema')
    model = manifest['model_id']; run = manifest['run']
    if model not in ('ecmwf_ifs', 'gfs_global') or str(uuid.UUID(run)) != run:
        raise ValueError('Invalid offline model/run')
    grid = manifest['grid']; nx, ny = grid['nx'], grid['ny']; times = manifest['intervals']
    spacing = .1 if model == 'ecmwf_ifs' else .25
    if (type(nx) is not int or type(ny) is not int or not 1 <= nx * ny <= 152000 or nx < 1 or ny < 1
            or grid['step'] != spacing or not 1 <= len(times) <= 120
            or not all(math.isfinite(grid[k]) for k in ('west', 'north'))
            or grid['west'] < 82 or grid['north'] > 30
            or grid['west'] + (nx - 1) * spacing > 124.000001
            or grid['north'] - (ny - 1) * spacing < -6.000001):
        raise ValueError('Manifest grid')
    previous = manifest['model_run_at']
    for interval in times:
        if interval['start'] != previous or type(interval['time']) is not int or interval['time'] <= previous:
            raise ValueError('Manifest interval gap')
        previous = interval['time']
    if previous - manifest['model_run_at'] > 120 * 3600:
        raise ValueError('Manifest horizon')
    chunks = manifest['chunks']
    if not 1 <= len(chunks) <= MAX_OBJECTS or len({c['key'] for c in chunks}) != len(chunks) or set(objects) != {c['key'] for c in chunks}:
        raise ValueError('Chunk inventory')
    # Verify spatial rectangles per frame without a full-domain coverage array.
    coverage = [[] for _ in times]
    for c in chunks:
        x, y, w, h, first, length = (c[k] for k in ('x', 'y', 'width', 'height', 'first', 'frames'))
        if any(type(v) is not int for v in (x, y, w, h, first, length)) or x < 0 or y < 0 or not 1 <= w <= 240 or not 1 <= h <= 240 or x + w > nx or y + h > ny or first < 0 or not 1 <= length <= 4 or first + length > len(times):
            raise ValueError('Chunk bounds')
        expected_key = f'{NAMESPACE}{model}/{run}/t{first}-y{y}-x{x}.bin.gz'
        if c['key'] != expected_key or c['count'] != w * h * length * 3:
            raise ValueError('Chunk key/count')
        body = objects[c['key']]
        if len(body) != c['bytes'] or digest(body) != c['sha256']:
            raise ValueError('Chunk integrity')
        values = decode(body, c['count'])
        cells = w * h
        for t in range(length):
            if any(v is not None and v < 0 for v in values[t * cells * 3:t * cells * 3 + cells]):
                raise ValueError('Negative rain')
        for t in range(first, first + length):
            if any(x < ox + ow and ox < x + w and y < oy + oh and oy < y + h for ox, oy, ow, oh in coverage[t]):
                raise ValueError('Overlapping chunk')
            coverage[t].append((x, y, w, h))
    if any(sum(w * h for _, _, w, h in rects) != nx * ny for rects in coverage):
        raise ValueError('Missing spatial/temporal coverage')
    return manifest


def select_chunks(manifest, bounds, frame):
    """Select intersecting tiles plus one grid-cell halo for interpolation."""
    if type(frame) is not int or not 0 <= frame < len(manifest['intervals']):
        raise ValueError('Frame index')
    west, south, east, north = bounds
    if not all(math.isfinite(v) for v in bounds) or west > east or south > north:
        raise ValueError('Viewport bounds')
    g = manifest['grid']; selected = []
    west -= g['step']; east += g['step']; south -= g['step']; north += g['step']
    for c in manifest['chunks']:
        left = g['west'] + c['x'] * g['step']; right = left + (c['width'] - 1) * g['step']
        top = g['north'] - c['y'] * g['step']; bottom = top - (c['height'] - 1) * g['step']
        if c['first'] <= frame < c['first'] + c['frames'] and west <= right and east >= left and south <= top and north >= bottom:
            selected.append(c['key'])
    return selected


class OfflineRunStore:
    """In-memory CAS/retention simulator, never a replacement cloud adapter.

    Publish validates bytes before and after staging. Only successful atomic
    promotion can prune an older run, always within the offline namespace.
    The current/previous run of each other model is retained without copying.
    """
    def __init__(self):
        self.objects = {}
        self.catalog = {}
        self.revision = 0
        self.lock = threading.RLock()

    def publish(self, manifest, objects, expected_revision, stage_hook=None):
        manifest = copy.deepcopy(manifest); objects = dict(objects)
        verify(manifest, objects)
        prefix = f"{NAMESPACE}{manifest['model_id']}/{manifest['run']}/"
        with self.lock:
            if any(k.startswith(prefix) for k in self.objects):
                raise ValueError('Immutable generation already exists')
            self.objects.update(objects)
            self.objects[prefix + 'manifest.json'] = canonical(manifest)
        if stage_hook:
            stage_hook(self)
        with self.lock:
            stored = json.loads(self.objects[prefix + 'manifest.json'])
            if canonical(stored) != canonical(manifest):
                raise ValueError('Staged manifest changed')
            verify(stored, {c['key']: self.objects[c['key']] for c in stored['chunks']})
            if self.revision != expected_revision:
                raise ValueError('Concurrent promotion; previous catalog retained')
            model = manifest['model_id']; old = self.catalog.get(model, {})
            if old.get('current'):
                current = json.loads(self.objects[old['current'] + 'manifest.json'])
                if manifest['model_run_at'] <= current['model_run_at']:
                    raise ValueError('Stale or repeated model run')
            self.catalog[model] = {'current': prefix, 'previous': old.get('current')}
            self.revision += 1
            # No broad LIST/delete or Public paths: only the evicted known run.
            evicted = old.get('previous')
            protected = {p for entry in self.catalog.values() for p in entry.values() if p}
            if evicted and evicted not in protected:
                for key in list(self.objects):
                    if key.startswith(evicted) and key.startswith(NAMESPACE):
                        del self.objects[key]
            return self.revision
