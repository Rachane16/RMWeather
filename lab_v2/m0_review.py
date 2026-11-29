"""M0 only: deterministic request traces/config review; no network client.

This estimates planned full-forecast chunk demand, not mobile FPS, live network
latency, billed R2 usage or an implemented cloud chunk route.
"""
import json
import math
from pathlib import Path

from .policy import ROOT, load
from .sizing import load_plan, geometry


def peak_rolling_minute(events):
    times=sorted(events);left=0;peak=0
    for right, timestamp in enumerate(times):
        while times[left]<=timestamp-60:left+=1
        peak=max(peak,right-left+1)
    return peak


def batches(sizes,capacity):
    bins=[]
    for size in sorted(sizes,reverse=True):
        if size>capacity:raise ValueError('Single chunk exceeds response bound')
        for i,used in enumerate(bins):
            if used+size<=capacity:bins[i]+=size;break
        else:bins.append(size)
    return len(bins)


def tile_sizes(plan,model,viewport_tiles):
    g=geometry(plan,model);tile=plan['storage_sizing_only']['spatial_tile_cells']
    temporal=g['temporal_chunk_frames'];sizes=[]
    for y in range(0,g['ny'],tile):
        for x in range(0,g['nx'],tile):
            cells=min(tile,g['nx']-x)*min(tile,g['ny']-y)
            raw=(cells*3*4+3*math.ceil(cells/8))*temporal
            sizes.append(math.ceil(raw*1.01)+4096)
    # One-tile view chooses the largest tile, not the cheapest corner.
    return sorted(sizes,reverse=True)[:viewport_tiles]


def trace(plan,model,seconds_per_frame,viewport_tiles,batched):
    g=geometry(plan,model);sizes=tile_sizes(plan,model,viewport_tiles)
    # Reserve 64KiB for framing/manifest metadata inside the same 2MiB bound.
    per_group=batches(sizes,2*1024*1024-64*1024) if batched else len(sizes)
    events=[0.] # initial auth/manifest/selection metadata; future chunk protocol
    for frame in range(g['frames']):
        if frame%g['temporal_chunk_frames']==0:
            events.extend([frame*seconds_per_frame]*per_group)
    duration=(g['frames']-1)*seconds_per_frame
    events.extend(range(60,math.floor(duration)+1,60)) # conservative heartbeat: never reset/deduct
    return dict(model=model,seconds_per_frame=seconds_per_frame,spatial_tiles=len(sizes),
                frames=g['frames'],requests_per_temporal_group=per_group,
                bounded_batch_proposed_not_implemented=batched,
                protected_requests=len(events),peak_rolling_minute=peak_rolling_minute(events),
                exceeds_10_per_minute=peak_rolling_minute(events)>10,
                events_seconds=events)


def review():
    plan=load_plan();poc=load()
    framework=json.loads((ROOT/'lab_v2/resource-budget-proposal.json').read_text())
    a=framework['approval'];o=framework['operational_proposal']
    if framework['scope']!='lab-v2-approved-resource-framework' or a['operational_framework_approved'] is not True or a['safety_reserve_percent']!=20 or a['authorized_phase']!='M0-offline-readiness-only' or a['cloud_execution_authorized'] or a['account_wide_headroom_verified']:
        raise ValueError('M0 approval must not be treated as Cloud permission')
    if any(framework[k] for k in ('consumed_by_runtime','cloud_execution_enabled','scheduled_updates_enabled','public_integration_enabled','weathernext3_enabled')) or any(poc['flags'].values()) or poc['cost_policy']['cloud_execution_enabled']:
        raise ValueError('Execution gate changed during M0')
    if poc['limits']['runs_per_day']!=2 or o['runs_per_day']!=4 or o['gateway']['protected_requests_per_minute']!=10 or o['gateway']['protected_requests_per_day']!=600:
        raise ValueError('PoC/Operational/request limits changed')
    if framework['forecast_hours']!=120 or framework['additional_cost_limit_thb']!=0 or framework['bounds']!=plan['bounds']:
        raise ValueError('Approved domain/horizon/cost changed')
    for model,grid,hours,download,runtime in [('ecmwf_ifs',.1,3,1073741824,45),('gfs_global',.25,1,268435456,30)]:
        m=o['models'][model]
        if (m['grid_degrees'],m['step_hours'],m['runs_per_day'],m['frames'],m['download_bytes_per_run'],m['wall_minutes_per_run'])!=(grid,hours,2,120//hours,download,runtime):
            raise ValueError('Approved per-model budget changed')
    if (o['r2']['total_bytes_max'],o['r2']['class_a_operations_per_billing_period'],o['r2']['class_b_operations_per_billing_period'],o['gateway']['combined_invocations_per_day'],o['runner']['process_ram_bytes'],o['runner']['task_scratch_bytes'])!=(536870912,100000,500000,3000,2147483648,2147483648):
        raise ValueError('Approved storage/operation/compute budget changed')
    scenarios={}
    for model in ('ecmwf_ifs','gfs_global'):
        full=geometry(plan,model)['spatial_tiles']
        for label,seconds,tiles,batch in [('naive_1s_full',1,full,False),('bounded_batch_1s_full',1,full,True),('buffered_8s_full',8,full,True),('buffered_8s_one_tile',8,1,True)]:
            result=trace(plan,model,seconds,tiles,batch)
            result.pop('events_seconds');scenarios[model+'_'+label]=result
    one=trace(plan,'ecmwf_ifs',8,4,True)['events_seconds']
    scenarios['two_simultaneous_full_ecmwf_8s']={'peak_rolling_minute':peak_rolling_minute(one+one),'exceeds_10_per_minute':peak_rolling_minute(one+one)>10}
    rapid=[0]+[i*5 for i in range(12)] # current cached-model switch revalidates per interaction
    scenarios['12_model_switches_in_first_minute']={'peak_rolling_minute':peak_rolling_minute(rapid),'exceeds_10_per_minute':True}
    return dict(scope='lab-v2-m0-readiness',phase='M0-local-review-complete',cloud_execution_enabled=False,
                network_requests=0,new_forecast_download_bytes=0,
                framework_approved=True,framework_runtime_activated=False,
                poc_runs_per_day=2,operational_target_runs_per_day=4,
                existing_server_poc_read_cap_per_day=120,existing_server_minute_cap_is_global=True,
                performance_method='Offline geometry/byte-bounded request traces, not device FPS or a cloud integration test',
                assumptions=['One uninterrupted pass over explicit 40/120 frame endpoints; no inferred real data',
                             'Chunk-demand events use an unimplemented future chunk adapter, not the current single-frame PoC',
                             'Rain and U/V share chunks; animated wind reuses the fetched field with no requests per animation frame',
                             '1.01 compression expansion, 4096 bytes/chunk metadata, 64KiB response framing reserve',
                             'No network latency, retries, cache eviction, panning or packet loss; real demand can be worse',
                             'Minute peak uses a rolling window, more conservative than current fixed-minute gateway counter'],
                scenarios=scenarios,
                m1_admission='BLOCKED_NOT_AUTHORIZED_AND_NO_ACCOUNT_BILLING_EVIDENCE',
                blockers=['Account-wide R2/Workers/GitHub billing and existing private bindings not verified',
                          'No authorization for M1, cloud execution, downloads, resources or schedules',
                          'Operational quota enforcement/chunk adapter/fenced cleanup not connected to R2',
                          'Global 10/min can bottleneck rapid scrubbing, repeated switching and concurrent sessions',
                          'Mobile device memory/FPS, Worker CPU and runner runtime remain unmeasured'],
                required_before_operational=['Global-budget-aware admission; reserve heartbeat/control capacity',
                                             'Bounded request queue/coalescing and byte-bounded chunk batching',
                                             'Memory-bounded prefetch/LRU, buffered playback and honest buffering state',
                                             '429 Retry-After handling without auth bypass or automatic quota enlargement'])


if __name__=='__main__':
    report=review()
    (ROOT/'lab_v2/m0-readiness-results.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print('M0 offline review complete; M1 blocked; no network or execution permission inferred')
