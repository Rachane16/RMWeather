/* One-hour Air4Thai spatial estimate at the device location. */
(function(root){
 'use strict';
 const HOUR=3600000,OPTIONS={radiusKm:200,count:8,minimum:3};
 const IDW=root.PM25IDW||(typeof module!=='undefined'?require('./pm25-idw.js'):null);
 function validateHourly(data){
  if(data?.schema_version!==1||data.averaging_hours!==1||data.query_type!=='hr'||data.quantity!=='pm25'||data.unit!=='ug/m3'||!Array.isArray(data.frames)||!data.frames.length||data.frames.length>4)throw Error('Invalid actual 1h Air4Thai data');
  const times=new Set();for(const f of data.frames){const t=Date.parse(f.valid_time_utc),ids=new Set();if(!Number.isFinite(t)||t%HOUR||times.has(t)||!Array.isArray(f.cells)||f.cells.length>1000)throw Error('Invalid hourly frame');times.add(t);for(const [id,v] of f.cells){if(typeof id!=='string'||ids.has(id)||!Number.isFinite(v)||v<0)throw Error('Invalid hourly observation');ids.add(id);}}
  return data;
 }
 function estimateAt(data,stations,location,now=Date.now()){
  if(!IDW||!data||!Number.isFinite(location?.lat)||!Number.isFinite(location?.lon)||location.lat<5||location.lat>21||location.lon<97||location.lon>107)return null;
  const positions=new Map((stations?.stations||[]).map(s=>[s.stationID,s]));
  const frames=data.frames.filter(f=>{const at=Date.parse(f.valid_time_utc);return at<=now&&at>=now-3*HOUR;}).sort((a,b)=>Date.parse(b.valid_time_utc)-Date.parse(a.valid_time_utc));
  for(const f of frames){const samples=f.cells.flatMap(([id,value])=>{const s=positions.get(id);return s?[{id,lon:s.long,lat:s.lat,value}]:[];});
   const near=IDW.neighbours(samples,location.lon,location.lat,OPTIONS),value=IDW.idw(samples,location.lon,location.lat,OPTIONS);
   if(value!==null)return {value,time:f.valid_time_utc,count:near.length,averagingHours:1,exact:Boolean(near[0]?.exact)};
  }return null;
 }
 function estimateBand(value){
  if(!Number.isFinite(value)||value<0)return {image:null,colour:'#89948e'};
  const rank=value<=15?1:value<=25?2:value<=37.5?3:value<=75?4:5;
  return {image:'assets/air-quality/level-'+rank+'.png',colour:['#60bee2','#8fc654','#e8c249','#ee9c50','#df6668'][rank-1],rank};
 }
 class CardVisibility{constructor(){this.visible=true;}choose(layer){this.visible=['airquality','air4thai','hotspots','smoke','et','fire'].includes(layer);}reset(){this.visible=true;}}
 if(typeof module!=='undefined')module.exports={validateHourly,estimateAt,estimateBand,CardVisibility};
 if(typeof document==='undefined')return;
 const card=document.getElementById('local-air-card'),mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),visibility=new CardVisibility();
 let hourly=null,pending=null,warning='',htmlKey='',selected=null;
 function render(){
  const handheld=mobile||!root.workspaceUI?.desktopWebsite?.();card.classList.toggle('local-air-handheld',handheld);card.hidden=handheld&&!visibility.visible;
  const location=root.currentLocation;selected=estimateAt(hourly,root.airQuality?.stationData(),location);
  let html,description;
  if(!location){description=root.locationPending?'กำลังค้นหาตำแหน่ง…':'เปิดตำแหน่งเพื่อดู PM2.5 ณ ตำแหน่งคุณ';html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><div class="local-air-empty">${description}</div><button class="local-air-locate" type="button" data-local-air-locate ${root.locationPending?'disabled':''}>ใช้ตำแหน่งฉัน</button>`;}
  else if(!selected){description=warning?'โหลดข้อมูลรายชั่วโมงไม่สำเร็จ':!hourly?'กำลังโหลด PM2.5 รายชั่วโมง…':'ข้อมูลรายชั่วโมงไม่พอสำหรับ IDW ณ ตำแหน่งคุณ';html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><div class="local-air-empty">${description}</div><small>เฉลี่ย 1 ชม. · ใช้ข้อมูลใกล้เวลาปัจจุบัน</small>`;}
  else{
   const band=estimateBand(selected.value);description=`PM2.5 IDW ${number(selected.value,1)} µg/m³ · เฉลี่ย 1 ชม. · ${bangkokTime(selected.time)}`;
   html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><button class="local-air-reading" data-local-air-detail type="button" aria-label="${esc(description)}"><div class="local-air-main"><img src="${band.image}" alt="ภาพประกอบช่วงความเข้มข้น PM2.5 โดยประมาณ" width="58" height="62"><div><strong>${number(selected.value,1)}<span> µg/m³</span></strong><div class="local-air-band" style="--local-band:${band.colour}">IDW ณ ตำแหน่งคุณ</div></div></div></button><time>${esc(bangkokTime(selected.time))} · เวลาไทย</time><small>เฉลี่ย 1 ชม. · ค่าประมาณจาก ${selected.count} สถานี</small>${warning||hourly.warning?'<small class="local-air-warning">คงข้อมูลรายชั่วโมงเดิมตามเวลาต้นทาง</small>':''}`;
  }
  card.setAttribute('aria-label',description);card.title=description;
  if(htmlKey!==html){htmlKey=html;card.innerHTML=html;}
 }
 function loadHourly(){
  if(pending)return pending;
  pending=(async()=>{try{const r=await fetch('data/live/air4thai-hourly.json?t='+Date.now(),{cache:'no-cache',signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('Hourly HTTP '+r.status);hourly=validateHourly(await r.json());warning='';}catch(error){warning='hourly_source_unavailable';}finally{pending=null;render();}})();return pending;
 }
 function refresh(){render();return Promise.allSettled([root.airQuality?.loadStations(),loadHourly()]);}
 function layerSelected(layer){visibility.choose(layer);render();}
 card.addEventListener('click',event=>{if(event.target.closest('[data-local-air-locate]'))requestCurrentLocation(true);if(event.target.closest('[data-local-air-detail]')&&selected)root.airQuality?.showEstimate(root.currentLocation,{...selected,source:'Air4Thai',period:'เฉลี่ย 1 ชม.',location:true});});
 document.addEventListener('click',event=>{const model=event.target.closest('[data-model-preset],[data-forecast-layer],[data-model-switch],[data-tool],[data-tool-toggle]');if(model)layerSelected('model');if(event.target.closest('#airmenu-toggle,#air-quality-quick'))layerSelected('airquality');if(event.target.closest('#firemenu-toggle'))layerSelected('hotspots');if(event.target.closest('#reset-layers')){visibility.reset();render();}});
 root.addEventListener('rm-current-location',render);root.addEventListener('rm-air4thai-change',render);root.addEventListener('resize',render);root.matchMedia?.('(max-width:700px)').addEventListener('change',render);
 root.localAirQuality={render,refresh,layerSelected};refresh();
})(typeof window!=='undefined'?window:globalThis);
