/* ET hourly forecasts, daily/half-day FIRMS observations, and latest Air4Thai. */
(function(root){
 'use strict';
 const HOUR=3600000,OFFSET=7*HOUR,DAY=24*HOUR;
 const neighbourCountries={LA:'ลาว',KH:'กัมพูชา',MM:'พม่า',MY:'มาเลเซีย',ID:'อินโดนีเซีย'};
 const thaiDay=value=>new Date(Number(new Date(value))+OFFSET).toISOString().slice(0,10);
 const hourStart=(now=Date.now())=>Math.floor(now/HOUR)*HOUR;
 const blockStart=(day,hour=0)=>Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00+07:00');
 const localHour=value=>new Date(Number(new Date(value))+OFFSET).getUTCHours();
 const halfStart=value=>blockStart(thaiDay(value),localHour(value)<12?0:12);
 const halfLabel=value=>localHour(value)<12?'00:00–12:00':'12:00–24:00';
 const validTime=value=>typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));
 function validate(data){
  if(data?.schema_version!==2||data.mock!==false||(!data.air&&!data.fire))throw Error('Invalid hourly ET/FIRMS snapshot');
  if(data.air){
   const {metadata:m,grid}=data.air;
   if(m?.id!=='cams_et_pm25'||m.unit!=='ug/m3'||m.status!=='available'||m.native_resolution_degrees!==.4||!validTime(m.retrieved_at_utc)||grid?.type!=='FeatureCollection'||!grid.features?.length||grid.features.length>700)throw Error('Invalid ET product or native grid');
   const ids=new Set(grid.features.map(f=>f.properties?.grid_id));
   if(ids.size!==grid.features.length||grid.features.some(f=>!Number.isFinite(f.properties.latitude)||!Number.isFinite(f.properties.longitude)||!['Polygon','MultiPolygon'].includes(f.geometry?.type)))throw Error('Invalid ET sample geometry');
   const times=new Set();if(!m.frames?.length||m.frames.length>200)throw Error('Missing hourly ET frames');
   for(const frame of m.frames){
    if(!validTime(frame.valid_time_utc)||Date.parse(frame.valid_time_utc)%HOUR||times.has(frame.valid_time_utc))throw Error('Invalid hourly ET time');
    times.add(frame.valid_time_utc);const used=new Set();
    if(!Array.isArray(frame.cells)||frame.cells.some(row=>row.length!==2||!ids.has(row[0])||used.has(row[0])||!Number.isFinite(row[1])||row[1]<0||!used.add(row[0])))throw Error('Invalid ET concentration');
   }
  }
  if(data.fire){
   if(data.fire.status!=='available'||data.fire.time_zone!=='Asia/Bangkok'||data.fire.quantity!=='active_fire_detections'||!data.fire.days?.length||data.fire.days.length>5)throw Error('Invalid FIRMS daily contract');
   const days=new Set();
   for(const day of data.fire.days){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day.date)||days.has(day.date)||day.features?.length!==day.national_count)throw Error('Invalid FIRMS day');
    days.add(day.date);const used=new Set();
    for(const f of day.features){const p=f.properties,c=f.geometry?.coordinates;
     if(f.geometry?.type!=='Point'||c?.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90||p.inside_thailand!==true||!validTime(p.acquired_utc)||thaiDay(p.acquired_utc)!==day.date||p.thai_date!==day.date||used.has(p.id))throw Error('Invalid FIRMS observation');used.add(p.id);
    }
   }
   if(data.fire.neighbour_days){
    const days=new Set();
    if(!Array.isArray(data.fire.neighbour_days)||data.fire.neighbour_days.length>5)throw Error('Invalid neighbouring FIRMS days');
    for(const day of data.fire.neighbour_days){
     if(!/^\d{4}-\d{2}-\d{2}$/.test(day.date)||days.has(day.date)||day.features?.length!==day.neighbour_count)throw Error('Invalid neighbouring FIRMS day');days.add(day.date);
     const ids=new Set();for(const f of day.features){const p=f.properties,c=f.geometry?.coordinates;
      if(f.geometry?.type!=='Point'||c?.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90||p.inside_thailand!==false||!neighbourCountries[p.country_code]||!validTime(p.acquired_utc)||thaiDay(p.acquired_utc)!==day.date||p.thai_date!==day.date||ids.has(p.id))throw Error('Invalid neighbouring FIRMS point');ids.add(p.id);
     }
    }
   }
  }
  return data;
 }
 function etTimeline(data,now=Date.now()){
  const frames=data?.air?.metadata.frames||[],cutoff=hourStart(now)-DAY;
  const last=Math.max(...frames.map(f=>Date.parse(f.valid_time_utc)));
  if(!Number.isFinite(last)||last<cutoff)return [];
  const times=[];for(let at=cutoff;at<=last;at+=HOUR)times.push(at);return times;
 }
 function initialET(data,now=Date.now()){
  const cutoff=hourStart(now)-DAY;
  const times=(data?.air?.metadata.frames||[]).map(f=>Date.parse(f.valid_time_utc)).filter(t=>t>=cutoff);
  return times.sort((a,b)=>Math.abs(a-now)-Math.abs(b-now)||a-b)[0]??hourStart(now);
 }
 function fireTimeline(now=Date.now()){
  const today=blockStart(thaiDay(now));
  return Array.from({length:5},(_,i)=>[today-(4-i)*DAY,today-(4-i)*DAY+12*HOUR]).flat();
 }
 const fireDays=(now=Date.now())=>fireTimeline(now).filter((_,i)=>i%2===0);
 function stationBand(station){
  const rank=Number(station?.AQILast?.PM25?.color_id);
  const labels=['ดีมาก','ดี','ปานกลาง','เริ่มมีผลกระทบต่อสุขภาพ','มีผลกระทบต่อสุขภาพ'];
  if(!Number.isFinite(station?.pm25)||!Number.isInteger(rank)||rank<1||rank>5)return {rank:null,label:'ไม่มีข้อมูลเกณฑ์ PM₂.₅',colour:'#89948e',image:null};
  return {rank,label:labels[rank-1],colour:['#60bee2','#8fc654','#e8c249','#ee9c50','#df6668'][rank-1],image:'assets/air-quality/level-'+rank+'.png'};
 }
 function stationPollutants(station){
  if(!validTime(station?.observed_at_utc))return [];
  const fields=[['PM10','PM₁₀','µg/m³'],['O3','O₃','ppb'],['CO','CO','ppm'],['NO2','NO₂','ppb'],['SO2','SO₂','ppb'],['AQI','AQI รวม','']];
  return fields.flatMap(([key,label,unit])=>{const source=station.AQILast?.[key],raw=source?.[key==='AQI'?'aqi':'value'];if(!['string','number'].includes(typeof raw)||String(raw).trim()===''||!Number.isFinite(Number(raw))||Number(raw)<0)return [];return [{key,label,unit,value:Number(raw),reported:String(raw),param:key==='AQI'?source.param:null}];});
 }
 function airFrame(data,at){return data?.air?.metadata.frames.find(f=>Date.parse(f.valid_time_utc)===Number(at))||null;}
 function estimateBand(value){
  if(!Number.isFinite(value)||value<0)return {image:null,colour:'#89948e',rank:null};
  const rank=value<=15?1:value<=25?2:value<=37.5?3:value<=75?4:5;
  return {image:'assets/air-quality/level-'+rank+'.png',colour:['#60bee2','#8fc654','#e8c249','#ee9c50','#df6668'][rank-1],rank};
 }
 const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const displayValue=value=>Number.isFinite(Number(value))&&value!==null&&value!==''?Number(value).toLocaleString('th-TH',{maximumFractionDigits:2}):'—';
 const displayTime=value=>validTime(value)?new Intl.DateTimeFormat('th-TH',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Bangkok'}).format(new Date(value)):'ตามเวลารายสถานี';
 function estimateHTML(point,d){
  const source=d.source==='Air4Thai'?'Air4Thai':'ET-PM₂.₅',band=estimateBand(d.value);
  return `<article class="air-reading-card${d.compact?' air-reading-compact':''}" style="--estimate-colour:${band.colour}"><header><svg><use href="#i-air"/></svg><div><span class="air-data-eyebrow">PM2.5 · IDW</span><h3>${source} · IDW</h3></div></header><div class="air-estimate-badge">${d.location?'ณ ตำแหน่งปัจจุบัน':'ค่าประมาณบนแผนที่'}</div><div class="air-estimate-hero">${band.image?`<img src="${band.image}" width="84" height="92" alt="ภาพประกอบระดับฝุ่นโดยประมาณ ${band.rank} จาก 5">`:''}<div class="air-reading-value"><strong>${displayValue(d.value)}</strong><small>µg/m³</small></div></div><div class="air-reading-facts"><div><span>เวลาข้อมูล · ไทย</span><strong>${escapeHTML(d.timeText||displayTime(d.time))}</strong></div><div class="air-period-fact"><span>ช่วงเวลา</span><strong>${escapeHTML(d.period||(source==='Air4Thai'?'เฉลี่ย 24 ชม.':'แบบจำลองรายชั่วโมง'))}</strong></div></div>${d.compact?'<details class="air-reading-more"><summary>แสดงเพิ่มเติม</summary><p>'+escapeHTML(d.period||(source==='Air4Thai'?'เฉลี่ย 24 ชม.':'แบบจำลองรายชั่วโมง'))+'</p>':''}<div class="air-reading-location">${point.lat.toFixed(4)}, ${(point.lng??point.lon).toFixed(4)} · ${d.count?d.count+' จุดข้อมูล':'IDW'}</div>${d.nearest?`<section class="air-nearest-station"><strong>สถานีตรวจวัดจริงที่ใกล้ที่สุด</strong><div>${escapeHTML(d.nearest.nameTH||d.nearest.stationID)}</div><b>${displayValue(d.nearest.pm25)} µg/m³</b> · ${displayValue(d.nearest.distance)} กม.<div>${escapeHTML(displayTime(d.nearest.observed_at_utc))}</div><small>${escapeHTML(d.nearest.source||'Air4Thai')} · ${escapeHTML(d.nearest.period||'เฉลี่ย 24 ชม.')} · ค่ารายสถานี ไม่ใช่ค่า IDW</small></section>`:''}<footer>ค่าประมาณ IDW · ภาพประกอบช่วงความเข้มข้น ไม่ใช่ AQI ทางการ</footer>${d.compact?'</details>':''}</article>`;
 }
 function hotspotHTML(point,p){
  const confidence={l:'ต่ำ',n:'ปกติ',h:'สูง'}[p.confidence]??p.confidence??'—';
  return `<article class="air-reading-card air-fire-card"><header><svg><use href="#i-fire"/></svg><div><span class="air-data-eyebrow">NASA FIRMS</span><h3>จุดความร้อน</h3></div></header><div class="fire-detection-time">${escapeHTML(displayTime(p.acquired_utc))}<small>เวลาตรวจพบ · ${escapeHTML(neighbourCountries[p.country_code]||'ประเทศไทย')}</small></div><div class="air-reading-facts"><div><span>กำลังการแผ่รังสีไฟ</span><strong>${displayValue(p.frp_mw)} <small>MW</small></strong></div><div><span>ความเชื่อมั่น</span><strong>${escapeHTML(confidence)}</strong></div></div><div class="fire-product"><span>ดาวเทียม / ผลิตภัณฑ์</span><strong>${escapeHTML(p.satellite||'—')} · ${escapeHTML(p.product||'—')}</strong></div><div class="air-reading-location">${point.lat.toFixed(4)}, ${(point.lng??point.lon).toFixed(4)}</div><footer>จุดตรวจพบจากดาวเทียม · FIRMS</footer></article>`;
 }
 function etSamples(data,at){
  const frame=airFrame(data,at);if(!frame)return [];
  const values=new Map(frame.cells);
  return data.air.grid.features.flatMap(f=>{const value=values.get(f.properties.grid_id);return Number.isFinite(value)?[{id:f.properties.grid_id,lon:f.properties.longitude,lat:f.properties.latitude,value}]:[];});
 }
 function fireSelection(data,at,mode='day',now=Date.now(),neighbours=false){
  const day=thaiDay(at),first=thaiDay(blockStart(thaiDay(now))-4*DAY),record=(neighbours?data?.fire?.neighbour_days:data?.fire?.days)?.find(d=>d.date===day);
  if(day<first)return {available:false,reason:'outside_history',features:[],dailyCount:null};
  if(day>thaiDay(now)||(mode==='half-day'&&halfStart(at)>now))return {available:false,reason:'future',features:[],dailyCount:null};
  if(!record)return {available:false,reason:'missing',features:[],dailyCount:null};
  const sourceEnd=Date.parse(record.generated_at_utc||data.fire.generated_at_utc),coverageEnd=Number.isFinite(sourceEnd)?Math.min(now,sourceEnd):now;
  const observed=record.features.filter(f=>Date.parse(f.properties.acquired_utc)<=coverageEnd),start=halfStart(at);
  if(mode==='half-day'&&start>coverageEnd)return {available:false,reason:'not_updated',features:[],dailyCount:observed.length,periodCount:null,coverageEnd};
  const period=observed.filter(f=>Date.parse(f.properties.acquired_utc)>=start&&Date.parse(f.properties.acquired_utc)<start+12*HOUR);
  const end=mode==='day'?blockStart(day)+DAY:start+12*HOUR;
  return {available:true,features:mode==='day'?observed:period,dailyCount:observed.length,periodCount:mode==='day'?observed.length:start>coverageEnd?null:period.length,coverageEnd,partial:coverageEnd<end};
 }
 function validateStations(data){
  if(data?.schema_version!==1||data.quantity!=='pm25'||data.unit!=='ug/m3'||!validTime(data.retrieved_at_utc)||!data.stations?.length||data.stations.length>1000)throw Error('Invalid Air4Thai snapshot');
  const ids=new Set();
  for(const s of data.stations){
   if(typeof s.stationID!=='string'||ids.has(s.stationID)||!Number.isFinite(s.lat)||!Number.isFinite(s.long)||s.lat<5||s.lat>21||s.long<97||s.long>107||(s.pm25!==null&&(!Number.isFinite(s.pm25)||s.pm25<0))||(s.observed_at_utc!==null&&!validTime(s.observed_at_utc)))throw Error('Invalid Air4Thai station');ids.add(s.stationID);
  }
  return data;
 }
 function stationSamples(data,now=Date.now()){
  return (data?.stations||[]).filter(s=>Number.isFinite(s.pm25)&&validTime(s.observed_at_utc)&&Date.parse(s.observed_at_utc)<=now&&Date.parse(s.observed_at_utc)>=now-DAY).map(s=>({id:s.stationID,lon:s.long,lat:s.lat,value:s.pm25}));
 }
 function latestHourlyRows(hourly,catalogue,now=Date.now()){
  const known=new Map((catalogue?.stations||[]).map(s=>[s.stationID,s])),latest=new Map();
  if(hourly?.unit!=='ug/m3'||hourly?.quantity!=='pm25'||hourly?.averaging_hours!==1||hourly?.query_type!=='hr')return [];
  for(const f of [...(hourly.frames||[])].sort((a,b)=>Date.parse(b.valid_time_utc)-Date.parse(a.valid_time_utc))){
   const at=Date.parse(f.valid_time_utc);if(!Number.isFinite(at)||at>now||at<now-DAY)continue;
   for(const [id,value] of f.cells||[]){const s=known.get(id);if(s&&!latest.has(id)&&Number.isFinite(value)&&value>=0)latest.set(id,{...s,pm25:value,observed_at_utc:f.valid_time_utc,averaging_hours:1,period:'เฉลี่ย 1 ชม.'});}
  }
  return [...latest.values()];
 }
 function hourlyStations(hourly,catalogue,now=Date.now()){
  const known=new Map((catalogue?.stations||[]).map(s=>[s.stationID,s]));
  const frames=(hourly?.unit==='ug/m3'&&hourly?.quantity==='pm25'&&hourly?.averaging_hours===1&&hourly?.query_type==='hr'?hourly.frames:[])||[];
  for(const f of [...frames].sort((a,b)=>Date.parse(b.valid_time_utc)-Date.parse(a.valid_time_utc))){
   const at=Date.parse(f.valid_time_utc);if(!Number.isFinite(at)||at>now||at<now-DAY)continue;
   const used=new Set(),samples=[];
   for(const [id,value] of f.cells||[]){const station=known.get(id);if(!station||used.has(id)||!Number.isFinite(value)||value<0)continue;used.add(id);samples.push({id,lon:station.long,lat:station.lat,value});}
   if(samples.length>=3)return {samples,time:f.valid_time_utc};
  }
  return {samples:[],time:null};
 }
 function stationField(stations,hourly,mode,now=Date.now()){
  return mode==='hourly'?hourlyStations(hourly,stations,now):{samples:stationSamples(stations,now),time:null};
 }
 function distanceKm(a,b){const r=Math.PI/180,dlat=(b.lat-a.lat)*r,dlon=((b.lng??b.long??b.lon)-(a.lng??a.long??a.lon))*r,h=Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,h)));}
 function nearestStation(point,rows,now=Date.now()){
  return rows.filter(s=>stationSamples({stations:[s]},now).length).map(s=>({...s,distance:distanceKm(point,s)})).sort((a,b)=>a.distance-b.distance||a.stationID.localeCompare(b.stationID))[0]||null;
 }
 function declutter(rows,project,width,height,gap=8){
  const boxes=[],selected=[];
  for(const s of [...rows].filter(s=>Number.isFinite(s.pm25)).sort((a,b)=>b.pm25-a.pm25||a.stationID.localeCompare(b.stationID))){
   const p=project([s.long,s.lat]),w=Math.max(38,(Math.round(s.pm25*10)/10).toString().length*7+16),box={l:p.x-w/2,r:p.x+w/2,t:p.y-38,b:p.y-9};
   if(box.r<0||box.l>width||box.b<0||box.t>height||boxes.some(b=>box.l<b.r+gap&&box.r>b.l-gap&&box.t<b.b+gap&&box.b>b.t-gap))continue;
   boxes.push(box);selected.push(s);
  }
  return selected;
 }
 function combinedHourly(hourly,catalogue,sensors,now=Date.now()){
  const base=hourlyStations(hourly,catalogue,now);if(!base.time)return base;
  const target=Date.parse(base.time),samples=[...base.samples],used=new Set(samples.map(s=>s.id));
  for(const s of sensors?.stations||[]){
   if(used.has(s.stationID)||!stationSamples({stations:[s]},now).length)continue;
   const row=s.hourly_observations?.find(r=>Date.parse(r.period_end_utc)===target&&Date.parse(r.period_end_utc)-Date.parse(r.period_start_utc)===HOUR&&Date.parse(r.period_end_utc)<=now);
   if(!row||!Number.isFinite(row.pm25)||row.pm25<0||samples.some(p=>distanceKm(p,s)<.1))continue;
   samples.push({id:s.stationID,lon:s.long,lat:s.lat,value:row.pm25});used.add(s.stationID);
  }
  return {...base,samples,sensorCount:samples.length-base.samples.length};
 }
 function handheldLayout({width=Infinity,userAgent='',platform='',maxTouchPoints=0}={}){return width<=700||/Android|iPhone|iPad|iPod|RMWeatherAndroid/i.test(userAgent)||(platform==='MacIntel'&&maxTouchPoints>1);}
 function markerRadii(station,mobile,neighbour=false){return station?(mobile?[4,7]:[5,8]):neighbour?[1.5,4.5]:[2.5,5.5];}
 const api={thaiDay,hourStart,blockStart,halfStart,halfLabel,validate,etTimeline,initialET,fireTimeline,fireDays,stationBand,stationPollutants,estimateBand,estimateHTML,hotspotHTML,airFrame,etSamples,fireSelection,validateStations,stationSamples,hourlyStations,latestHourlyRows,stationField,distanceKm,nearestStation,declutter,combinedHourly,handheldLayout,markerRadii};
 if(typeof module!=='undefined')module.exports=api;
 if(typeof document==='undefined')return;

 const node=id=>document.getElementById(id),format=value=>bangkokTime(new Date(value).toISOString());
 const etOptions={radiusKm:120,count:8,minimum:3},stationOptions={radiusKm:200,count:8,minimum:3};
 let hourly=null,sensors=null,domain=null,domainPending=null;const stationMode='auto';let use24h=false;
 let data=null,stations=null,loadedPack='',selectedET=hourStart(),selectedFire=halfStart(Date.now()),followET=true,followFire=true,mode='day',subject='et';
 let timer=null,mirrorPending=null,stationPending=null,mirrorWarning='',stationWarning='',renderer=null,popup=null,lastMapKey='',stationMarkersVisible=true;
 const surfaceKeys={};
 const handheld=()=>handheldLayout({width:root.matchMedia?.('(max-width:700px)').matches?700:Infinity,userAgent:navigator.userAgent,platform:navigator.platform,maxTouchPoints:navigator.maxTouchPoints});
 const inspectionHTML=(point,d)=>estimateHTML(point,{...d,compact:handheld()});
 function positionStationControl(){const control=node('air-static-controls'),parent=handheld()?legendHome:node('air-clock-stack');if(control.parentElement!==parent){if(handheld())parent.append(control);else parent.prepend(control);}}

 const badgeMarkers=new Map();let badgesVisible=true;
 function renderBadges(){
  const rows=enabled.air4thai&&stationMarkersVisible&&badgesVisible?visibleStations():[];
  const el=map.gl.getContainer?.(),selected=el?declutter(rows,p=>map.gl.project(p),el.clientWidth,el.clientHeight):[],ids=new Set(selected.map(s=>s.stationID));
  for(const [id,m] of badgeMarkers)if(!ids.has(id)){m.remove();badgeMarkers.delete(id);}
  for(const s of selected){let m=badgeMarkers.get(s.stationID);if(!m){const button=document.createElement('button');button.className='air-station-callout';button.addEventListener('click',e=>{e.stopPropagation();const current=visibleStations().find(row=>row.stationID===s.stationID)||s;openPopup({lng:current.long,lat:current.lat},stationHTML(current),'station');});m=new maplibregl.Marker({element:button,anchor:'bottom',offset:[0,-9]}).setLngLat([s.long,s.lat]).addTo(map.gl);badgeMarkers.set(s.stationID,m);}
   m.setLngLat([s.long,s.lat]);const button=m.getElement();button.textContent=String(Math.round(s.pm25*10)/10);button.setAttribute('aria-label',(s.nameTH||s.stationID)+' PM2.5 '+button.textContent+' µg/m³ · '+(s.source?'เซนเซอร์ล่าสุด':s.averaging_hours===1?'เฉลี่ย 1 ชม.':'เฉลี่ย 24 ชม.'));button.title=button.getAttribute('aria-label');button.style.setProperty('--badge-colour',`rgb(${root.PM25IDW.rgba(s.pm25).slice(0,3).join(',')})`);
  }
 }
 const field=()=>use24h?stationField(stations,hourly,'auto'):combinedHourly(hourly,stations,sensors);
 const fallbackTime=()=>initialET(data);
 const extraStations=()=>sensors?.stations||[];
 const visibleStations=()=>[...(use24h?stations?.stations||[]:latestHourlyRows(hourly,stations)),...extraStations()].filter(s=>stationSamples({stations:[s]}).length);
 const active=()=>Boolean(enabled.airquality||enabled.hotspots||enabled.neighbourfires||enabled.air4thai||enabled.smoke);
 const availableSubjects=()=>[...(enabled.airquality?['et']:[]),...((enabled.hotspots||enabled.neighbourfires)?['fire']:[]),...(enabled.smoke?['smoke']:[])];
 const subjectTitle=()=>({et:'ET-PM₂.₅ · รายชั่วโมง',fire:mode==='day'?'จุดความร้อน · ทั้งวัน':'จุดความร้อน · 12 ชั่วโมง',air4thai:'Air4Thai · PM₂.₅',smoke:'ควัน PM₂.₅ · ระดับ 2 เมตร'})[subject];
 const selectedTime=()=>subject==='fire'?(mode==='day'?blockStart(thaiDay(selectedFire)):selectedFire):subject==='smoke'?root.smokeLayer?.selected()??hourStart():selectedET;
 const steps=()=>subject==='fire'?(mode==='day'?fireDays():fireTimeline()):subject==='et'?etTimeline(data):subject==='smoke'?root.smokeLayer?.times()||[]:[];
 const fireState=(neighbours=false)=>fireSelection(data,selectedFire,mode,Date.now(),neighbours);
 const legendHome=node('air-map-legend').parentElement;
 const show=on=>{if(!on||active())window.workspaceUI.setOpen('airtime',on);};
 function stop(){clearInterval(timer);timer=null;}
 function latestStationTime(){const times=(stations?.stations||[]).map(s=>Date.parse(s.observed_at_utc)).filter(Number.isFinite);return times.length?Math.max(...times):null;}
 function stateText(kind=subject){
  const text=[];
  if(kind==='smoke')return root.smokeLayer?.status()||'กำลังโหลดควัน…';
  if(kind==='et'){
   if(mirrorPending&&!data)text.push('กำลังโหลด ET-PM2.5 รายชั่วโมง…');
   else if(!airFrame(data,selectedET))text.push('ไม่มี ET-PM2.5 ณ ชั่วโมงที่เลือก');
   if(mirrorWarning)text.push(mirrorWarning);
   if(data?.warnings?.air)text.push('ET-PM2.5 ใช้ชุดเดิมตามเวลาต้นทาง');
  }else if(kind==='fire'){
   const fire=fireState(!enabled.hotspots&&enabled.neighbourfires);
   if(mirrorPending&&!data)text.push('กำลังโหลดจุดความร้อน…');
   else if(!fire.available)text.push(fire.reason==='future'?'ยังไม่มีจุดความร้อนในอนาคต':fire.reason==='not_updated'?'ต้นทางยังไม่อัปเดตถึงรอบที่เลือก':'ไม่มีจุดความร้อนของวันที่เลือก');
   if(fire.partial||fire.reason==='not_updated')text.push('ข้อมูลต้นทางถึง '+format(fire.coverageEnd));
   if(mirrorWarning)text.push(mirrorWarning);
   if(data?.warnings?.fire)text.push('ใช้จุดความร้อนชุดเดิมตามเวลาต้นทาง');
   if(enabled.neighbourfires&&data?.fire?.neighbour_warning)text.push('จุดไฟเพื่อนบ้านใช้ขอบเขตชุดสำรอง · FIRMS โดยตรงยังไม่พร้อม');
   else if(enabled.neighbourfires&&data?.fire?.neighbour_sources?.some(s=>s.status==='unavailable'))text.push('จุดไฟเพื่อนบ้าน · บางดาวเทียมยังไม่พร้อม');
  }else{
   if(stationPending&&!stations)text.push('กำลังโหลด Air4Thai…');
   else if(!stations)text.push('ข้อมูล Air4Thai ยังไม่พร้อม');
   else{text.push('Air4Thai · '+(use24h?'ค่าเฉลี่ย 24 ชั่วโมง':'รายชั่วโมงล่าสุดไม่เกิน 24 ชม.')+' · IDW จาก '+field().samples.length+' สถานี'+(!use24h&&field().time?' · '+format(Date.parse(field().time)):''));if(!use24h&&!field().time)text.push('รายชั่วโมงยังไม่พร้อม · ใช้ ET สำรองตามพื้นที่');text.push('ใช้ ET รายชั่วโมงสำรองเมื่อสถานีไม่พอหรือข้อมูลเก่า');}

   if(stationWarning||stations?.warning)text.push('โหลด Air4Thai รอบใหม่ไม่สำเร็จ · คงเวลาตรวจวัดเดิม');
   if(stations&&!domain&&!data?.air?.grid)text.push('ขอบเขต IDW ยังไม่พร้อม · แสดงเฉพาะสถานี');
  }
  return text.join(' · ');
 }
 function detailHTML(key='airquality'){
  if(key==='smoke')return root.smokeLayer?.detailHTML()||'<p>กำลังโหลดควันระดับ 2 เมตร…</p>';
  if(key==='air4thai'){
   const rows=visibleStations().filter(s=>!s.source);
   return `<div class="air-detail"><p class="eyebrow">AIR4THAI / กรมควบคุมมลพิษ</p><h3>Air4Thai · PM₂.₅</h3><p>สถานีตรวจวัดและค่าประมาณ IDW ระหว่างสถานี · µg/m³</p><p>${esc(stations?'ค่าล่าสุดไม่เกิน 24 ชม. · '+number(rows.length,0)+' สถานี':'กำลังโหลดข้อมูล…')}</p><p class="muted">${esc(stateText('air4thai'))}</p><a href="https://air4thai.pcd.go.th/" target="_blank" rel="noopener">เปิด Air4Thai</a><div class="air-station-list">${rows.map(s=>`<button class="air-station-row" data-air4thai-station="${esc(s.stationID)}"><strong>${esc(s.nameTH||s.stationID)}</strong><span>${s.pm25==null?'ไม่มีค่า PM2.5':number(s.pm25,1)+' µg/m³'} · ${esc(s.observed_at_utc?bangkokTime(s.observed_at_utc):'ไม่ทราบเวลา')} · ${esc(s.period||'เฉลี่ย 24 ชม.')}</span></button>`).join('')}</div></div>`;
  }
  const fire=fireState(key==='neighbourfires'),m=data?.air?.metadata,frame=airFrame(data,selectedET),isFire=['hotspots','neighbourfires'].includes(key);
  return `<div class="air-detail"><p class="eyebrow">${isFire?'NASA FIRMS':'ET-PM2.5 / EXTRA TREES'}</p><h3>${isFire?(key==='neighbourfires'?'จุดความร้อนประเทศเพื่อนบ้าน':'จุดความร้อนรายวัน'):'คุณภาพอากาศ ET-PM₂.₅'}</h3><p>${esc(isFire?thaiDay(selectedFire)+(mode==='day'?' · ทั้งวัน': ' · '+halfLabel(selectedFire)):format(selectedET))}</p><p>${isFire?fire.available?`ตรวจพบทั้งวัน ${number(fire.dailyCount,0)} จุด · รอบที่เลือก ${fire.periodCount==null?'ยังไม่มีข้อมูล':number(fire.periodCount,0)+' จุด'}`:'ไม่มีข้อมูลวันที่เลือก':frame?`IDW จาก ${number(frame.cells.length,0)} ตำแหน่งต้นทาง · µg/m³`:'ไม่มี ET-PM2.5 ณ ชั่วโมงที่เลือก'}</p><button type="button" class="popup-button" data-open-air-timeline="${isFire?'fire':'et'}">${isFire?'เลือกวัน / รอบ 12 ชั่วโมง':'เลือกเวลารายชั่วโมง'}</button><p class="muted">${esc(stateText(isFire?'fire':'et'))}</p><details><summary>ที่มาข้อมูล</summary><p>ET-PM₂.₅ จาก CAMS AOD550 ผ่าน Extra Trees ของระบบควนเคร็ง เป็นค่าประมาณจากแบบจำลอง${m?.experimental_transfer?' · ชุดทดลองการประยุกต์ ET ของต้นทาง':''} · IDW ใช้ปรับการแสดงผลเชิงพื้นที่</p><p>ET อัปเดตต้นทาง ${esc(m?.retrieved_at_utc?bangkokTime(m.retrieved_at_utc):'—')}</p><p>จุดความร้อน NASA FIRMS · MODIS / NOAA-20 / NOAA-21 แสดงเวลาตรวจพบจริง</p><a href="https://rachane16.github.io/kuan-kreng-monitoring-platform/" target="_blank" rel="noopener">เปิดระบบต้นทาง</a></details></div>`;
 }
 function setOptions(id,options){const target=node(id);if(target.innerHTML!==options)target.innerHTML=options;}
 function placeLegend(){
  const legend=node('air-map-legend');legend.classList.toggle('air-legend-below',false);
  if(legend.parentElement!==legendHome)legendHome.append(legend);positionStationControl();
 }
 function syncUI(){
  const on=active(),subjects=availableSubjects(),hasClock=subjects.length>0;if(!subjects.includes(subject))subject=subjects[0]||'air4thai';
  const open=Boolean(window.workspaceUI?.isOpen('airtime'));
  if(!on||document.hidden)stop();if((!on||!hasClock)&&open){show(false);return;}
  const time=selectedTime(),times=steps(),index=times.indexOf(time),isStation=subject==='air4thai';
  node('air-clock-stack').hidden=!on||open;node('air-clock-chip').hidden=!hasClock||open;
  node('air-static-controls').hidden=handheld()||!enabled.air4thai||open;node('air4thai-24h').checked=use24h;node('air4thai-24h').disabled=!enabled.air4thai;
  for(const id of ['air4thai-stations-show','air4thai-map-stations']){node(id).checked=stationMarkersVisible;node(id).disabled=!enabled.air4thai;}
  for(const id of ['smoke-paths-show','smoke-timeline-paths']){node(id).checked=Boolean(root.smokeLayer?.pathsVisible());node(id).disabled=!enabled.smoke;}
  node('air-smoke-controls').hidden=subject!=='smoke';
  const count=['airquality','air4thai'].filter(k=>enabled[k]).length;node('air-quality-active-count').textContent=String(count);node('air-quality-active-count').hidden=!count;const fireCount=['hotspots','neighbourfires','smoke'].filter(k=>enabled[k]).length;node('fire-active-count').textContent=String(fireCount);node('fire-active-count').hidden=!fireCount;
  node('air-timeline-toggle').setAttribute('aria-expanded',String(open));
  node('air-clock-source').textContent=subjectTitle();
  const latest=latestStationTime();
  const stamp=isStation?(latest?format(latest):'ข้อมูลล่าสุด'):subject==='fire'&&mode==='day'?thaiDay(selectedFire):format(time);
  node('air-clock-time').textContent=stamp;node('air-timeline-title').textContent=subjectTitle();node('air-selected-time').textContent=stamp;
  node('air-period-label').textContent=isStation?'ค่าล่าสุดตามสถานี':subject==='smoke'?'รอบควัน '+(root.smokeLayer?.frame()?'+'+root.smokeLayer.frame().forecast_hour+' ชม.':'กำลังโหลด')+' · เวลาไทย':subject==='fire'?(mode==='day'?'ทั้งวัน · 00:00–'+(thaiDay(time)===thaiDay(Date.now())?'ตอนนี้':'24:00'):'รอบ '+halfLabel(time)):'รายชั่วโมง · ย้อนหลัง 24 ชม. และพยากรณ์ตามต้นทาง';
  setOptions('air-time-source',subjects.map(s=>`<option value="${s}">${{et:'ET-PM2.5 · 1 ชม.',fire:mode==='day'?'จุดความร้อน · ทั้งวัน':'จุดความร้อน · 12 ชม.',smoke:'ควัน PM2.5 · 2 เมตร'}[s]}</option>`).join(''));
  node('air-time-source').value=subject;node('air-time-source-row').hidden=subjects.length<2;
  node('air-date-row').hidden=isStation;node('air-slider').hidden=isStation;node('air-fire-mode-row').hidden=subject!=='fire';node('air-hour-row').hidden=subject==='fire'||isStation;
  const hours=subject==='fire'?[0,12]:Array.from({length:24},(_,i)=>i);
  setOptions('air-hour',hours.map(h=>`<option value="${h}"${(subject==='et'||subject==='smoke')&&times.length&&!times.includes(blockStart(thaiDay(time),h))?' disabled':''}>${subject==='fire'?halfLabel(blockStart(thaiDay(time),h)):String(h).padStart(2,'0')+':00'}</option>`).join(''));
  node('air-day').value=thaiDay(time);node('air-hour').value=String(localHour(time));node('air-fire-mode').value=mode==='day'?'day':localHour(selectedFire)<12?'am':'pm';
  node('air-hour').setAttribute('aria-label',subject==='smoke'?'ชั่วโมงควัน PM2.5':'ชั่วโมง ET-PM2.5');
  if(times.length){node('air-day').min=thaiDay(times[0]);node('air-day').max=thaiDay(times.at(-1));}
  node('air-slider').max=Math.max(0,times.length-1);node('air-slider').value=Math.max(0,index);node('air-slider').disabled=!times.length;
  node('air-slider').setAttribute('aria-valuetext',stamp);node('air-slider').setAttribute('aria-label',subject==='fire'?(mode==='day'?'แถบเวลาจุดความร้อนรายวัน':'แถบเวลาจุดความร้อนทีละ 12 ชั่วโมง'):subject==='smoke'?'แถบเวลาควัน PM2.5 ทีละ 1 ชั่วโมง':'แถบเวลา ET-PM2.5 ทีละ 1 ชั่วโมง');
  for(const id of ['air-play','air-chip-play']){node(id).disabled=!times.length;node(id).textContent=timer?'Ⅱ':'▶';node(id).setAttribute('aria-label',timer?'หยุดรอบคุณภาพอากาศ':'เล่นรอบคุณภาพอากาศ');}
  for(const id of ['air-prev','air-chip-prev'])node(id).disabled=!times.length||index<=0;
  for(const id of ['air-next','air-chip-next'])node(id).disabled=!times.length||index>=times.length-1;
  const status=stateText();node('air-status').textContent=status;node('air-status').hidden=!status;
  const fire=fireState(!enabled.hotspots&&enabled.neighbourfires);node('air-counts').textContent=subject==='fire'&&fire.dailyCount!=null?`ตรวจพบทั้งวัน ${number(fire.dailyCount,0)} จุด · รอบนี้ ${fire.periodCount==null?'ยังไม่มีข้อมูล':number(fire.periodCount,0)+' จุด'}`:'';
  node('air-time-help').textContent=isStation?'จุดสถานีเป็นค่ารายงานจริง · พื้นสีเป็นค่าประมาณ IDW':subject==='smoke'?(root.smokeLayer?.pathsVisible()?'เส้นและลูกศรแสดงทิศทางควันตัวแทน':'แสดงกลุ่มควัน · เปิดเส้นทิศทางควันเพิ่มได้'):subject==='fire'?'ย้อนหลัง 5 วันรวมวันนี้ · เริ่มต้นแสดงทั้งวัน':'IDW จากค่า ET รายชั่วโมง · เวลาเริ่มต้นใกล้ปัจจุบัน';
  node('fire-menu-status').textContent=enabled.smoke?stateText('smoke'):(enabled.hotspots||enabled.neighbourfires)?stateText('fire'):'เลือกจุดความร้อนหรือควันเพื่อแสดงบนแผนที่';node('air-menu-status').textContent=!(enabled.airquality||enabled.air4thai)?'เลือกชุดข้อมูลคุณภาพอากาศเพื่อแสดงบนแผนที่':enabled.air4thai?stateText('air4thai'):enabled.smoke?stateText('smoke'):stateText(enabled.airquality?'et':'fire');
  const legend=node('air-map-legend');legend.hidden=!on;
  document.documentElement?.classList.toggle('air-handheld',handheld());
 const pm=enabled.air4thai?`Air4Thai · IDW · ${use24h?'ค่าเฉลี่ย 24 ชม.':field().time?'รายชั่วโมง · '+format(Date.parse(field().time)):'รายชั่วโมงยังไม่พร้อม'} · ET สำรองเมื่อสถานีไม่พอ`:enabled.airquality?`ET-PM₂.₅ · IDW · ${esc(format(selectedET))}${airFrame(data,selectedET)?'':' · ไม่มีข้อมูล'}`:'';
  legend.innerHTML=(pm?`<div class="air-legend-heading">${pm} · µg/m³</div><div class="air-colour-scale air-idw-scale map-gradient-scale"><span>0</span><span>15</span><span>25</span><span>37.5</span><span>≥75</span></div>`:'')+(enabled.hotspots?`<div class="air-fire-legend"><i></i>จุดความร้อน · ${thaiDay(selectedFire)} · ${mode==='day'?'ทั้งวัน':halfLabel(selectedFire)} · ${fire.available?number(fire.features.length,0)+' จุด':'ไม่มีข้อมูล'}</div>`:'')+(enabled.neighbourfires?`<div class="air-fire-legend"><i></i>จุดความร้อนประเทศเพื่อนบ้าน · ${thaiDay(selectedFire)} · ${fireState(true).available?number(fireState(true).features.length,0)+' จุด':'ไม่มีข้อมูล'}</div>`:'');
  if(enabled.smoke)legend.innerHTML+=`<div class="air-legend-heading smoke-legend-heading">ควัน PM₂.₅ · 2 เมตร · µg/m³ · ${esc(format(root.smokeLayer?.selected()??hourStart()))}</div><div class="air-colour-scale map-gradient-scale">${(root.smokeLayer?.colours||[]).map((c,i)=>`<span style="--air-colour:${c}">${['1–5','5–15','15–25','25–37.5','37.5–75','≥75'][i]}</span>`).join('')}</div><div class="smoke-legend-note">${root.smokeLayer?.pathsVisible()?'➤ เส้นทางควันตัวแทน':'แบบจำลอง GFAS / GFS · กลุ่มควัน'}</div>`;
  placeLegend();
 }
 function setSurface(id,samples,options,key,before,exclude=null){
  const gl=map.gl;
  if(!renderer||!samples.length){if(gl.getLayer(id))gl.setLayoutProperty(id,'visibility','none');surfaceKeys[id]='';return;}
  if(surfaceKeys[id]!==key||!gl.getSource(id)){
   const image=renderer.image(samples,options,exclude);if(!image)return;
   if(gl.getSource(id))gl.getSource(id).updateImage(image);
   else{gl.addSource(id,{type:'image',...image});gl.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':.7,'raster-fade-duration':0,'raster-resampling':'linear'}},before);}
   surfaceKeys[id]=key;
  }
  gl.setLayoutProperty(id,'visibility','visible');
 }
 function renderMap(force=false){
  if(!map.ready)return;
  renderBadges();
  const gl=map.gl,ids=['rm-et-idw','rm-air4thai-idw','rm-air4thai-points','rm-air-hotspots-point','rm-air-neighbour-hotspots-point'];
  if(!active()){for(const id of ids)if(gl.getLayer(id))gl.setLayoutProperty(id,'visibility','none');lastMapKey='';popup?.remove();return;}
  const key=[loadedPack,stations?.retrieved_at_utc,selectedET,selectedFire,mode,enabled.airquality,enabled.air4thai,enabled.hotspots,enabled.neighbourfires,stationMode,hourly?.retrieved_at_utc,sensors?.retrieved_at_utc,stationMarkersVisible,handheld(),use24h,Math.floor(Date.now()/60000)].join('|');
  if(!force&&key===lastMapKey)return;lastMapKey=key;
  if(!renderer&&(domain||data?.air?.grid))renderer=root.PM25IDW.createRenderer(domain||data.air.grid);
  const before=gl.getStyle().layers.find(layer=>layer.type==='symbol'||layer.id.startsWith('rm-')&&!layer.id.startsWith('rm-base-')&&!layer.id.startsWith('rm-rain-')&&!ids.includes(layer.id))?.id;
  setSurface('rm-et-idw',enabled.air4thai&&stationMode!=='hourly'?etSamples(data,fallbackTime()):enabled.airquality?etSamples(data,selectedET):[],etOptions,loadedPack+'|'+(enabled.air4thai?fallbackTime():selectedET)+'|'+stationMode+'|'+stations?.retrieved_at_utc+'|'+hourly?.retrieved_at_utc+'|'+sensors?.retrieved_at_utc+'|'+use24h+'|'+Math.floor(Date.now()/60000),before,enabled.air4thai&&stationMode==='auto'?{samples:field().samples,options:stationOptions}:null);
  setSurface('rm-air4thai-idw',enabled.air4thai&&stationMode!=='et'?field().samples:[],stationOptions,stations?.retrieved_at_utc+'|'+hourly?.retrieved_at_utc+'|'+sensors?.retrieved_at_utc+'|'+stationMode+'|'+use24h+'|'+Math.floor(Date.now()/60000),before);
  const points={type:'FeatureCollection',features:enabled.air4thai&&stationMarkersVisible?visibleStations().map(s=>({type:'Feature',geometry:{type:'Point',coordinates:[s.long,s.lat]},properties:{id:s.stationID,value:s.pm25,colour:`rgb(${root.PM25IDW.rgba(s.pm25).slice(0,3).join(',')})`}})):[]};
  const fire={type:'FeatureCollection',features:enabled.hotspots?fireState().features:[]};
  for(const [id,collection,on] of [['rm-air4thai-points',points,enabled.air4thai&&stationMarkersVisible],['rm-air-hotspots-point',fire,enabled.hotspots],['rm-air-neighbour-hotspots-point',{type:'FeatureCollection',features:enabled.neighbourfires?fireState(true).features:[]},enabled.neighbourfires]]){
   if(gl.getSource(id))gl.getSource(id).setData(collection);
   else if(on){gl.addSource(id,{type:'geojson',data:collection});gl.addLayer({id,type:'circle',source:id,paint:{'circle-radius':['interpolate',['linear'],['zoom'],4,markerRadii(id.includes('air4thai'),handheld(),id.includes('neighbour'))[0],10,markerRadii(id.includes('air4thai'),handheld(),id.includes('neighbour'))[1]],'circle-color':id.includes('air4thai')?['get','colour']:'#e46b31','circle-opacity':.95,'circle-stroke-color':id.includes('air4thai')?'#234e40':'#fff8ed','circle-stroke-width':id.includes('neighbour')?.8:1.2}});}
   if(gl.getLayer(id)){gl.setPaintProperty(id,'circle-radius',['interpolate',['linear'],['zoom'],4,markerRadii(id.includes('air4thai'),handheld(),id.includes('neighbour'))[0],10,markerRadii(id.includes('air4thai'),handheld(),id.includes('neighbour'))[1]]);gl.setLayoutProperty(id,'visibility',on?'visible':'none');}
  }
 }
 function render(){
  const et=etTimeline(data),fire=fireTimeline();
  selectedET=followET||!et.length?initialET(data):Math.max(et[0],Math.min(et.at(-1),selectedET));
  selectedFire=followFire?halfStart(Date.now()):Math.max(fire[0],Math.min(fire.at(-1),selectedFire));
  syncUI();renderMap();window.syncPlaybackDock?.();if(['airquality','hotspots','neighbourfires','air4thai','smoke'].includes(view))renderResults();
 }
 function select(value,round=true){
  if(!Number.isFinite(value))return;stop();
  if(subject==='fire'){const times=fireTimeline();selectedFire=Math.max(times[0],Math.min(times.at(-1),mode==='day'?blockStart(thaiDay(value)):halfStart(value)));followFire=false;}
  else if(subject==='smoke'){root.smokeLayer?.select(value);}
  else if(subject==='et'){const times=etTimeline(data);if(times.length){selectedET=Math.max(times[0],Math.min(times.at(-1),hourStart(value)));followET=false;}}
  popup?.remove();render();
 }
 function step(direction){const times=steps(),i=times.indexOf(selectedTime());if(times.length)select(times[Math.max(0,Math.min(times.length-1,i+direction))]);}
 function togglePlay(){
  if(timer){stop();syncUI();return;}const times=steps();if(!times.length)return;
  if(subject==='fire')followFire=false;else followET=false;
  timer=setInterval(()=>{if(subject==='smoke'&&root.smokeLayer?.busy())return;const times=steps(),next=times[(Math.max(0,times.indexOf(selectedTime()))+1)%times.length];if(subject==='fire')selectedFire=next;else if(subject==='smoke')root.smokeLayer?.select(next);else selectedET=next;popup?.remove();render();},1400);render();
 }
 async function getJSON(url,pack=false){
  const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Air HTTP '+response.status);
  if(!pack)return response.json();
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>4*1024*1024)throw Error('Air payload budget');
  return bytes[0]===31&&bytes[1]===139?new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
 }
 function loadMirror(){
  if(mirrorPending)return mirrorPending;
  mirrorPending=(async()=>{
   try{
    const index=await getJSON('data/live/air-quality.json?t='+Date.now());
    if(index.schema_version!==2||!/^data\/live\/air-quality\/snapshot-[a-f0-9]{20}\.json\.gz$/.test(index.pack))throw Error('Invalid hourly ET/fire pointer');
    if(index.pack!==loadedPack){data=validate(await getJSON(index.pack,true));loadedPack=index.pack;renderer=null;Object.keys(surfaceKeys).forEach(k=>delete surfaceKeys[k]);}
    if(followET)selectedET=initialET(data);if(followFire)selectedFire=halfStart(Date.now());mirrorWarning='';
   }catch(error){mirrorWarning='โหลดชุดใหม่ไม่สำเร็จ · คงข้อมูลเดิมตามเวลาต้นทาง';}
   finally{mirrorPending=null;render();root.dispatchEvent?.(new Event('rm-et-pm25-change'));}
  })();return mirrorPending;
 }
 function loadStations(){
  if(stationPending)return stationPending;
  stationPending=(async()=>{try{stations=validateStations(await getJSON('data/live/air4thai.json?t='+Date.now()));stationWarning='';await Promise.allSettled([getJSON('data/live/air4thai-hourly.json?t='+Date.now()).then(d=>{hourly=d;}),getJSON('data/live/air-sensors.json?t='+Date.now()).then(d=>{sensors=validateStations(d);})]);}catch(error){stationWarning='source_unavailable';}finally{stationPending=null;render();root.dispatchEvent?.(new Event('rm-air4thai-change'));}})();return stationPending;
 }
 function loadDomain(){if(domain)return Promise.resolve();if(domainPending)return domainPending;domainPending=getJSON('data/air-idw-domain.geojson').then(d=>{if(d?.type==='FeatureCollection'&&d.features?.length){domain=d;renderer=null;lastMapKey='';render();}}).catch(()=>{}).finally(()=>domainPending=null);return domainPending;}
 function refresh(){if(!active())return Promise.resolve();const jobs=[];if(enabled.air4thai)jobs.push(loadDomain());if(enabled.airquality||enabled.hotspots||enabled.neighbourfires||enabled.air4thai)jobs.push(loadMirror());if(enabled.air4thai)jobs.push(loadStations());if(enabled.smoke)jobs.push(root.smokeLayer?.refresh());syncUI();return Promise.allSettled(jobs);}
 function stationHTML(s){
  if(s.source){const band=estimateBand(s.pm25),metrics=s.hourly_metrics||{},fields=[['pm10','PM₁₀','µg/m³'],['temperature','อุณหภูมิ','°C'],['humidity','ความชื้น','%']];
   return `<article class="air-station-card" style="--station-colour:${band.colour}"><header><svg><use href="#i-pin"/></svg><div><h3>${esc(s.nameTH||s.stationID)}</h3><p>LCS PSU CALLAB</p></div></header><div class="air-station-time">${esc(bangkokTime(s.observed_at_utc))} · ไทย</div><div class="air-station-hero"><img src="${band.image}" alt="ภาพประกอบช่วงความเข้มข้น PM2.5" width="100" height="110"></div><div class="air-station-badge">ระดับความเข้มข้นโดยประมาณ</div><div class="air-station-value">${number(s.pm25,1)}<small>µg/m³</small></div><p class="air-sensor-period">${stationSamples({stations:[s]}).length?'':'ข้อมูลเก่า · ไม่ใช้ใน IDW · '}${esc(s.period)} · ภาพประกอบไม่ใช่ AQI ทางการ</p><div class="air-station-pollutants">${fields.map(([k,label,unit])=>{const value=metrics[k]??s.metrics?.[k];return `<div><span>${label}</span><strong>${Number.isFinite(value)?number(value,1):'—'} <small>${unit}</small></strong></div>`;}).join('')}</div>${metrics.period_start_utc?`<div class="air-station-time">ค่าเพิ่มเติมเฉลี่ยช่วง ${esc(bangkokTime(metrics.period_start_utc))}–${esc(bangkokTime(metrics.period_end_utc))}</div>`:''}<div class="air-station-coordinates">${s.lat.toFixed(5)}, ${s.long.toFixed(5)}</div><footer>LCS PSU CALLAB · ${esc(s.provider||'PSU AirThai')}</footer></article>`;
  }
  const isHourly=s.averaging_hours===1,band=isHourly?estimateBand(s.pm25):stationBand(s),date=s.observed_at_utc?new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(s.observed_at_utc)):'ไม่ทราบเวลา';
  const fresh=stationSamples({stations:[s]}).length>0,rawAQI=isHourly?null:s.AQILast?.PM25?.aqi,aqi=rawAQI==null||rawAQI===''?NaN:Number(rawAQI);
  return `<article class="air-station-card" style="--station-colour:${band.colour}"><header><svg><use href="#i-pin"/></svg><div><h3>${esc(s.nameTH||s.stationID)}</h3><p>${esc(s.areaTH)}</p></div></header><div class="air-station-time">รายงาน ${esc(date)} <span>(UTC+7)</span></div><div class="air-station-coordinates">${s.lat.toFixed(5)}, ${s.long.toFixed(5)} · ${esc(s.stationID)}</div><div class="air-station-hero">${band.image?`<img src="${band.image}" alt="สัญลักษณ์ PM2.5 ระดับ${esc(band.label)}" width="100" height="110">`:'<div class="air-station-no-data">—</div>'}</div><div class="air-station-badge">PM₂.₅ · ${isHourly?'ระดับความเข้มข้นโดยประมาณ':esc(band.label)}</div><div class="air-station-value">${s.pm25==null?'—':number(s.pm25,1)}<small>µg/m³ · ${isHourly?'เฉลี่ย 1 ชม.':'เฉลี่ย 24 ชม.'}</small></div><div class="air-station-metrics"><div><span>AQI · PM₂.₅</span><strong>${Number.isFinite(aqi)&&aqi>=0?number(aqi,0):'—'}</strong></div><div><span>ข้อมูลสถานี</span><strong>${fresh?'ล่าสุด':s.observed_at_utc?'ข้อมูลเก่า':'ไม่ทราบเวลา'}</strong></div></div>${!isHourly&&stationPollutants(s).length?`<section class="air-station-pollutants" aria-label="มลพิษอื่นและ AQI รวม">${stationPollutants(s).map(p=>`<div><span>${p.label}</span><strong>${esc(p.reported)} <small>${p.unit}</small></strong>${p.param?`<small>มลพิษหลัก ${esc(p.param)}</small>`:''}</div>`).join('')}</section>`:''}<footer>Air4Thai · กรมควบคุมมลพิษ</footer></article>`;
 }
 function openPopup(point,html,kind='',zoom=null){
  popup?.remove();const station=kind==='station',compact=kind==='estimate'&&handheld(),modern=station||['estimate','fire','smoke'].includes(kind);
  popup=new maplibregl.Popup({closeButton:true,closeOnClick:true,maxWidth:station?'280px':'285px',className:station?'air-station-popup':compact?'air-data-popup air-area-compact-popup':modern?'air-data-popup':'',...(compact?{anchor:'center',offset:0}:modern?{anchor:'bottom',offset:10}:{})}).setLngLat([point.lng,point.lat]).setHTML(html).addTo(map.gl);
  if(compact){map.gl.easeTo({center:[point.lng,point.lat],zoom:zoom??map.gl.getZoom(),offset:[0,-20],duration:280});return;}
  if(modern){
   const container=map.gl.getContainer(),viewHeight=container.clientHeight,dock=node('bottom-map-actions');let footer=160;
   if(!station&&dock?.offsetHeight){const top=dock.getBoundingClientRect().top-container.getBoundingClientRect().top;if(top>120){footer=Math.max(footer,viewHeight-top+12);popup.getElement().querySelector('.maplibregl-popup-content').style.maxHeight=Math.max(120,Math.min(410,top-32))+'px';}}
   const height=popup.getElement().offsetHeight;footer=Math.min(footer,Math.max(12,viewHeight-height-20));const targetY=Math.max(height+12,Math.min(viewHeight-footer,viewHeight/2+height/2));map.gl.easeTo({center:[point.lng,point.lat],zoom:zoom??map.gl.getZoom(),offset:[0,targetY-viewHeight/2],duration:280});
  }
 }
 const originalClick=map.onMapClick;
 map.onMapClick=point=>{
  if(active()&&map.ready){
   const layers=['rm-air4thai-points','rm-air-hotspots-point','rm-air-neighbour-hotspots-point'].filter(id=>map.gl.getLayer(id)&&map.gl.getLayoutProperty(id,'visibility')!=='none'),p=map.gl.project([point.lng,point.lat]);
   const hits=layers.length?map.gl.queryRenderedFeatures([[p.x-5,p.y-5],[p.x+5,p.y+5]],{layers}):[];
   const f=hits.find(h=>h.layer.id==='rm-air4thai-points')||hits[0];
   if(f){const p=f.properties;
    if(f.layer.id==='rm-air4thai-points'){const s=visibleStations().find(s=>s.stationID===p.id);if(s){openPopup(point,stationHTML(s),'station');return;}}
    else{openPopup(point,hotspotHTML(point,p),'fire');return;}
   }
   const smoke=root.smokeLayer?.inspect(point);if(smoke){openPopup(point,`<article class="air-reading-card">${smoke}</article>`,'smoke');return;}
   if(renderer?.contains(point.lng,point.lat)&&(enabled.airquality||enabled.air4thai)){
    let samples=enabled.air4thai&&stationMode!=='et'?field().samples:etSamples(data,enabled.air4thai?fallbackTime():selectedET),options=enabled.air4thai&&stationMode!=='et'?stationOptions:etOptions;
    let value=root.PM25IDW.idw(samples,point.lng,point.lat,options),source=enabled.air4thai&&stationMode!=='et'?'Air4Thai':'ET';
    if(value===null&&enabled.air4thai&&stationMode==='auto'){samples=etSamples(data,fallbackTime());options=etOptions;value=root.PM25IDW.idw(samples,point.lng,point.lat,options);source='ET';}
    if(value!==null){const count=root.PM25IDW.neighbours(samples,point.lng,point.lat,options).length;openPopup(point,inspectionHTML(point,{source,value,count,nearest:nearestStation(point,visibleStations()),period:source==='ET'?'แบบจำลองรายชั่วโมง · สำรองเมื่อสถานีไม่พอ':use24h?'เฉลี่ย 24 ชม.':'เฉลี่ย 1 ชม.',time:source==='ET'?new Date(enabled.air4thai?fallbackTime():selectedET).toISOString():field().time,timeText:source==='Air4Thai'&&use24h?'ล่าสุดตามเวลารายสถานี':null}),'estimate');return;}

   }
  }
  originalClick?.(point);
 };
 map.gl.on('moveend',renderBadges);map.gl.on('zoomend',renderBadges);
 map.gl.on('style.load',()=>{lastMapKey='';Object.keys(surfaceKeys).forEach(k=>delete surfaceKeys[k]);renderMap(true);});
 node('air4thai-24h').addEventListener('change',event=>{use24h=event.target.checked;popup?.remove();lastMapKey='';Object.keys(surfaceKeys).forEach(k=>delete surfaceKeys[k]);render();});
 node('air-timeline-toggle').addEventListener('click',()=>show(!window.workspaceUI.isOpen('airtime')));
 node('air-timeline-close').addEventListener('click',()=>show(false));
 node('air-time-source').addEventListener('change',event=>{stop();subject=event.target.value;render();});
 node('air-day').addEventListener('change',event=>select(blockStart(event.target.value,localHour(selectedTime())),false));
 node('air-hour').addEventListener('change',event=>select(blockStart(thaiDay(selectedTime()),Number(event.target.value))));
 node('air-fire-mode').addEventListener('change',event=>{stop();const choice=event.target.value;mode=choice==='day'?'day':'half-day';selectedFire=blockStart(thaiDay(selectedFire),choice==='pm'?12:0);followFire=false;render();});
 for(const id of ['air4thai-stations-show','air4thai-map-stations'])node(id).addEventListener('change',event=>{stationMarkersVisible=event.target.checked;popup?.remove();syncUI();renderMap(true);});
 for(const id of ['smoke-paths-show','smoke-timeline-paths'])node(id).addEventListener('change',event=>{popup?.remove();root.smokeLayer?.setPathsVisible(event.target.checked);});
 node('air-slider').addEventListener('input',event=>select(steps()[Number(event.target.value)]));
 for(const id of ['air-prev','air-chip-prev'])node(id).addEventListener('click',()=>step(-1));
 for(const id of ['air-next','air-chip-next'])node(id).addEventListener('click',()=>step(1));
 for(const id of ['air-play','air-chip-play'])node(id).addEventListener('click',togglePlay);
 function reset(){stop();selectedET=initialET(data);selectedFire=halfStart(Date.now());followET=true;followFire=true;mode='day';render();}
 node('air-now').addEventListener('click',()=>{if(subject==='smoke')root.smokeLayer?.now();else reset();refresh();});node('reset-layers').addEventListener('click',()=>{stationMarkersVisible=true;reset();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();syncUI();}});
 document.addEventListener('click',event=>{
  const timeline=event.target.closest('[data-open-air-timeline]');if(timeline){stop();subject=timeline.dataset.openAirTimeline;const layer={et:'airquality',fire:'hotspots',smoke:'smoke'}[subject];if(layer&&!enabled[layer])setEnabled(layer,true);show(true);render();}
  const station=event.target.closest('[data-air4thai-station]');if(station){const s=visibleStations().find(s=>s.stationID===station.dataset.air4thaiStation);if(s)openPopup({lng:s.long,lat:s.lat},stationHTML(s),'station',11);}
 });
 root.addEventListener('resize',()=>{syncUI();renderMap(true);});
 root.addEventListener('rm-smoke-change',render);
 root.airQuality={handheld,showEstimate(point,d){const p={lng:point.lng??point.lon,lat:point.lat};openPopup(p,inspectionHTML(p,{...d,nearest:nearestStation(p,visibleStations())}),'estimate');},active,refresh,syncUI,detailHTML,loadMirror,modelData:()=>data,modelWarning:()=>mirrorWarning,etSamples,estimateBand,loadStations,stationData:()=>stations,stationBand,stationPollutants,stationWarning:()=>stationWarning,layerChanged(name,on,wasOn=false){
  popup?.remove();
  if(on&&!wasOn&&name==='airquality'){followET=true;selectedET=initialET(data);subject='et';}
  if(on&&!wasOn&&['hotspots','neighbourfires'].includes(name)){followFire=true;selectedFire=halfStart(Date.now());mode='day';if(!enabled.airquality)subject='fire';}
  if(on&&!wasOn&&name==='air4thai'){stationMarkersVisible=true;subject=availableSubjects()[0]||'air4thai';}
  if(name==='smoke'){if(on)subject='smoke';root.smokeLayer?.layerChanged(on,wasOn);}
  render();if(active())refresh();
 }};
 syncUI();
})(typeof window!=='undefined'?window:globalThis);
