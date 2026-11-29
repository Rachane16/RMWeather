"""Read and validate the protected online LAB without any provider downloads."""
import hashlib
import json
import urllib.error
import urllib.request
try:
    from .api_budget import ORIGIN, AGENT, ssl_context
    from .lab_storage import transfer
    from .sync_lab_forecast import OUT, validate
except ImportError:
    from api_budget import ORIGIN, AGENT, ssl_context
    from lab_storage import transfer
    from sync_lab_forecast import OUT, validate

def audit():
    if not transfer(restore=True, allow_legacy_migration=True):
        raise SystemExit('Complete schema-3 LAB generation is not available yet')
    raw=(OUT/'forecast/ecmwf_ifs.json').read_bytes()
    model=validate(json.loads(raw))
    report={
        'scope':'lab', 'schema_version':3, 'model':model['model_id'],
        'provenance':model.get('provenance'), 'dataset_bytes':len(raw),
        'sha256':hashlib.sha256(raw).hexdigest(), 'grid_points':440,
        'frames':len(model['frames']), 'interval_hours':model['interval_hours'],
        'first_interval_start':model['forecast_window_start'],
        'last_interval_end':model['forecast_window_end'],
        'model_run_at':model['model_run_at'], 'collected_at':model['collected_at'],
        'variable_units':model['variable_units'],
        'returned_coordinate_count':len(model['returned_grid_coordinates']),
        'rain_missing':sum(v is None for f in model['frames'] for v in f['rain']),
        'rain_zero':sum(v == 0 for f in model['frames'] for v in f['rain']),
        'probability_available':any(v is not None for f in model['frames'] for v in f['probability']),
        'probability_missing':sum(v is None for f in model['frames'] for v in f['probability'])}
    if report['provenance']!='provider-response':
        raise SystemExit('Online LAB must contain real provider data')
    try:
        request=urllib.request.Request(ORIGIN+'/lab/data/forecast/ecmwf_ifs.json',headers={'User-Agent':AGENT,'Origin':'https://rachane16.github.io'})
        urllib.request.urlopen(request, timeout=30, context=ssl_context())
        raise SystemExit('Anonymous LAB access unexpectedly succeeded')
    except urllib.error.HTTPError as error:
        if error.code != 401:
            raise
        report['anonymous_lab_status']=401
    request=urllib.request.Request(ORIGIN+'/public/data/manifest.json',headers={'User-Agent':AGENT,'Origin':'https://rachane16.github.io'})
    with urllib.request.urlopen(request, timeout=30, context=ssl_context()) as response:
        public=json.load(response)
        report['public_manifest_status']=response.status
        report['public_available_models']=len(public.get('models',[]))
    # Metadata/counts only. Forecast arrays and credentials never enter logs.
    print(json.dumps(report,sort_keys=True))
    return report

if __name__=='__main__':
    audit()
