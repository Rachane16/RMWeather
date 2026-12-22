"""Public supplementary sensors; never reinterpret them as official AQI stations."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
import json, math
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode
try:
    from scripts.sync_air_quality import atomic
except ModuleNotFoundError:
    from sync_air_quality import atomic

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'data/live/air-sensors.json'
SETTING = 'https://airthai.in.th/th/api/projects/65bfa9705d10c350c04f0bd9/setting'
GEO = 'https://geoint-insight.com/usecase/v1/pm25-api/sensors'
HOURLY = 'https://things.airthai.in.th/api/v1/sensors/data/hourly/devices'

def hourly_records(payload, now=None):
    """Source chart labels hourly timestamps as interval starts; reject open hours."""
    now=now or datetime.now(timezone.utc); records={}
    fields={'pm_2_5':'pm25','pm_10':'pm10','temperature':'temperature','humidity':'humidity'}
    for key,target in fields.items():
        for stamp,value in payload.get('sensors',{}).get(key,{}).get('data',[]):
            try:
                start=datetime.fromisoformat(stamp.replace('Z','+00:00'));end=start+timedelta(hours=1)
                if start.utcoffset() is None or start.minute or start.second or start.microsecond or not 0<=(now-end).total_seconds()<=10800: continue
                if type(value) not in (int,float) or not math.isfinite(value): continue
                if target!='temperature' and value<0 or target=='humidity' and value>100: continue
                r=records.setdefault(start.isoformat(),dict(period_start_utc=start.isoformat(),period_end_utc=end.isoformat()))
                r[target]=value
            except (ValueError,TypeError): continue
    return [r for _,r in sorted(records.items()) if 'pm25' in r]

def read(url):
    with urlopen(Request(url, headers={'User-Agent':'RMWeather public air sensor mirror'}), timeout=20) as r:
        raw = r.read(2_000_001)
    if len(raw)>2_000_000: raise ValueError('Sensor byte budget')
    return json.loads(raw)

def normalize(rows, now=None):
    now = now or datetime.now(timezone.utc)
    result = {}
    for source, identity, row in rows:
        try:
            object_id=identity if source=='PSU AirThai' else None
            if source=='PSU AirThai':
                lat,lon = row['coordinate']; identity = row.get('device_id') or identity
                value = row.get('data',{}).get('pm_2_5_hourly_avg')
                status = row.get('device_status',{}); online = status.get('status') is True
                stamp = status.get('last_update'); period = 'ค่าเฉลี่ยรายชั่วโมงจากเซนเซอร์ · ไม่ระบุขอบช่วงเวลา'
            else:
                lat,lon = row['lat'],row['lng']; value = row.get('pm25'); online = row.get('online') is True
                stamp = row.get('time'); period = 'ค่าล่าสุด · ต้นทางไม่ระบุช่วงเฉลี่ย'
            if not (5<=float(lat)<=21 and 97<=float(lon)<=107): continue
            if not isinstance(identity,str) or not identity or len(identity)>100: continue
            if not online or type(value) not in (int,float) or not math.isfinite(value) or value<0: continue
            at = datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if at.utcoffset() is None or not 0<=(now-at).total_seconds()<=10800: continue
            # Prefer the original sensor provider to its republished copy.
            if identity in result: continue
            # Different IDs at the same physical site must not double-weight IDW.
            if any(abs(s['lat']-lat)<0.0001 and abs(s['long']-lon)<0.0001 for s in result.values()): continue
            result[identity] = dict(stationID='sensor:'+identity,nameTH=row.get('name',identity),areaTH='LCS PSU CALLAB',
                lat=lat,long=lon,pm25=value,observed_at_utc=at.astimezone(timezone.utc).isoformat(),
                source='LCS PSU CALLAB',provider=source,object_id=object_id,period=period,AQILast={},
                metrics={k:v for k,v in [('pm10',row.get('pm10'))] if type(v) in (int,float) and math.isfinite(v) and v>=0})
        except (KeyError,TypeError,ValueError): continue
    return dict(schema_version=1,quantity='pm25',unit='ug/m3',retrieved_at_utc=now.isoformat(),stations=list(result.values()))

def sync(fetch=read, output=OUT):
    rows=[];warnings=[]
    try:
        settings=fetch(SETTING)['apis'].values()
        urls=sorted({s['url'].strip()+'/devices/locations?project_id='+s['project_id'] for s in settings if s['url'].strip()=='https://things.airthai.in.th/api/v1'})
        def get(url):
            try: return fetch(url)
            except (OSError,ValueError): return None
        with ThreadPoolExecutor(max_workers=5) as pool:
            for data in pool.map(get,urls):
                if isinstance(data,dict): rows.extend(('PSU AirThai',i,s) for i,s in data.items() if isinstance(s,dict))
                else: warnings.append('psu_source_unavailable')
    except (OSError,ValueError,KeyError,TypeError): warnings.append('psu_source_unavailable')
    try: rows.extend(('Geoint sensor',s['id'],s) for s in fetch(GEO))
    except (OSError,ValueError,KeyError,TypeError): warnings.append('geoint_source_unavailable')
    result=normalize(rows);result['warnings']=warnings
    def enrich(s):
        if not s.get('object_id'): return
        try:
            records=hourly_records(fetch(HOURLY+'?'+urlencode({'device_id':s['object_id']})))
            s['hourly_observations']=records
            if records:
                s['hourly_metrics']=records[-1]
        except (OSError,ValueError,KeyError,TypeError): warnings.append('sensor_hourly_unavailable')
    with ThreadPoolExecutor(max_workers=5) as pool: list(pool.map(enrich,result['stations']))
    # Keep dated observations through partial outages; clients still expire them.
    if output.exists():
        known={s['stationID'] for s in result['stations']}
        result['stations'] += [s for s in json.loads(output.read_text(encoding='utf8'))['stations'] if s['stationID'] not in known]
    atomic(output,json.dumps(result,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode())
    print('Supplementary PM25 sensors:',len(result['stations']),'; warnings:',len(warnings))
    return result

if __name__=='__main__': sync()
