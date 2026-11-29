"""Offline sizing only: reads cached samples, never imports a network client.

Full-domain estimates are scenarios, not measured provider sizes or free-tier
attestations. No weather arrays are written into the generated report.
"""
from array import array
import argparse
import gzip
import json
import math
from pathlib import Path

from .policy import ROOT, CACHE

PLAN=Path(__file__).with_name('operational_config.json')


def load_plan(path=PLAN):
    p=json.loads(Path(path).read_text(encoding='utf-8'))
    if p['scope']!='lab-v2-operational-plan' or p['forecast_hours']!=120 or p['bounds']!={'west':82,'east':124,'south':-6,'north':30}:
        raise ValueError('Final Configuration mismatch')
    if any(p[k] for k in ('enabled','cloud_execution_enabled','scheduled_updates_enabled','public_integration_enabled','weathernext3_enabled')):
        raise ValueError('Operational execution remains disabled')
    b=p['budget']
    if b['runs_per_day_total']!=4 or b['namespace']!='lab-v2-operational' or b.get('resource_framework_approved') is not True or any(b.get(k) is not False for k in ('resource_limits_activated','cloud_execution_authorized','account_wide_headroom_verified')) or b['additional_cost_limit_thb']!=0 or b['open_meteo_calls']!=0:
        raise ValueError('Framework approval does not authorize execution')
    if b.get('framework_file')!='lab_v2/resource-budget-proposal.json' or b.get('download_bytes_per_run')!={'ecmwf_ifs':1073741824,'gfs_global':268435456} or b.get('storage_bytes')!=536870912:
        raise ValueError('Approved resource framework mismatch')
    for model,resolution,step in [('ecmwf_ifs',.1,3),('gfs_global',.25,1)]:
        m=p['models'][model]
        if m!={'grid_degrees':resolution,'step_hours':step,'runs_per_day':2,'forecast_frames':120//step}:
            raise ValueError('Model resolution, cadence or horizon mismatch')
    return p


def geometry(p,model):
    b=p['bounds'];m=p['models'][model];s=p['storage_sizing_only']
    nx=round((b['east']-b['west'])/m['grid_degrees'])+1
    ny=round((b['north']-b['south'])/m['grid_degrees'])+1
    cells=nx*ny;frames=m['forecast_frames'];tile=s['spatial_tile_cells']
    spatial=math.ceil(nx/tile)*math.ceil(ny/tile)
    objects=spatial*math.ceil(frames/s['temporal_chunk_frames'][model])
    data_per_frame=cells*s['fields']*s['float_bytes']
    bitmap_per_frame=0
    for y in range(0,ny,tile):
        for x in range(0,nx,tile):
            bitmap_per_frame+=s['fields']*math.ceil(min(tile,nx-x)*min(tile,ny-y)/8)
    raw=(data_per_frame+bitmap_per_frame)*frames
    return dict(nx=nx,ny=ny,cells=cells,frames=frames,step_hours=m['step_hours'],
                float32_bytes_per_run=data_per_frame*frames,bitmap_bytes_per_run=bitmap_per_frame*frames,
                binary_bytes_per_run=raw,data_objects_per_run=objects,spatial_tiles=spatial,
                temporal_chunk_frames=s['temporal_chunk_frames'][model])


def sample_metrics(path):
    body=Path(path).read_bytes();d=json.loads(body);f=d['frames'][0]
    fields={k:f[k] for k in ('rain_mm','u','v')}
    values_json=json.dumps(fields,separators=(',',':'),allow_nan=False).encode()
    # Float32 is a numerical cast; gzip is lossless over the cast bytes. It is
    # not claimed to reproduce original JSON doubles bit-for-bit.
    binary=b''.join(array('f',(v if v is not None else 0 for v in fields[k])).tobytes() for k in fields)
    masks=b''.join(bytes(sum((1<<bit) for bit in range(8) if j+bit<len(values) and values[j+bit] is not None) for j in range(0,len(values),8)) for values in fields.values())
    packed=binary+masks
    return dict(cells=d['grid']['nx']*d['grid']['ny'],actual_interval_hours=(f['time']-f['start'])/3600,
                json_bytes=len(body),json_gzip_bytes=len(gzip.compress(body,compresslevel=6,mtime=0)),
                values_json_bytes=len(values_json),values_json_gzip_bytes=len(gzip.compress(values_json,compresslevel=6,mtime=0)),
                float32_bitmap_bytes=len(packed),float32_bitmap_gzip_bytes=len(gzip.compress(packed,compresslevel=6,mtime=0)),
                all_rain_values_zero=all(v==0 for v in fields['rain_mm']),
                cast='float32 sizing representation, not approved storage format')


def estimate(plan=None,cache=CACHE/'local-poc'):
    p=plan or load_plan();report={'scope':'lab-v2-offline-sizing','forecast_hours':120,'network_requests':0,'cloud_execution_enabled':False,'models':{}}
    for model,m in p['models'].items():
        g=geometry(p,model);g['runs_per_day']=m['runs_per_day'];g['sample']=sample_metrics(Path(cache)/(model+'.json'))
        g['gzip_storage_scenarios_per_run']={str(r):math.ceil(g['binary_bytes_per_run']*r)+g['data_objects_per_run']*p['storage_sizing_only']['metadata_bytes_per_object_assumption'] for r in p['storage_sizing_only']['gzip_fraction_scenarios']}
        report['models'][model]=g
    e=report['models']['ecmwf_ifs'];g=report['models']['gfs_global']
    evidence=json.loads((ROOT/'lab_v2/poc-evidence.json').read_text())
    transferred=evidence['ecmwf_extra_run']['transferred_bytes']
    # The exact old index size was not retained. A single index <=512KiB was
    # included in the measured transfer, giving an honest selected-GRIB range.
    report['download_estimates']={
      'ecmwf_selected_global_grib_sample_bytes_range':[transferred-512*1024,transferred],
      'ecmwf_selected_global_grib_per_run_same_step_proxy':[n*e['frames'] for n in (transferred-512*1024,transferred)],
      'ecmwf_per_run_sensitivity_0_5_to_2x':[math.floor((transferred-512*1024)*e['frames']*.5),transferred*e['frames']*2],
      'gfs_measured_tiny_filtered_grib_bytes':828,
      'gfs_regional_grib_per_run_8_to_32_bits_scenario':[math.ceil(g['cells']*3*bits/8+3*1024)*g['frames'] for bits in (8,32)],
      'gfs_naive_cell_ratio_bytes_not_recommended':math.ceil(828*g['cells']/g['sample']['cells'])*g['frames'],
      'limitations':['One ECMWF +3h sample; other leads/packing vary','GFS tiny filter has fixed headers and duplicate APCP; not linear per cell','GFS cached amount is 3h; no new 1h observations or frames inferred']}
    data_daily=sum(v['data_objects_per_run']*v['runs_per_day'] for v in report['models'].values())
    # 1 root manifest + 1 pointer write per model run; source quota claims assume
    # ECMWF index+3 ranges each step, and one regional GFS filter per step.
    provider_daily=2*(e['frames']*4+g['frames'])
    quotas_daily=provider_daily+4+4
    writer_a_month=(data_daily+8+quotas_daily+4)*30
    writer_b_month=(quotas_daily+4)*30
    per_session=e['data_objects_per_run']+g['data_objects_per_run']+3
    # Current UI checks capabilities once/minute. Include a 30-minute review
    # session explicitly rather than calling the UI's heartbeat free.
    heartbeat_requests=30
    protected_per_session=per_session+heartbeat_requests
    report['operations']={'month_days_assumption':30,'provider_requests_per_day_no_retries':provider_daily,
      'data_objects_written_per_day':data_daily,'writer_class_a_per_month_scenario':writer_a_month,
      'writer_class_b_per_month_scenario':writer_b_month,'full_two_model_timeline_requests_per_session':per_session,
      'session_minutes_assumption':30,'heartbeat_requests_per_session':heartbeat_requests,
      'protected_requests_per_session_including_heartbeat':protected_per_session,
      'reader_pattern':'Current PoC gateway: one ledger PUT and up to four R2 GETs per protected request, counting shared auth bucket; no cache/retries',
      'sessions_scenarios':{str(sessions):{'class_a_month':writer_a_month+sessions*protected_per_session*30,'class_b_month':writer_b_month+sessions*protected_per_session*30*4} for sessions in (10,100,1000)},
      'limitations':['Future chunk protocol not implemented','CAS retries, failures, multipart, health, extra auth/polling and all existing account usage add operations','Current PoC 120 reads/day and 2 runs/day cannot be reused as Operational budget']}
    report['storage_scenarios']={}
    for factor in p['storage_sizing_only']['gzip_fraction_scenarios']:
        daily=sum(v['gzip_storage_scenarios_per_run'][str(factor)]*v['runs_per_day'] for v in report['models'].values())
        largest=max(v['gzip_storage_scenarios_per_run'][str(factor)] for v in report['models'].values())
        report['storage_scenarios'][str(factor)]={'four_run_daily_output_bytes':daily,'current_previous_per_model_peak_bytes':daily+largest,
                                                'retention_7d_peak_bytes':daily*7+largest,'retention_30d_peak_bytes':daily*30+largest}
    report['approval_required']=['Account-wide R2 and Worker billing/headroom evidence','Operational transfer/storage/read/write caps and retention','Explicit cloud execution and schedule approval','Separate permission for any Public push/merge/deployment']
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=ROOT/'lab_v2/resource-estimate.json');args=parser.parse_args()
    report=estimate();args.output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print('Offline sizing complete; no network, cloud resources or forecast downloads')
