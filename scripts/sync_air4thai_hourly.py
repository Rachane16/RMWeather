"""Mirror actual type=hr PM25 observations separately from AQILast 24h means."""
from datetime import datetime,timedelta,timezone
import json,math,re
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request,urlopen
try:
    from scripts.sync_air4thai import tls_context,THAI,nonnegative
    from scripts.sync_air_quality import atomic
except ModuleNotFoundError:
    from sync_air4thai import tls_context,THAI,nonnegative
    from sync_air_quality import atomic
ROOT=Path(__file__).resolve().parents[1]
HISTORY='https://air4thai.pcd.go.th/webV2/history/api/data.php'
PUBLIC='https://rachane16.github.io/RMWeather/data/live/air4thai-hourly.json'
OUT=ROOT/'data/live/air4thai-hourly.json'

def read(url):
    with urlopen(Request(url,headers={'User-Agent':'RMWeather public hourly PM25 mirror'}),context=tls_context(),timeout=35) as r:raw=r.read(4*1024*1024+1)
    if len(raw)>4*1024*1024:raise ValueError('Hourly Air4Thai byte budget')
    return json.loads(raw)

def source_url(stations,now):
    today=now.astimezone(THAI).date();ids=[s['stationID'] for s in stations['stations']]
    if not ids or any(not re.fullmatch(r'[A-Za-z0-9_-]{1,32}',i) for i in ids):raise ValueError('Invalid hourly station ids')
    return HISTORY+'?'+urlencode(dict(stationID=','.join(ids),param='PM25',type='hr',sdate=str(today-timedelta(days=1)),edate=str(today),stime='00',etime='24'))

def normalize(payload,stations,now=None):
    now=now or datetime.now(timezone.utc);cutoff=now.replace(minute=0,second=0,microsecond=0)-timedelta(hours=3)
    if payload.get('result')!='OK' or payload.get('error') or not isinstance(payload.get('stations'),list):raise ValueError('Unavailable hourly Air4Thai response')
    allowed={s['stationID'] for s in stations['stations']};frames={};used=set()
    for station in payload['stations']:
        identity=station.get('stationID')
        if identity not in allowed:continue
        if identity in used:raise ValueError('Duplicate hourly station')
        used.add(identity)
        for row in station.get('data',[]):
            try:
                at=datetime.strptime(row['DATETIMEDATA'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=THAI).astimezone(timezone.utc)
            except (KeyError,TypeError,ValueError):continue
            raw=row.get('PM25');value=None if isinstance(raw,bool) else nonnegative(raw)
            if value is None or at<cutoff or at>now or at.minute or at.second:continue
            stamp=at.isoformat().replace('+00:00','Z');cells=frames.setdefault(stamp,{})
            if identity in cells:raise ValueError('Duplicate hourly observation')
            cells[identity]=value
    if not frames or max(map(len,frames.values()))<3:raise ValueError('Insufficient real hourly observations')
    return dict(schema_version=1,source='Air4Thai hourly history',source_url=HISTORY,query_type='hr',quantity='pm25',unit='ug/m3',averaging_hours=1,time_zone='Asia/Bangkok',retrieved_at_utc=now.isoformat().replace('+00:00','Z'),frames=[dict(valid_time_utc=t,cells=[list(item) for item in sorted(cells.items())]) for t,cells in sorted(frames.items())],warning=None)

def validate(data):
    if data.get('schema_version')!=1 or data.get('averaging_hours')!=1 or data.get('query_type')!='hr' or data.get('unit')!='ug/m3' or data.get('quantity')!='pm25' or not 1<=len(data.get('frames',[]))<=4:raise ValueError('Invalid real hourly snapshot')
    times=set()
    for f in data['frames']:
        at=datetime.fromisoformat(f['valid_time_utc'].replace('Z','+00:00'))
        if at.utcoffset() is None or at.minute or at.second or f['valid_time_utc'] in times:raise ValueError('Invalid hourly chronology')
        times.add(f['valid_time_utc']);ids=set()
        for identity,value in f['cells']:
            if identity in ids or not re.fullmatch(r'[A-Za-z0-9_-]{1,32}',identity) or type(value) not in (int,float) or not math.isfinite(value) or value<0:raise ValueError('Invalid hourly value')
            ids.add(identity)
    return data

def sync(stations,fetch=read,output=OUT,now=None):
    now=now or datetime.now(timezone.utc)
    try:result=validate(normalize(fetch(source_url(stations,now)),stations,now))
    except (OSError,ValueError,KeyError,TypeError):
        result=validate(json.loads(output.read_text(encoding='utf-8')) if output.exists() else fetch(PUBLIC))
        result['warning']='hourly_source_unavailable_retained_previous'
    atomic(output,json.dumps(result,separators=(',',':'),allow_nan=False).encode())
    print('Air4Thai 1h: '+str(len(result['frames']))+' real hourly frames; '+str(max(len(f['cells']) for f in result['frames']))+' stations',flush=True)
    return result

if __name__=='__main__':sync(json.loads((ROOT/'data/live/air4thai.json').read_text(encoding='utf-8')))
