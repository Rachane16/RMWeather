"""Fail closed before imports of decoders, network requests or credential reads."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'data' / 'lab-cache' / 'v2'
CONFIG = Path(__file__).with_name('config.json')
MODEL_FLAG = {'ecmwf_ifs': 'ECMWF_GRIB2_ENABLED', 'gfs_global': 'NOAA_GFS_GRIB2_ENABLED'}
FLAGS = {'LAB_V2_ENABLED', *MODEL_FLAG.values(), 'WEATHERNEXT3_ENABLED',
         'LAB_SCHEDULE_ENABLED', 'PUBLIC_INTEGRATION_ENABLED'}
PUBLIC_BOUNDS = dict(west=82, east=124, south=-6, north=30)


class Disabled(RuntimeError):
    pass


def load(path=CONFIG):
    value = json.loads(Path(path).read_text(encoding='utf-8'))
    if value.get('schema_version') != 1 or value.get('stage') != 'small-sample-poc':
        raise ValueError('Only the bounded PoC stage is supported')
    cost=value.get('cost_policy',{})
    if cost!={'additional_cost_limit_thb':0,'cloud_execution_enabled':False,'r2_account_free_tier_verified':False,'github_actions_public_standard_only':True,'paid_services_allowed':False,'codex_credit_purchase_allowed':False}:
        raise ValueError('Zero-cost policy is locked; cloud/account-wide costs are not verified')
    flags = value.get('flags', {})
    if set(flags) != FLAGS or any(type(v) is not bool for v in flags.values()):
        raise ValueError('Explicit boolean flags required')
    if any(flags[k] for k in ('PUBLIC_INTEGRATION_ENABLED', 'LAB_SCHEDULE_ENABLED', 'WEATHERNEXT3_ENABLED')):
        raise ValueError('Public integration, schedules and WeatherNext 3 are prohibited in this stage')
    if value.get('public_bounds') != PUBLIC_BOUNDS:
        raise ValueError('Public bounds must remain 82–124E, 6S–30N')
    b = value.get('sample_bounds', {})
    if set(b) != set(PUBLIC_BOUNDS) or any(not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) for v in b.values()):
        raise ValueError('Invalid sample bounds')
    if not (82 <= b['west'] < b['east'] <= 124 and -6 <= b['south'] < b['north'] <= 30):
        raise ValueError('Sample must lie within Public domain')
    if b['east'] - b['west'] > 2 or b['north'] - b['south'] > 2 or value.get('poc_lead_hours') != 3:
        raise ValueError('PoC is limited to a 2-degree box and one +3h interval')
    if value.get('target_forecast_hours') != 120 or value.get('operational_plan') != 'lab_v2/operational_config.json' or set(value.get('models', {})) != set(MODEL_FLAG):
        raise ValueError('Unexpected model configuration')
    for model, spacing in [('ecmwf_ifs', .1), ('gfs_global', .25)]:
        if value['models'][model].get('requested_grid_degrees') != spacing or type(value['models'][model].get('licence_reviewed')) is not bool:
            raise ValueError('Resolution and licence review must be explicit')
    maxima = json.loads(CONFIG.read_text())['limits']
    if set(value.get('limits', {})) != set(maxima):
        raise ValueError('Explicit resource limits required')
    for key, cap in maxima.items():
        amount = value['limits'][key]
        if type(amount) is not int or amount < (0 if key == 'open_meteo_calls' else 1) or amount > cap:
            raise ValueError('Resource cap exceeded: ' + key)
    return value


def require_enabled(config, model, event='manual'):
    if model not in MODEL_FLAG:
        raise Disabled('Unsupported model; WeatherNext 3 is deferred')
    if event not in ('manual', 'workflow_dispatch'):
        raise Disabled('Only explicit manual runs are permitted')
    if event=='workflow_dispatch' and (not config['cost_policy']['cloud_execution_enabled'] or not config['cost_policy']['r2_account_free_tier_verified']):
        raise Disabled('Cloud execution stopped until account-wide zero additional cost can be verified')
    if not config['flags']['LAB_V2_ENABLED'] or not config['flags'][MODEL_FLAG[model]]:
        raise Disabled('LAB V2 or source is disabled; no network or storage work performed')
    if not config['models'][model]['licence_reviewed']:
        raise Disabled('Provider terms and requested product must be reviewed first')


def private_output(path):
    result = Path(path).resolve()
    if not result.is_relative_to(CACHE.resolve()):
        raise ValueError('PoC output must remain inside ignored data/lab-cache/v2')
    return result
