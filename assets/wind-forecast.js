/* Native hourly GFS contract and row orientation adapted from Kuan Kreng's
   web/wind.js. RMWeather keeps its existing MapLibre particle renderer. */
(function(root){
 'use strict';
 const HOUR=3600000;
 function validate(data){
  if(data?.schema_version!==2||data.dataset_id!=='noaa_gfs_10m_wind'||data.native_resolution_degrees!==.25||data.height_m!==10||data.unit!=='m/s'||data.row_order!=='south_to_north'||data.column_order!=='west_to_east'||data.flattening!=='row_major')throw Error('Invalid GFS 10m contract');
  const ys=data.latitudes,xs=data.longitudes;
  if(!Array.isArray(ys)||!Array.isArray(xs)||ys.length!==65||xs.length!==37||ys.some((v,i)=>v!==5+i*.25)||xs.some((v,i)=>v!==97+i*.25))throw Error('Invalid GFS coverage');
  const run=Date.parse(data.model_run_time),start=Date.parse(data.window_start_utc);
  if(!Number.isFinite(run)||!Number.isFinite(start)||start%HOUR||run%HOUR||start<run||start-run>24*HOUR||Date.parse(data.window_end_utc)!==start+72*HOUR||data.frames?.length!==73)throw Error('Incomplete GFS 72h window');
  data.frames.forEach((f,i)=>{
   if(f.model_run_time!==data.model_run_time||!Number.isInteger(f.forecast_hour)||f.forecast_hour!==(start-run)/HOUR+i||Date.parse(f.valid_time)!==start+i*HOUR)throw Error('Mixed GFS model runs or missing hour');
   if(![f.u,f.v].every(a=>Array.isArray(a)&&a.length===xs.length*ys.length&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<150)))throw Error('Invalid GFS U/V arrays');
  });
  return data;
 }
 function frameAt(data,stamp){return data?.frames.find(f=>Date.parse(f.valid_time)===Date.parse(stamp))||null;}
 function windOnly({enabled={},rainVisibility={},model=false,weatherMap=false,experimental=false}={}){
  return Boolean(enabled.wind)&&!Object.entries(enabled).some(([key,on])=>key!=='wind'&&key!=='radar'&&on)&&!Object.values(rainVisibility).some(Boolean)&&!model&&!weatherMap&&!experimental;
 }
 function recordsFor(data,frame){
  if(!frame)return null;
  const nx=data.longitudes.length,ny=data.latitudes.length;
  const flip=values=>{const out=[];for(let row=ny-1;row>=0;row--)out.push(...values.slice(row*nx,(row+1)*nx));return out;};
  return [2,3].map((parameterNumber,i)=>({header:{parameterNumber,parameterCategory:2,parameterUnit:'m.s-1',refTime:frame.model_run_time,forecastTime:frame.forecast_hour,nx,ny,lo1:data.longitudes[0],lo2:data.longitudes.at(-1),la1:data.latitudes.at(-1),la2:data.latitudes[0],dx:.25,dy:.25},data:flip(i?frame.v:frame.u)}));
 }
 class WindTimeline{
  constructor(clock=()=>Date.now()){this.clock=clock;this.data=null;this.selectedTime=null;this.followNow=true;this.warning='';}
  update(value){validate(value);this.data=value;if(this.followNow||!this.selectedTime)this.now();}
  select(index){if(!this.data?.frames[index])return;this.selectedTime=this.data.frames[index].valid_time;this.followNow=false;}
  now(){this.followNow=true;if(this.data)this.selectedTime=new Date(Math.floor(this.clock()/HOUR)*HOUR).toISOString();}
  get frame(){return frameAt(this.data,this.selectedTime);}
  get index(){return this.data?.frames.findIndex(f=>f===this.frame)??-1;}
 }
 const api={validate,frameAt,recordsFor,WindTimeline,windOnly};
 if(typeof module!=='undefined')module.exports=api;
 if(typeof document==='undefined')return;

 const state=new WindTimeline();
 let revision=0,loadedPack='',timer=null,lastFrame=null,lastRecords=null,lastSent,loading=false,wasAvailable=false;
 const node=id=>document.getElementById(id);
 const format=value=>bangkokTime(value);
 const available=()=>windOnly({enabled,rainVisibility:typeof rainVisibility==='undefined'?{}:rainVisibility,model:Boolean(window.forecastLayers?.active('model')),weatherMap:Object.values(window.weatherToolVisibility||{}).some(Boolean)||Boolean(window.workspaceUI?.isOpen('advance')),experimental:Boolean(map.experimentalWindRecords)});
 const show=on=>{if(!on||available())window.workspaceUI.setOpen('windtime',on);};
 function stop(){clearInterval(timer);timer=null;syncUI();}
 function records(){
  if(!state.data)return datasets.wind?.records||null;
  const frame=state.frame;
  if(!frame)return null;
  if(frame!==lastFrame){lastFrame=frame;lastRecords=recordsFor(state.data,frame);}
  return lastRecords;
 }
 function message(){
  if(!state.data)return loading?'กำลังโหลดพยากรณ์ลม…':'พยากรณ์ลมยังไม่พร้อม · แสดงลมหนึ่งช่วงเวลาจาก OneData';
  if(!state.frame)return state.followNow?'ชุดพยากรณ์ไม่ครอบคลุมเวลาปัจจุบัน · รอข้อมูลรอบใหม่':'เวลาที่เลือกอยู่นอกช่วงข้อมูลชุดล่าสุด · กด “ตอนนี้” เพื่อเลือกใหม่';
  const old=Date.now()-Date.parse(state.data.window_start_utc)>3*HOUR;
  return [state.warning,old?'ชุดพยากรณ์เก่า · โปรดตรวจสอบเวลา':'',map.experimentalWindRecords?'ชั้นลมแบบจำลองอื่นกำลังแสดงทับลม GFS':''].filter(Boolean).join(' · ')||'ข้อมูลรายชั่วโมง · เวลาไทย · ความเร็วลมจริงเป็น m/s';
 }
 function detailHTML(){
  const d=state.data,w=datasets.wind;
  return `<div class="wind-card">${icon('wind')}<p class="eyebrow">NOAA GFS / 10 METERS</p><h3>ลมพยากรณ์ล่วงหน้า 72 ชั่วโมง</h3><p>เวลาพยากรณ์: ${esc(format(d?state.selectedTime:w?.validTime))}<br>รอบแบบจำลอง: ${esc(format(d?.model_run_time||w?.refTime))}</p><p>กริดต้นทาง 0.25° · หน่วย m/s<br>ขอบเขต 5–21°N / 97–106°E</p><button type="button" class="popup-button" data-open-wind-forecast ${available()?'':'disabled'}>เปิดแถบเวลาลม</button>${available()?'':'<p class="muted">แถบเวลาแสดงเมื่อเปิดเฉพาะชุดข้อมูลลม</p>'}<p class="muted">${esc(message())}</p></div>`;
 }
 function syncUI(){
  const eligible=available(),changed=eligible!==wasAvailable;
  wasAvailable=eligible;
  if(!eligible&&changed){state.now();renderMap();}
  const open=window.workspaceUI?.isOpen('windtime');
  if((!eligible||document.hidden)&&timer){clearInterval(timer);timer=null;}
  if(!eligible&&open){show(false);return;}
  const frame=state.frame,index=state.index;
  node('wind-clock-chip').hidden=!eligible||Boolean(open);
  node('wind-timeline-toggle').hidden=!eligible;
  node('wind-timeline-toggle').setAttribute('aria-expanded',String(Boolean(open)));
  node('wind-forecast-slider').disabled=!state.data||!eligible;
  node('wind-forecast-slider').value=Math.max(0,index);
  node('wind-forecast-slider').setAttribute('aria-valuetext',state.selectedTime?format(state.selectedTime):'ยังไม่มีข้อมูลพยากรณ์');
  node('wind-forecast-time').textContent=format(state.selectedTime||datasets.wind?.validTime);
  node('wind-forecast-time').dateTime=state.selectedTime||datasets.wind?.validTime||'';
  node('wind-forecast-range').textContent=state.data?`${format(state.data.window_start_utc)} – ${format(state.data.window_end_utc)}`:'ยังไม่มีชุดพยากรณ์ 72 ชั่วโมง';
  node('wind-forecast-run').textContent='รอบแบบจำลอง '+format(state.data?.model_run_time||datasets.wind?.refTime);
  const currentStart=Date.parse(state.data?.window_start_utc)===Math.floor(Date.now()/HOUR)*HOUR;
  node('wind-forecast-start').textContent=currentStart?'ตอนนี้':'ต้นช่วง';
  node('wind-forecast-lead').textContent=frame?`${currentStart?'ล่วงหน้า':'จากต้นช่วง'} +${index} ชม.`:'—';
  node('wind-forecast-status').textContent=message();
  node('wind-forecast-status').hidden=Boolean(state.data&&frame&&!state.warning&&Date.now()-Date.parse(state.data.window_start_utc)<=3*HOUR&&!map.experimentalWindRecords);
  for(const id of ['wind-forecast-play','wind-chip-play']){
   node(id).disabled=!state.data||!eligible;node(id).textContent=timer?'Ⅱ':'▶';
   node(id).setAttribute('aria-label',timer?'หยุดเล่นพยากรณ์ลม':'เล่นพยากรณ์ลม');
  }
  for(const id of ['wind-forecast-prev','wind-chip-prev'])node(id).disabled=!state.data||!eligible||index<=0;
  for(const id of ['wind-forecast-next','wind-chip-next'])node(id).disabled=!state.data||!eligible||index>=72;
  node('wind-forecast-now').disabled=!state.data||!eligible;
  node('wind-timeline-time').textContent=state.selectedTime?format(state.selectedTime):'ล่วงหน้า 72 ชม.';
  if(changed&&view==='wind')renderResults();
 }
 function renderMap(){
  const next=enabled.wind?records():null;
  if(next!==lastSent){map.setWind(next);lastSent=next;}
 }
 function render(){
  syncUI();renderMap();window.syncPlaybackDock?.();
 }
 function select(index){if(!available())return;stop();state.select(index);render();if(view==='wind')renderResults();}
 async function loadJSON(url,compressed=false){
  const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Wind HTTP '+response.status);
  if(!compressed)return response.json();
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.byteLength>2*1024*1024)throw Error('Wind payload too large');
  if(bytes[0]!==31||bytes[1]!==139)return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
 }
 async function refresh(){
  const request=++revision;loading=true;syncUI();
  try{
   const index=await loadJSON('data/live/wind-forecast.json?t='+Date.now());
   if(!/^data\/live\/wind-forecast\/gfs-\d{10}-f\d{3}-\d{3}\.json\.gz$/.test(index.pack)||index.frames!==73)throw Error('Invalid wind pack pointer');
   if(request!==revision)return;
   if(index.pack!==loadedPack){
    const data=await loadJSON(index.pack,true);
    validate(data);
    if(data.model_run_time!==index.model_run_time||data.window_start_utc!==index.window_start_utc||data.window_end_utc!==index.window_end_utc)throw Error('Wind index/pack mismatch');
    if(request!==revision)return;
    state.update(data);loadedPack=index.pack;lastFrame=null;
   }
   if(state.followNow&&state.data)state.now();
   state.warning='';
  }catch(error){if(request===revision)state.warning='โหลดพยากรณ์รอบใหม่ไม่สำเร็จ · คงชุดเดิมตามเวลาที่ระบุ';}
  finally{if(request===revision){loading=false;render();if(view==='wind')renderResults();}}
 }
 node('wind-timeline-toggle').addEventListener('click',()=>show(!window.workspaceUI.isOpen('windtime')));
 node('wind-forecast-close').addEventListener('click',()=>show(false));
 node('wind-forecast-slider').addEventListener('input',event=>select(Number(event.target.value)));
 node('wind-forecast-prev').addEventListener('click',()=>select(Math.max(0,state.index-1)));
 node('wind-forecast-next').addEventListener('click',()=>select(Math.min(72,state.index+1)));
 node('wind-forecast-now').addEventListener('click',()=>{stop();state.now();render();if(view==='wind')renderResults();});
 function togglePlay(){
  if(timer){stop();return;}if(!state.data||!available())return;
  timer=setInterval(()=>{state.select((state.index+1)%73);render();if(view==='wind')renderResults();},1000);syncUI();
 }
 node('wind-forecast-play').addEventListener('click',togglePlay);
 node('wind-chip-play').addEventListener('click',togglePlay);
 node('wind-chip-prev').addEventListener('click',()=>select(Math.max(0,state.index-1)));
 node('wind-chip-next').addEventListener('click',()=>select(Math.min(72,state.index+1)));
 document.addEventListener('click',event=>{if(event.target.closest('[data-open-wind-forecast]'))show(true);});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 node('reset-layers').addEventListener('click',()=>{stop();state.now();render();});
 root.windForecast={refresh,render,syncUI,detailHTML,available,open:()=>show(true)};
 render();refresh();
})(typeof window!=='undefined'?window:globalThis);
