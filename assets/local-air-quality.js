/* Current-hour ET-PM2.5 spatial estimate at the device location. */
(function(root){
 'use strict';
 const HOUR=3600000,OPTIONS={radiusKm:120,count:8,minimum:3};
 const IDW=root.PM25IDW||(typeof module!=='undefined'?require('./pm25-idw.js'):null);
 const A=root.airQuality||(typeof module!=='undefined'?require('./air-quality.js'):null);
 function estimateAt(data,location,now=Date.now()){
  if(!IDW||!data?.air||!Number.isFinite(location?.lat)||!Number.isFinite(location?.lon)||location.lat<5||location.lat>21||location.lon<97||location.lon>107)return null;
  const frames=data.air.metadata.frames.filter(f=>{const at=Date.parse(f.valid_time_utc);return at<=now+HOUR&&at>=now-3*HOUR;}).sort((a,b)=>Math.abs(Date.parse(a.valid_time_utc)-now)-Math.abs(Date.parse(b.valid_time_utc)-now)||Date.parse(a.valid_time_utc)-Date.parse(b.valid_time_utc));
  for(const f of frames){const samples=A.etSamples(data,Date.parse(f.valid_time_utc));
   const near=IDW.neighbours(samples,location.lon,location.lat,OPTIONS),value=IDW.idw(samples,location.lon,location.lat,OPTIONS);
   if(value!==null)return {value,time:f.valid_time_utc,count:near.length,source:'ET',exact:Boolean(near[0]?.exact)};
  }return null;
 }
 class CardVisibility{constructor(){this.visible=true;this.closed=false;this.minimized=false;}choose(layer){this.visible=['airquality','air4thai','hotspots','smoke','et','fire'].includes(layer);}reset(){this.visible=true;this.closed=false;this.minimized=false;}close(){this.closed=true;}restore(){this.closed=false;}minimize(){this.minimized=!this.minimized;}}
 if(typeof module!=='undefined')module.exports={estimateAt,CardVisibility};
 if(typeof document==='undefined')return;
 const card=document.getElementById('local-air-card'),mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),visibility=new CardVisibility();
 let pending=null,htmlKey='',selected=null;
 const restore=document.getElementById('local-air-restore');
 function render(){
  const handheld=mobile||!root.workspaceUI?.desktopWebsite?.();card.classList.toggle('local-air-handheld',handheld);card.classList.toggle('is-minimized',visibility.minimized);card.hidden=!visibility.visible||visibility.closed;
  if(restore){restore.hidden=!visibility.visible||!visibility.closed;restore.classList.toggle('local-air-handheld',handheld);}
  const location=root.currentLocation,data=root.airQuality?.modelData?.(),warning=root.airQuality?.modelWarning?.();selected=estimateAt(data,location);
  let html,description;
  if(!location){description=root.locationPending?'กำลังค้นหาตำแหน่ง…':'เปิดตำแหน่งเพื่อดู PM2.5 ณ ตำแหน่งคุณ';html=`<div class="local-air-heading">ET-PM₂.₅ · IDW ใกล้คุณ</div><div class="local-air-empty">${description}</div><button class="local-air-locate" type="button" data-local-air-locate ${root.locationPending?'disabled':''}>ใช้ตำแหน่งฉัน</button>`;}
  else if(!selected){description=warning?'โหลด ET รอบใหม่ไม่สำเร็จ':!data?'กำลังโหลด ET-PM2.5…':'ไม่มี ET ใกล้เวลาปัจจุบันสำหรับตำแหน่งคุณ';html=`<div class="local-air-heading">ET-PM₂.₅ · IDW ใกล้คุณ</div><div class="local-air-empty">${description}</div><small>แบบจำลองรายชั่วโมง · IDW</small>`;}
  else{
   const band=A.estimateBand(selected.value);description=`ET-PM2.5 IDW ${number(selected.value,1)} µg/m³ · แบบจำลองรายชั่วโมง · ${bangkokTime(selected.time)}`;
   html=`<div class="local-air-heading">ET-PM₂.₅ · IDW ใกล้คุณ</div><button class="local-air-reading" data-local-air-detail type="button" aria-label="${esc(description)}"><div class="local-air-main"><img src="${band.image}" alt="ภาพประกอบระดับฝุ่นโดยประมาณ" width="58" height="62"><div><strong>${number(selected.value,1)}<span> µg/m³</span></strong><div class="local-air-band" style="--local-band:${band.colour}">IDW ณ ตำแหน่งคุณ</div></div></div></button><time datetime="${esc(selected.time)}">${esc(bangkokTime(selected.time))} · ไทย</time><small>แบบจำลองรายชั่วโมง · ${selected.count} จุดกริดต้นทาง</small>${warning||data.warnings?.air?'<small class="local-air-warning">คงข้อมูล ET เดิมตามเวลาต้นทาง</small>':''}`;
  }
  if(visibility.minimized)html='<span class="local-air-mini-title">ET · PM₂.₅</span>';
  html+='<div class="local-air-actions"><span>ET · PM₂.₅</span><button type="button" data-local-air-minimize aria-label="'+(visibility.minimized?'ขยาย':'ย่อ')+'การ์ด ET-PM2.5" aria-expanded="'+!visibility.minimized+'">'+(visibility.minimized?'+':'−')+'</button><button type="button" data-local-air-close aria-label="ปิดการ์ด ET-PM2.5">×</button></div>';
  card.setAttribute('aria-label',description);card.title=description;
  if(htmlKey!==html){htmlKey=html;card.innerHTML=html;}
 }
 function refresh(){
  if(pending)return pending;
  render();pending=Promise.resolve(root.airQuality?.loadMirror()).finally(()=>{pending=null;render();});return pending;
 }
 function layerSelected(layer){visibility.choose(layer);render();}
 card.addEventListener('click',event=>{if(event.target.closest('[data-local-air-minimize]')){visibility.minimize();render();}if(event.target.closest('[data-local-air-close]')){visibility.close();render();}if(event.target.closest('[data-local-air-locate]'))requestCurrentLocation(true);if(event.target.closest('[data-local-air-detail]')&&selected)root.airQuality?.showEstimate(root.currentLocation,{...selected,period:'แบบจำลองรายชั่วโมง',location:true});});
 restore?.addEventListener('click',()=>{visibility.restore();render();});
 document.addEventListener('click',event=>{const model=event.target.closest('[data-model-preset],[data-forecast-layer],[data-model-switch],[data-tool],[data-tool-toggle],#development-nav,#lab-open');if(model)layerSelected('model');const category=event.target.closest('.category-nav [data-view]');if(category)layerSelected(category.dataset.view);if(event.target.closest('#airmenu-toggle'))layerSelected('airquality');if(event.target.closest('#firemenu-toggle'))layerSelected('hotspots');if(event.target.closest('#reset-layers')){visibility.reset();render();}});
 root.addEventListener('rm-current-location',render);root.addEventListener('rm-et-pm25-change',render);root.addEventListener('resize',render);root.matchMedia?.('(max-width:700px)').addEventListener('change',render);
 root.localAirQuality={render,refresh,layerSelected};refresh();
})(typeof window!=='undefined'?window:globalThis);
