"""Single-model LAB, existing Open-Meteo/auth/storage architecture; offline by default."""
import argparse
import calendar
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import time
import urllib.parse
try:
    from .api_budget import reserve, usage, BudgetDeferred, weighted_calls
    from .sync_development import read_url, save, finite
except ImportError:
    from api_budget import reserve, usage, BudgetDeferred, weighted_calls
    from sync_development import read_url, save, finite
ROOT=Path(__file__).resolve().parents[1]
CONFIG=json.loads((ROOT/'scripts/lab_config.json').read_text(encoding='utf-8'))
OUT=ROOT/'data/lab-cache/simplified'

def grid(config=CONFIG):
    b=config['bounds']
    if b!={'west':97.5,'east':103.,'south':5.5,'north':10.5} or config['grid_columns']!=22 or config['grid_rows']!=20:
        raise ValueError('Only approved 440-point domain supported')
    dx=5.5/21;dy=5/19
    return dict(west=97.5,east=103.,north=10.5,south=5.5,nx=22,ny=20,dx=dx,dy=dy,
                longitude=[97.5+i*dx for i in range(22)],latitude=[10.5-j*dy for j in range(20)])

def coordinates(config=CONFIG):
    g=grid(config)
    return [[lat,lon] for lat in g['latitude'] for lon in g['longitude']]

def hourly_dataset(rows,model,collected_at,config=CONFIG,window_start=None,provenance='provider-response'):
    if model!='ecmwf_ifs' or len(rows)!=440:raise ValueError('Complete ECMWF grid required')
    g=grid(config);times=rows[0]['hourly']['time']
    if len(times)!=72 or any(type(t) is not int for t in times) or any(b-a!=3600 for a,b in zip(times,times[1:])):raise ValueError('Exactly 72 consecutive intervals required')
    if window_start is not None and times!=[window_start+(i+1)*3600 for i in range(72)]:raise ValueError('Window mismatch')
    if len({r.get('model_run_at') for r in rows if r.get('model_run_at') is not None})>1:raise ValueError('Mixed source runs')
    returned=[];positions=coordinates(config)
    for k,row in enumerate(rows):
        h=row['hourly'];u=row.get('hourly_units',{});p=h.get('precipitation_probability')
        if h['time']!=times or u.get('precipitation')!='mm' or len(h.get('precipitation',[]))!=72:raise ValueError('Row timeline/units mismatch')
        if p is not None and (len(p)!=72 or u.get('precipitation_probability')!='%'):raise ValueError('Probability mismatch')
        lat,lon=row.get('latitude'),row.get('longitude');a,b=positions[k]
        if not finite(lat) or not finite(lon) or abs(lat-a)>.15 or abs(lon-b)>.15:raise ValueError('Source cell/order mismatch')
        returned.append([lat,lon])
    frames=[]
    for i,t in enumerate(times):
        rain=[];probability=[]
        for r in rows:
            v=r['hourly']['precipitation'][i];rain.append(v if finite(v) and v>=0 else None)
            p=(r['hourly'].get('precipitation_probability') or [None]*72)[i];probability.append(p if finite(p) and 0<=p<=100 else None)
        frames.append(dict(start=t-3600,time=t,rain=rain,probability=probability))
    return validate(dict(scope='lab',schema_version=3,model_id=model,name='ECMWF IFS HRES',grid=g,
        source=config['source_endpoint'],source_resolution='IFS HRES approximately 9 km, not sampling resolution',native_resolution_km=9,
        sampling_resolution={'target_degrees':.27,'longitude_degrees':g['dx'],'latitude_degrees':g['dy']},
        requested_coordinates=positions,returned_grid_coordinates=returned,model_run_at=None,collected_at=collected_at,
        forecast_window_start=times[0]-3600,forecast_window_end=times[-1],forecast_horizon=72,forecast_frames=72,
        interval_hours=1,rain_unit='mm',rain_statistic='preceding_hour_sum',variable_units={'rain':'mm/1h','probability':'%'},
        probability_definition={'source_model':'ECMWF IFS ENS','source_resolution_degrees':.25,'threshold_mm':.1,'comparison':'greater_than','interval_hours':1,'unit':'%'},
        temporal_interpolation_status={'rain':'Provider hourly through lead +90h; actual lead/run not exposed, interpolation unverified','probability':'Provider hourly ensemble-derived product; native interpolation status not disclosed'},
        generation_consistency='Locked complete UTC window; actual source run unverified/unavailable',
        provenance=provenance,license='CC BY 4.0',frames=frames))

def validate(d):
    if d.get('scope')!='lab' or d.get('schema_version')!=3 or d.get('model_id')!='ecmwf_ifs' or d.get('grid')!=grid() or d.get('rain_unit')!='mm' or d.get('rain_statistic')!='preceding_hour_sum' or d.get('interval_hours')!=1:raise ValueError('Invalid simplified LAB schema')
    frames=d.get('frames',[])
    if len(frames)!=72 or d.get('forecast_frames')!=72 or d.get('forecast_horizon')!=72:raise ValueError('Incomplete forecast')
    if d.get('requested_coordinates')!=coordinates() or len(d.get('returned_grid_coordinates',[]))!=440:raise ValueError('Missing coordinates')
    if type(d.get('collected_at')) is not int or d['collected_at']<0:raise ValueError('Invalid collection time')
    for wanted,actual in zip(coordinates(),d['returned_grid_coordinates']):
        if len(actual)!=2 or any(not finite(v) for v in actual) or any(abs(a-b)>.15 for a,b in zip(wanted,actual)):raise ValueError('Returned coordinate metadata mismatch')
    for i,f in enumerate(frames):
        if type(f['start']) is not int or type(f['time']) is not int or f['time']-f['start']!=3600 or i and f['start']!=frames[i-1]['time']:raise ValueError('Discontinuous forecast')
        for key in ('rain','probability'):
            if len(f.get(key,[]))!=440 or any(v is not None and (not finite(v) or v<0 or key=='probability' and v>100) for v in f[key]):raise ValueError('Invalid field')
        if 'u' in f or 'v' in f:raise ValueError('Wind archived')
    if d.get('forecast_window_start')!=frames[0]['start'] or d.get('forecast_window_end')!=frames[-1]['time'] or frames[-1]['time']-frames[0]['start']!=259200:raise ValueError('Window mismatch')
    if not any(v is not None for f in frames for v in f['rain']):raise ValueError('No precipitation')
    if d.get('model_run_at') is not None:raise ValueError('Run time not exposed by forecast endpoint')
    p=d.get('probability_definition',{})
    if p.get('source_resolution_degrees')!=.25 or p.get('threshold_mm')!=.1 or p.get('interval_hours')!=1:raise ValueError('Probability metadata')
    return d

def query_url(positions,start,config=CONFIG):
    if type(start) is not int or start%3600:raise ValueError('Explicit UTC window required')
    return config['source_endpoint']+'?'+urllib.parse.urlencode(dict(latitude=','.join(str(p[0]) for p in positions),longitude=','.join(str(p[1]) for p in positions),models='ecmwf_ifs',hourly='precipitation,precipitation_probability',start_hour=dt.datetime.fromtimestamp(start+3600,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M'),end_hour=dt.datetime.fromtimestamp(start+259200,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M'),timezone='UTC',timeformat='unixtime',cell_selection='nearest',elevation=','.join(['nan']*len(positions))))

def ensure_full_run_budget(s,calls=440):
    if not s:raise BudgetDeferred('Budget unavailable')
    day=dt.date.fromisoformat(s['day']);days=calendar.monthrange(day.year,day.month)[1]
    public=s.get('public',0);lab=s.get('lab',0)
    future=7584*(days-day.day)+max(0,7584-public)
    if public+lab+calls>8500 or lab+calls>916 or s['month_calls']+s['prior_days_reserved']+calls+future>255000:raise BudgetDeferred('Full-run/Public future reserve insufficient')
    return future

def fetch_model(model='ecmwf_ifs',config=CONFIG,credentials=None,fetch=read_url,sleeper=time.sleep):
    if model!='ecmwf_ifs' or not all(config.get(k) is True for k in ('downloads_enabled','gateway_schema_verified','budget_priority_guard_verified','account_free_tier_verified')):raise BudgetDeferred('Offline only: owner/gateway/cost approval missing')
    start=int(time.time())//3600*3600;positions=coordinates(config);ensure_full_run_budget(usage(credentials))
    url=query_url(positions,start,config)
    if weighted_calls(url)!=440:raise BudgetDeferred('Weighting changed')
    reserve(url,credentials) # Entire run before first provider GET; no refunds/hidden retries.
    rows=[]
    for offset in range(0,440,config['batch_size']):
        batch=positions[offset:offset+config['batch_size']];result=fetch(query_url(batch,start,config))
        if not isinstance(result,list) or len(result)!=len(batch):raise ValueError('Incomplete batch')
        rows.extend(result);sleeper(config.get('batch_pause_seconds',15))
    return hourly_dataset(rows,model,int(time.time()),config,window_start=start)

def sync(folder=OUT,force=False,credentials=None):
    if not CONFIG['downloads_enabled']:raise BudgetDeferred('LAB source downloads disabled')
    if os.environ.get('LAB_SCHEDULED_RUN')=='true' and not CONFIG['scheduled_updates_enabled']:raise BudgetDeferred('LAB schedule disabled')
    path=folder/'forecast/ecmwf_ifs.json';old=None
    try:old=validate(json.loads(path.read_text()))
    except (OSError,ValueError,KeyError):pass
    # One generation per UTC half-day. Completion-time jitter must not cause
    # alternating scheduled runs to be skipped, or duplicate the same slot.
    if old and not force and old['forecast_window_start']//43200==int(time.time())//43200:return [dict(id='ecmwf_ifs',status='cached')]
    try:d=fetch_model(credentials=credentials)
    except Exception:
        if old:return [dict(id='ecmwf_ifs',status='stale')]
        raise
    raw=json.dumps(d,separators=(',',':'),allow_nan=False).encode();save(path,d)
    item=dict(id='ecmwf_ifs',name=d['name'],file='forecast/ecmwf_ifs.json',sha256=hashlib.sha256(raw).hexdigest(),collected_at=d['collected_at'],first_time=d['frames'][0]['time'],last_time=d['frames'][-1]['time'],hours=72,status='ready')
    save(folder/'health.json',dict(scope='lab',models=[dict(id='ecmwf_ifs',status='ready')]))
    save(folder/'settings.json',CONFIG)
    save(folder/'manifest.json',dict(scope='lab',schema_version=1,phase=7,status='ready',datasets=[item],bounds=CONFIG['bounds'],features=dict(authentication=True,private_storage=True,forecast=True,accumulation=True,probability=True,animated_wind=False,comparison=False)))
    return [item]

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--force',action='store_true');parser.add_argument('--plan',action='store_true');args=parser.parse_args()
    if args.plan:print(json.dumps(dict(scope='lab',models=['ecmwf_ifs'],points=440,frames=72,weighted_per_run=440,downloads_enabled=CONFIG['downloads_enabled'],scheduled_updates_enabled=CONFIG['scheduled_updates_enabled'])))
    else:
        try:sync(force=args.force)
        except BudgetDeferred as e:print(str(e));raise SystemExit(2)
