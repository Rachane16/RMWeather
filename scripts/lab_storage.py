"""Bounded, integrity checked transfer of LAB snapshots; never public artifacts."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import ssl
import sys
import urllib.error
import urllib.request
try:
    from .sync_lab_forecast import OUT, validate as validate_model
except ImportError:
    from sync_lab_forecast import OUT, validate as validate_model

PATTERN = re.compile(r'(?:manifest|health|settings|forecast/ecmwf_ifs)\.json')
LIMIT = 8*1024*1024


def validate(files):
    decoded = {}
    for name, item in files.items():
        if not PATTERN.fullmatch(name):
            raise ValueError('Unexpected LAB filename')
        raw = base64.b64decode(item['data'], validate=True)
        if item.get('sha256') and hashlib.sha256(raw).hexdigest() != item['sha256']:
            raise ValueError('LAB integrity mismatch')
        value = json.loads(raw)
        if name.startswith('forecast/'):
            validate_model(value)
        decoded[name] = raw
    if not {'manifest.json', 'health.json'}.issubset(decoded):
        raise ValueError('Incomplete LAB snapshot')
    manifest = json.loads(decoded['manifest.json'])
    if manifest.get('scope') != 'lab' or manifest.get('schema_version') != 1:
        raise ValueError('Invalid LAB manifest')
    if len(manifest.get('datasets', [])) != 1 or manifest['datasets'][0].get('id') != 'ecmwf_ifs' or manifest['datasets'][0].get('file') != 'forecast/ecmwf_ifs.json':
        raise ValueError('A complete single ECMWF generation is required')
    for dataset in manifest['datasets']:
        raw = decoded.get(dataset['file'])
        if raw is None or hashlib.sha256(raw).hexdigest() != dataset['sha256']:
            raise ValueError('Missing or inconsistent model generation')
    return decoded


def transfer(folder=OUT, restore=False, config=None, allow_legacy_migration=False):
    try:
        from .sync_lab_forecast import CONFIG
    except ImportError:
        from sync_lab_forecast import CONFIG
    if not CONFIG['cloud_transfers_enabled']:
        raise ValueError('LAB cloud transfers disabled pending owner approval')
    config = config or os.environ
    origin = config.get('DEVELOPMENT_ACCESS_URL', 'https://rmweather-development-access.rachane-16.chatgpt.site').rstrip('/')
    token = config.get('LAB_UPLOAD_TOKEN')
    if not origin.startswith('https://') or not token:
        raise ValueError('Separate HTTPS LAB uploader required')
    headers = {'Authorization': 'Bearer '+token, 'Content-Type': 'application/json',
               'User-Agent': 'Mozilla/5.0 (compatible; RMWeather/1.0; +https://rachane16.github.io/RMWeather/)'}
    body = None
    if not restore:
        files = {}
        for path in folder.rglob('*.json'):
            name = path.relative_to(folder).as_posix()
            if PATTERN.fullmatch(name):
                raw = path.read_bytes(); files[name] = dict(data=base64.b64encode(raw).decode('ascii'), sha256=hashlib.sha256(raw).hexdigest())
        validate(files)
        body = json.dumps({'files': files}, separators=(',', ':')).encode()
        if len(body) > LIMIT:
            raise ValueError('LAB encoded snapshot exceeds 8 MiB; do not upload')
    request = urllib.request.Request(origin+'/lab/admin/snapshot', headers=headers, data=body)
    context = ssl.create_default_context()
    try:
        import certifi
        context.load_verify_locations(cafile=certifi.where())
    except ImportError:
        pass
    try:
        with urllib.request.urlopen(request, timeout=90, context=context) as response:
            raw = response.read(LIMIT+1)
    except urllib.error.HTTPError as error:
        if restore and error.code == 404:
            print('LAB has no previous snapshot yet'); return False
        raise
    if len(raw) > LIMIT:
        raise ValueError('LAB response too large')
    payload = json.loads(raw)
    if restore:
        if allow_legacy_migration:
            # First schema-3 intake only. Leave the remote last-known-good data
            # and pointer intact; never restore schema-2 arrays as schema 3.
            try:
                old = json.loads(base64.b64decode(payload['files']['forecast/ecmwf_ifs.json']['data'], validate=True))
            except (KeyError, ValueError, TypeError):
                old = None
            if (isinstance(old, dict) and old.get('scope') == 'lab'
                    and old.get('schema_version') == 2 and old.get('model_id') == 'ecmwf_ifs'
                    and old.get('grid', {}).get('nx') == 13 and old['grid'].get('ny') == 11
                    and old['grid'].get('step') == .75):
                print('Legacy LAB retained remotely; first complete schema-3 generation required')
                return False
        decoded = validate(payload['files'])
        for name, value in decoded.items():
            target = folder/name; target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix('.tmp'); temp.write_bytes(value); temp.replace(target)
        print('Restored private LAB snapshot:', len(decoded), 'files')
    elif not payload.get('ok'):
        raise ValueError('LAB snapshot not committed')
    else:
        print('Uploaded private LAB snapshot:', payload.get('files'), 'files, encoded bytes:', len(body))
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--restore', action='store_true')
    parser.add_argument('--folder', type=Path, default=OUT); parser.add_argument('--stdin-config', action='store_true')
    parser.add_argument('--allow-legacy-migration', action='store_true', help='Skip restoring known schema-2 data without changing its remote snapshot')
    args = parser.parse_args(); config = json.loads(sys.stdin.readline()) if args.stdin_config else None
    transfer(args.folder, args.restore, config, args.allow_legacy_migration)
