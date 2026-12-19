/* ET-PM2.5/FIRMS selection adapted from Kuan Kreng's public Thailand controller.
   The ET values and native clipped grid are displayed without new inference. */
(function(root){
 'use strict';
 const HOUR=3600000,STEP=6*HOUR,OFFSET=7*HOUR;
 const palette=['#95dcff','#beea8f','#ffe593','#ffc295','#da8b85'],limits=[15,25,37.5,75];
 const thaiDay=value=>new Date(Number(new Date(value))+OFFSET).toISOString().slice(0,10);
 const currentBlock=(now=Date.now())=>Math.floor((now+OFFSET)/STEP)*STEP-OFFSET;
 const blockStart=(day,hour)=>Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00+07:00');
 const localHour=value=>new Date(Number(new Date(value))+OFFSET).getUTCHours();
 const blockLabel=value=>{const h=localHour(value);return String(h).padStart(2,'0')+':00–'+String(h+6).padStart(2,'0')+':00';};
 function colour(value){if(!Number.isFinite(value)||value<0)return null;const i=limits.findIndex(limit=>value<=limit);return palette[i<0?4:i];}
 function validTime(value){return typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));}
 function validate(data){
  if(data?.schema_version!==1||data.mock!==false||(!data.air&&!data.fire))throw Error('Invalid ET/FIRMS snapshot');
  if(data.air){
   const {metadata:m,grid}=data.air;
   if(m?.id!=='cams_et_pm25'||m.unit!=='ug/m3'||m.status!=='available'||m.native_resolution_degrees!==.4||!validTime(m.retrieved_at_utc)||grid?.type!=='FeatureCollection'||!grid.features?.length||grid.features.length>700)throw Error('Invalid ET product or native grid');
   const ids=new Set(grid.features.map(f=>f.properties?.grid_id));
   if(ids.size!==grid.features.length||grid.features.some(f=>!['Polygon','MultiPolygon'].includes(f.geometry?.type)))throw Error('Invalid ET cell geometry');
   const times=new Set();if(!m.frames?.length||m.frames.length>40)throw Error('Missing ET frames');
   for(const frame of m.frames){
    if(!validTime(frame.valid_time_utc)||(Date.parse(frame.valid_time_utc)+OFFSET)%STEP||times.has(frame.valid_time_utc))throw Error('Invalid six-hour ET time');
    times.add(frame.valid_time_utc);const used=new Set();
    if(!Array.isArray(frame.cells)||frame.cells.some(row=>row.length!==2||!ids.has(row[0])||used.has(row[0])||!Number.isFinite(row[1])||row[1]<0||!used.add(row[0])))throw Error('Invalid ET concentration');
   }
  }
  if(data.fire){
   if(data.fire.status!=='available'||data.fire.time_zone!=='Asia/Bangkok'||data.fire.quantity!=='active_fire_detections'||!data.fire.days?.length||data.fire.days.length>8)throw Error('Invalid FIRMS daily contract');
   const days=new Set();
   for(const day of data.fire.days){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day.date)||days.has(day.date)||day.features?.length!==day.national_count)throw Error('Invalid FIRMS day');
    days.add(day.date);const used=new Set();
    for(const f of day.features){const p=f.properties,c=f.geometry?.coordinates;
     if(f.geometry?.type!=='Point'||c?.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90||p.inside_thailand!==true||!validTime(p.acquired_utc)||thaiDay(p.acquired_utc)!==day.date||p.thai_date!==day.date||used.has(p.id))throw Error('Invalid FIRMS observation');used.add(p.id);
    }
   }
  }
  return data;
 }
 function timeline(data){
  const days=new Set([...(data?.air?.metadata.frames||[]).map(f=>thaiDay(f.valid_time_utc)),...(data?.fire?.days||[]).map(d=>d.date)]);
  return [...days].sort().flatMap(day=>[0,6,12,18].map(hour=>blockStart(day,hour)));
 }
 function airFrame(data,at){return data?.air?.metadata.frames.find(f=>Date.parse(f.valid_time_utc)===Number(at))||null;}
 function airFeatures(data,at){
  const frame=airFrame(data,at);if(!frame)return [];
  const values=new Map(frame.cells);
  return data.air.grid.features.flatMap(f=>{const value=values.get(f.properties.grid_id);return Number.isFinite(value)?[{type:'Feature',geometry:f.geometry,properties:{grid_id:f.properties.grid_id,pm25:value,colour:colour(value),valid_time_utc:frame.valid_time_utc}}]:[];});
 }
 function fireSelection(data,at,mode='day',now=Date.now()){
  const day=thaiDay(at),record=data?.fire?.days.find(d=>d.date===day);
  if(day>thaiDay(now)||(mode==='six-hour'&&at>now))return {available:false,reason:'future',features:[],dailyCount:null};
  if(!record)return {available:false,reason:'missing',features:[],dailyCount:null};
  const sourceEnd=Date.parse(record.generated_at_utc||data.fire.generated_at_utc);
  const coverageEnd=Number.isFinite(sourceEnd)?Math.min(now,sourceEnd):now;
  const observed=record.features.filter(f=>Date.parse(f.properties.acquired_utc)<=coverageEnd);
  if(mode==='six-hour'&&at>coverageEnd)return {available:false,reason:'not_updated',features:[],dailyCount:observed.length,periodCount:null,coverageEnd};
  const period=observed.filter(f=>Date.parse(f.properties.acquired_utc)>=at&&Date.parse(f.properties.acquired_utc)<at+STEP);
  const end=mode==='day'?blockStart(day,0)+24*HOUR:at+STEP;
  return {available:true,features:mode==='day'?observed:period,dailyCount:observed.length,periodCount:at>coverageEnd?null:period.length,coverageEnd,partial:coverageEnd<end};
 }
 const api={thaiDay,currentBlock,blockStart,blockLabel,colour,validate,timeline,airFrame,airFeatures,fireSelection};
 if(typeof module!=='undefined')module.exports=api;
 if(typeof document==='undefined')return;

 let data=null,loadedPack='',selected=currentBlock(),followNow=true,mode='day',timer=null,pending=null,warning='',loading=false,lastMapKey='',popup=null;
 const node=id=>document.getElementById(id),active=()=>Boolean(enabled.airquality||enabled.hotspots);
 const format=value=>bangkokTime(new Date(value).toISOString());
 const title=()=>enabled.airquality&&enabled.hotspots?'ET-PM₂.₅ · จุดความร้อน':enabled.airquality?'ET-PM₂.₅':'จุดความร้อน';
 const show=on=>{if(!on||active())window.workspaceUI.setOpen('airtime',on);};
 function stop(){clearInterval(timer);timer=null;syncUI();}
 function fireState(){return fireSelection(data,selected,mode);}
 function stateText(){
  if(loading&&!data)return 'กำลังโหลด ET-PM2.5 และจุดความร้อน…';
  if(!data)return 'ข้อมูลยังไม่พร้อม · กรุณาลองโหลดใหม่';
  const result=[];
  if(warning)result.push(warning);
  if(enabled.airquality&&!airFrame(data,selected))result.push('ไม่มี ET-PM2.5 ณ เวลาที่เลือก');
  if(enabled.hotspots){const fire=fireState();if(!fire.available)result.push(fire.reason==='future'?'จุดความร้อนเป็นข้อมูลตรวจพบ ยังไม่มีข้อมูลในอนาคต':fire.reason==='not_updated'?'ต้นทางจุดความร้อนยังไม่อัปเดตถึงรอบที่เลือก':'ไม่มีชุดจุดความร้อนของวันที่เลือก');if(fire.partial||fire.reason==='not_updated')result.push('จุดความร้อนมีข้อมูลถึง '+format(fire.coverageEnd));}
  if(data.warnings?.air&&enabled.airquality)result.push('ET-PM2.5 ใช้ชุดเดิมตามเวลาต้นทาง');
  if(data.warnings?.fire&&enabled.hotspots)result.push('จุดความร้อนใช้ชุดเดิมตามเวลาต้นทาง');
  return result.join(' · ');
 }
 function detailHTML(key='airquality'){
  const frame=airFrame(data,selected),fire=fireState(),m=data?.air?.metadata;
  return `<div class="air-detail"><p class="eyebrow">${key==='hotspots'?'NASA FIRMS':'ET-PM2.5 / EXTRA TREES'}</p><h3>${key==='hotspots'?'จุดความร้อนรายวัน':'คุณภาพอากาศ ET-PM₂.₅'}</h3><p>${esc(format(selected))} · รอบ ${blockLabel(selected)}</p><p>${key==='hotspots'?fire.available?`ตรวจพบทั้งวัน ${number(fire.dailyCount,0)} จุด · ในรอบ 6 ชม. ${fire.periodCount==null?'ยังไม่มีข้อมูล':number(fire.periodCount,0)+' จุด'}`:'ยังไม่มีข้อมูลตรวจพบของวันที่เลือก':frame?`กริดต้นทาง 0.4° · ${number(frame.cells.length,0)} ช่องข้อมูล · µg/m³`:'ไม่มี ET-PM2.5 ณ เวลาที่เลือก'}</p><button type="button" class="popup-button" data-open-air-timeline>เลือกวันและรอบ 6 ชั่วโมง</button><p class="muted">${esc(stateText())}</p><details><summary>ที่มาข้อมูล</summary><p>ระบบควนเคร็ง · ET-PM₂.₅ จาก CAMS AOD550 ผ่าน Extra Trees เป็นค่าประมาณจากแบบจำลอง${m?.experimental_transfer?' · ชุดทดลองการประยุกต์ ET ของต้นทาง':''}</p><p>ET อัปเดตต้นทาง ${esc(m?.retrieved_at_utc?bangkokTime(m.retrieved_at_utc):'—')}</p><p>จุดความร้อน NASA FIRMS · MODIS / NOAA-20 / NOAA-21 แสดงเวลาตรวจพบจริง</p><a href="https://rachane16.github.io/kuan-kreng-monitoring-platform/" target="_blank" rel="noopener">เปิดระบบต้นทาง</a></details></div>`;
 }
 function syncUI(){
  const on=active(),open=window.workspaceUI?.isOpen('airtime');
  if((!on||document.hidden)&&timer){clearInterval(timer);timer=null;}
  if(!on&&open){show(false);return;}
  const steps=timeline(data),index=steps.indexOf(selected);
  node('air-clock-chip').hidden=!on||Boolean(open);
  node('air-timeline-toggle').setAttribute('aria-expanded',String(Boolean(open)));
  node('air-clock-source').textContent=title();
  node('air-clock-time').textContent=enabled.hotspots&&!enabled.airquality&&mode==='day'?thaiDay(selected)+' · ทั้งวัน':format(selected);
  node('air-timeline-title').textContent=title();node('air-selected-time').textContent=format(selected);
  node('air-period-label').textContent='รอบ '+blockLabel(selected)+(enabled.hotspots&&mode==='day'?' · จุดความร้อนทั้งวัน':'');
  node('air-day').value=thaiDay(selected);node('air-hour').value=String(localHour(selected));node('air-fire-mode').value=mode;
  node('air-fire-mode-row').hidden=!enabled.hotspots;
  if(steps.length){node('air-day').min=thaiDay(steps[0]);node('air-day').max=thaiDay(steps.at(-1));}
  node('air-slider').max=Math.max(0,steps.length-1);node('air-slider').value=Math.max(0,index);node('air-slider').disabled=!steps.length;
  node('air-slider').setAttribute('aria-valuetext',format(selected)+' รอบ '+blockLabel(selected));
  for(const id of ['air-play','air-chip-play']){node(id).disabled=!steps.length;node(id).textContent=timer?'Ⅱ':'▶';node(id).setAttribute('aria-label',timer?'หยุดรอบคุณภาพอากาศ':'เล่นรอบคุณภาพอากาศ');}
  for(const id of ['air-prev','air-chip-prev'])node(id).disabled=!steps.length||index<=0;
  for(const id of ['air-next','air-chip-next'])node(id).disabled=!steps.length||index>=steps.length-1;
  node('air-status').textContent=stateText();node('air-status').hidden=!stateText();
  const fire=fireState();node('air-counts').textContent=enabled.hotspots&&fire.dailyCount!=null?`ตรวจพบทั้งวัน ${number(fire.dailyCount,0)} จุด · รอบนี้ ${fire.periodCount==null?'ยังไม่มีข้อมูล':number(fire.periodCount,0)+' จุด'}`:'';
  const legend=node('air-map-legend');legend.hidden=!on;
  legend.innerHTML=(enabled.airquality?`<div class="air-legend-heading">ET-PM₂.₅ · µg/m³ · ${esc(format(selected))}</div><div class="air-colour-scale">${palette.map((c,i)=>`<span style="--air-colour:${c}">${['0–15','15–25','25–37.5','37.5–75','>75'][i]}</span>`).join('')}</div>`:'')+(enabled.hotspots?`<div class="air-fire-legend"><i></i>จุดความร้อน · ${mode==='day'?'ทั้งวัน':blockLabel(selected)} · ${fire.available?number(fire.features.length,0)+' จุด':'ไม่มีข้อมูล'}</div>`:'');
 }
 function renderMap(force=false){
  if(!map.ready)return;
  const gl=map.gl,visible=active();
  if(!visible){for(const id of ['rm-air-quality-fill','rm-air-quality-line','rm-air-hotspots-point'])if(gl.getLayer(id))gl.setLayoutProperty(id,'visibility','none');lastMapKey='';popup?.remove();return;}
  const key=[loadedPack,selected,mode,enabled.airquality,enabled.hotspots,enabled.hotspots?Math.floor(Date.now()/60000):''].join('|');
  if(!force&&lastMapKey===key)return;lastMapKey=key;
  const pm={type:'FeatureCollection',features:enabled.airquality?airFeatures(data,selected):[]},fire={type:'FeatureCollection',features:enabled.hotspots?fireState().features:[]};
  const before=gl.getStyle().layers.find(layer=>layer.type==='symbol'||layer.id.startsWith('rm-')&&!layer.id.startsWith('rm-base-')&&!layer.id.startsWith('rm-rain-')&&!layer.id.startsWith('rm-air-'))?.id;
  if(gl.getSource('rm-air-quality'))gl.getSource('rm-air-quality').setData(pm);
  else if(enabled.airquality){
   gl.addSource('rm-air-quality',{type:'geojson',data:pm});
   gl.addLayer({id:'rm-air-quality-fill',type:'fill',source:'rm-air-quality',paint:{'fill-color':['get','colour'],'fill-opacity':.5}},before);
   gl.addLayer({id:'rm-air-quality-line',type:'line',source:'rm-air-quality',paint:{'line-color':['get','colour'],'line-width':.35,'line-opacity':.55}},before);
  }
  if(gl.getSource('rm-air-hotspots'))gl.getSource('rm-air-hotspots').setData(fire);
  else if(enabled.hotspots){
   gl.addSource('rm-air-hotspots',{type:'geojson',data:fire});
   gl.addLayer({id:'rm-air-hotspots-point',type:'circle',source:'rm-air-hotspots',paint:{'circle-radius':['interpolate',['linear'],['zoom'],4,3.5,10,6.5],'circle-color':'#e46b31','circle-opacity':.9,'circle-stroke-color':'#fff8ed','circle-stroke-width':1}});
  }
  for(const id of ['rm-air-quality-fill','rm-air-quality-line'])if(gl.getLayer(id))gl.setLayoutProperty(id,'visibility',enabled.airquality?'visible':'none');
  if(gl.getLayer('rm-air-hotspots-point'))gl.setLayoutProperty('rm-air-hotspots-point','visibility',enabled.hotspots?'visible':'none');
 }
 function render(){syncUI();renderMap();window.syncPlaybackDock?.();if(['airquality','hotspots'].includes(view))renderResults();}
 function select(value,round=true){if(!Number.isFinite(value))return;stop();selected=value;followNow=false;if(round)mode='six-hour';popup?.remove();render();}
 function step(direction){const steps=timeline(data),index=steps.indexOf(selected);if(steps.length)select(steps[Math.max(0,Math.min(steps.length-1,index+direction))]);}
 function togglePlay(){if(timer){stop();return;}const steps=timeline(data);if(!steps.length||!active())return;mode='six-hour';followNow=false;timer=setInterval(()=>{const frames=timeline(data);selected=frames[(Math.max(0,frames.indexOf(selected))+1)%frames.length];popup?.remove();render();},1400);syncUI();}
 async function getJSON(url,pack=false){
  const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Air HTTP '+response.status);
  if(!pack)return response.json();
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>4*1024*1024)throw Error('Air payload budget');
  return bytes[0]===31&&bytes[1]===139?new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
 }
 function refresh(){
  if(!active())return Promise.resolve();if(pending)return pending;loading=true;syncUI();
  pending=(async()=>{
   try{const index=await getJSON('data/live/air-quality.json?t='+Date.now());
    if(!/^data\/live\/air-quality\/snapshot-[a-f0-9]{20}\.json\.gz$/.test(index.pack))throw Error('Invalid ET/fire pointer');
    if(index.pack!==loadedPack){const next=validate(await getJSON(index.pack,true));data=next;loadedPack=index.pack;}
    if(followNow)selected=currentBlock();warning='';
   }catch(error){warning='โหลดรอบใหม่ไม่สำเร็จ · คงข้อมูลเดิมตามเวลาต้นทาง';}
   finally{loading=false;pending=null;render();}
  })();return pending;
 }
 const originalClick=map.onMapClick;
 map.onMapClick=point=>{
  if(active()&&map.ready){
   const layers=['rm-air-hotspots-point','rm-air-quality-fill'].filter(id=>map.gl.getLayer(id));
   const p=map.gl.project([point.lng,point.lat]);
   const hits=layers.length?map.gl.queryRenderedFeatures([[p.x-5,p.y-5],[p.x+5,p.y+5]],{layers}):[];
   const f=hits.find(h=>h.layer.id==='rm-air-hotspots-point')||hits[0];
   if(f){const p=f.properties;
    const html=f.layer.id==='rm-air-hotspots-point'?`<h3>จุดความร้อน · ${esc(p.product||p.satellite)}</h3><p>ตรวจพบ ${esc(bangkokTime(p.acquired_utc))}</p><p>ดาวเทียม ${esc(p.satellite)} · FRP ${number(p.frp_mw)} MW<br>Confidence: ${esc(p.confidence)}</p>`:`<h3>ET-PM₂.₅</h3><p><strong>${number(Number(p.pm25),2)} µg/m³</strong></p><p>ค่ารายชั่วโมง ณ ${esc(bangkokTime(p.valid_time_utc))}<br>กริดต้นทาง 0.4° · แบบจำลอง ET ของระบบควนเคร็ง</p>`;
    popup?.remove();popup=new maplibregl.Popup({closeButton:true,closeOnClick:true,maxWidth:'285px'}).setLngLat([point.lng,point.lat]).setHTML(html).addTo(map.gl);return;
   }
  }
  originalClick?.(point);
 };
 map.gl.on('style.load',()=>{lastMapKey='';renderMap(true);});
 node('air-timeline-toggle').addEventListener('click',()=>show(!window.workspaceUI.isOpen('airtime')));
 node('air-timeline-close').addEventListener('click',()=>show(false));
 node('air-day').addEventListener('change',event=>select(blockStart(event.target.value,localHour(selected)),false));
 node('air-hour').addEventListener('change',event=>select(blockStart(thaiDay(selected),Number(event.target.value))));
 node('air-fire-mode').addEventListener('change',event=>{stop();mode=event.target.value;render();});
 node('air-slider').addEventListener('input',event=>select(timeline(data)[Number(event.target.value)]));
 for(const id of ['air-prev','air-chip-prev'])node(id).addEventListener('click',()=>step(-1));
 for(const id of ['air-next','air-chip-next'])node(id).addEventListener('click',()=>step(1));
 for(const id of ['air-play','air-chip-play'])node(id).addEventListener('click',togglePlay);
 node('air-now').addEventListener('click',()=>{stop();selected=currentBlock();followNow=true;mode='day';render();refresh();});
 node('reset-layers').addEventListener('click',()=>{stop();selected=currentBlock();followNow=true;mode='day';render();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 document.addEventListener('click',event=>{if(event.target.closest('[data-open-air-timeline]'))show(true);});
 root.airQuality={active,refresh,syncUI,detailHTML,layerChanged(){popup?.remove();render();if(active())refresh();}};
 syncUI();
})(typeof window!=='undefined'?window:globalThis);
