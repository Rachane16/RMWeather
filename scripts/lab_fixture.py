"""Explicit synthetic LAB fixture; never presented as a real forecast."""
import base64
import copy
import gzip
import hashlib
import json
import time
from .sync_lab_forecast import coordinates,hourly_dataset,OUT,CONFIG

def fixture(now=None):
    now=int(time.time()) if now is None else now;start=now//3600*3600
    rows=[]
    for k,(lat,lon) in enumerate(coordinates()):
        rows.append({'latitude':lat,'longitude':lon,'hourly_units':{'precipitation':'mm','precipitation_probability':'%'},
                     'hourly':{'time':[start+(i+1)*3600 for i in range(72)],
                               'precipitation':[None if k==439 and i==2 else round(((k%22+i)%17)/4,2) for i in range(72)],
                               'precipitation_probability':[None if k==439 else (k+i)%101 for i in range(72)]}})
    return hourly_dataset(rows,'ecmwf_ifs',now,window_start=start,provenance='synthetic-fixture')

def files(d):
    raw=json.dumps(d,separators=(',',':')).encode();sha=hashlib.sha256(raw).hexdigest()
    manifest={'scope':'lab','schema_version':1,'phase':7,'status':'synthetic-fixture','datasets':[{'id':'ecmwf_ifs','file':'forecast/ecmwf_ifs.json','sha256':sha,'collected_at':d['collected_at'],'status':'synthetic-fixture'}]}
    values={'forecast/ecmwf_ifs.json':d,'manifest.json':manifest,'health.json':{'scope':'lab','status':'synthetic-fixture'},'settings.json':CONFIG}
    return {name:{'data':base64.b64encode(json.dumps(v,separators=(',',':')).encode()).decode(),'sha256':hashlib.sha256(json.dumps(v,separators=(',',':')).encode()).hexdigest()} for name,v in values.items()}

if __name__=='__main__':
    d=fixture();payload=files(d);folder=OUT/'preview-fixture';folder.mkdir(parents=True,exist_ok=True)
    for name,item in payload.items():
        path=folder/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(base64.b64decode(item['data']))
    sizes={}
    for count in (24,72):
        measured=copy.deepcopy(d);measured['frames']=measured['frames'][:count]
        raw=json.dumps(measured,separators=(',',':')).encode()
        sizes[str(count)]={'json_bytes':len(raw),'gzip_bytes':len(gzip.compress(raw,mtime=0))}
    report={'scope':'lab-simplified-offline','synthetic_only':True,'points':440,'frames':72,'sizes':sizes,'encoded_snapshot_bytes':len(json.dumps({'files':payload}).encode()),'gateway_snapshot_limit_bytes':8*1024*1024,'api':{'run':440,'day':880,'public_day_assumption':7584,'combined_day':8464,'30_day_total':253920,'31_day_total':262384,'existing_month_limit':255000,'31_day_lab_run_capacity_after_public':45},'network_requests':0}
    (OUT/'offline-report.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report))
