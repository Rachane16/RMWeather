"""Manual small-sample experiment; never publishes Pages, APKs or R2 datasets."""
import argparse
import hashlib
import json
import os
import time
import urllib.parse
import urllib.request

from .policy import CONFIG, CACHE, Disabled, load, require_enabled, private_output
from .sources import Fetcher, NoRedirect, download, plan, secure_opener


def permit(model, config):
    url = os.environ.get('LAB_V2_GATEWAY_URL', '')
    token = os.environ.get('LAB_V2_UPLOAD_TOKEN', '')
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.port not in (None, 443) or parsed.query or parsed.fragment or parsed.path not in ('', '/') or len(token) < 32:
        raise Disabled('Dedicated V2 gateway and uploader Secret are required')
    body = json.dumps({'model_id': model}).encode()
    request = urllib.request.Request(url.rstrip('/') + '/lab-v2/admin/reserve', data=body,
                                     headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with secure_opener()(request, timeout=15) as response:
        value = json.loads(response.read(8192))
    if value.get('scope') != 'lab-v2' or value.get('ok') is not True or value.get('model_id') != model or not isinstance(value.get('reservation'), str):
        raise Disabled('Private resource reservation not confirmed')
    limits = value.get('limits', {})
    for key in ('requests_per_run', 'download_bytes_per_run', 'private_snapshot_bytes'):
        if type(limits.get(key)) is not int or limits[key] < config['limits'][key]:
            raise Disabled('Server resource allowance is insufficient')
    return value


def check_permit(reservation,maximum):
    # A disabled gateway/source stops the next request, including index ranges.
    from uuid import UUID
    identity = str(UUID(reservation['reservation']))
    url = os.environ['LAB_V2_GATEWAY_URL'].rstrip('/') + '/lab-v2/admin/reservations/' + identity + '/request'
    request = urllib.request.Request(url,data=json.dumps({'max_bytes':maximum}).encode(),headers={'Authorization': 'Bearer ' + os.environ['LAB_V2_UPLOAD_TOKEN'],'Content-Type':'application/json'})
    with secure_opener()(request, timeout=15) as response:
        value = json.loads(response.read(8192))
    if value.get('ok') is not True or value.get('scope') != 'lab-v2' or value.get('reservation') != identity:
        raise Disabled('V2 resource reservation revoked')


def execute(config, model, run, output, *, event='manual', grant=permit, fetcher=None, decoder=None):
    require_enabled(config, model, event)
    target = private_output(output)
    source = plan(config, model, run)
    if decoder is None:
        # Verify ecCodes before consuming a durable upstream reservation.
        import eccodes  # noqa: F401
        from .grib import decode
        decoder = decode
    reservation = grant(model, config)  # Fail closed; never uses the Public ledger.
    fetcher = fetcher or Fetcher(config['limits'], secure_opener(),charge=lambda maximum:check_permit(reservation,maximum))
    target.mkdir(parents=True, exist_ok=True)
    raw_path = target / (model + '.grib2.part')
    json_part = target / (model + '.json.part')
    try:
        raw, source = download(config, model, run, fetcher)
        raw_path.write_bytes(raw)
        value = decoder(raw_path, config, model, run, int(time.time()))
        value['source'] = source
        value['source']['status'] = 'verified_by_decoded_grib_metadata'
        value['source_sha256'] = hashlib.sha256(raw).hexdigest()
        payload = json.dumps(value, allow_nan=False, separators=(',', ':')).encode()
        if len(payload) > config['limits']['private_snapshot_bytes']:
            raise ValueError('Decoded PoC snapshot exceeds storage limit')
        json_part.write_bytes(payload)
        json_part.replace(target / (model + '.json'))  # Last good result survives any earlier failure.
        return dict(status='decoded-private-poc', model_id=model, frames=len(value['frames']),
                    grid=value['grid'], requests=fetcher.requests, transfer_bytes=fetcher.bytes,
                    decoded_bytes=len(payload), upstream_open_meteo_calls=0,
                    reservation=reservation['reservation'], uploaded=False)
    finally:
        # These files are generated only under the checked private cache root.
        raw_path.unlink(missing_ok=True)
        json_part.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('plan', 'fetch'))
    parser.add_argument('--model', required=True, choices=('ecmwf_ifs', 'gfs_global'))
    parser.add_argument('--run', required=True, help='Explicit model initialisation YYYYMMDDHH UTC')
    parser.add_argument('--config', default=CONFIG)
    parser.add_argument('--output', default=CACHE)
    args = parser.parse_args()
    config = load(args.config)
    try:
        if args.command == 'plan':
            result = plan(config, args.model, args.run)
            result.update(network_requests=0, enabled=config['flags']['LAB_V2_ENABLED'] and config['flags'][{'ecmwf_ifs':'ECMWF_GRIB2_ENABLED','gfs_global':'NOAA_GFS_GRIB2_ENABLED'}[args.model]])
        else:
            result = execute(config, args.model, args.run, args.output, event=os.environ.get('GITHUB_EVENT_NAME', 'manual'))
        print(json.dumps(result))  # Summary only; never data arrays or credentials.
    except Disabled as error:
        print(json.dumps({'status': 'disabled', 'reason': str(error), 'no_dataset_published': True}))
        raise SystemExit(2)
    except Exception as error:
        print(json.dumps({'status': 'deferred', 'error_type': type(error).__name__, 'previous_dataset_retained': True}))
        raise SystemExit(1) from None


if __name__ == '__main__':
    main()
