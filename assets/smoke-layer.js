/* Display-only adapter for Kuan Kreng's published GFAS/GFS 2m smoke run. */
(function(root){
 'use strict';
 const HOUR=3600000,colours=['#e0cfe3','#c0a4ce','#a97fae','#bb6c84','#c25c54','#a83835'];
 const empty=()=>({type:'FeatureCollection',features:[]});
 const stamp=value=>Date.parse(value);
 function validateManifest(m){
  if(m?.schema_version!==1||m.mock!==false||m.scientific_mode!=='quasi_3d_gaussian_puff'||m.concentration_available!==true||m.physics?.vertical?.receptor_height_agl_m!==2||m.output_grid_m!==5000||m.trajectory_mode!=='massless_firms_trajectories'||m.frames?.length!==73)throw Error('Invalid real 2m smoke manifest');
  const reference=stamp(m.reference_time_utc);if(!Number.isFinite(reference)||!Number.isFinite(stamp(m.generated_at_utc)))throw Error('Invalid smoke reference time');
  m.frames.forEach((f,i)=>{
   if(f.forecast_hour!==i||stamp(f.valid_time_utc)!==reference+i*HOUR)throw Error('Smoke frame chronology');
   for(const [key,kind] of [['concentration_path','surface'],['trajectory_path','trajectories']])if(!new RegExp('^data/live/smoke/runs/[a-f0-9]{20}/'+kind+'/f'+String(i).padStart(3,'0')+'\\.geojson\\.gz$').test(f[key]))throw Error('Unsafe smoke frame path');
  });return m;
 }
 function validatePair(pair,frame){
  const {surface,tracks}=pair;
  if(surface?.type!=='FeatureCollection'||surface.bands_exclusive!==true||surface.geometry_representation!=='exclusive_isobands'||surface.diagnostics?.receptor_height_agl_m!==2||surface.features?.length>6||tracks?.type!=='FeatureCollection'||!Array.isArray(tracks.features)||tracks.features.length>128)throw Error('Invalid smoke frame pair');
  for(const f of surface.features){const p=f.properties;if(p.unit!=='ug/m3'||p.quantity!=='source_specific_surface_smoke_pm25'||p.receptor_height_agl_m!==2||stamp(p.valid_time_utc)!==stamp(frame.valid_time_utc)||!['Polygon','MultiPolygon'].includes(f.geometry?.type))throw Error('Wrong smoke surface height, quantity or time');}
  for(const f of tracks.features){const p=f.properties;if(p.quantity!=='massless_trajectory'||stamp(p.valid_time_utc)!==stamp(frame.valid_time_utc)||stamp(p.terminal_time_utc)>stamp(frame.valid_time_utc)||f.geometry?.type!=='LineString'||!f.geometry.coordinates?.length)throw Error('Invalid smoke trajectory');}
  return pair;
 }
 function initialFrame(m,now=Date.now()){return m?.frames.reduce((best,f)=>Math.abs(stamp(f.valid_time_utc)-now)<Math.abs(stamp(best.valid_time_utc)-now)?f:best,m.frames[0])||null;}
 function trackArrows(tracks){
  return {type:'FeatureCollection',features:(tracks?.features||[]).flatMap(f=>{
   const c=f.geometry.coordinates,b=c.at(-1);let i=c.length-2;
   while(i>=0&&c[i][0]===b[0]&&c[i][1]===b[1])i--;
   if(i<0)return [];
   const a=c[i],r=Math.PI/180,lat1=a[1]*r,lat2=b[1]*r,dlon=(b[0]-a[0])*r;
   const bearing=(Math.atan2(Math.sin(dlon)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dlon))*180/Math.PI+360)%360;
   return [{type:'Feature',geometry:{type:'Point',coordinates:b},properties:{...f.properties,bearing}}];
  })};
 }
 // Shift highlights along the original acquisition-to-terminal coordinate order.
 // Screen animation is decorative: it is not a simulation of transport speed.
 function flowDash(phase){
  const period=12,dash=2,at=((phase%period)+period)%period;
  return at<=period-dash?[0,at,dash,period-at-dash]:[at+dash-period,period-dash,period-at,0];
 }
 const api={validateManifest,validatePair,initialFrame,trackArrows,flowDash,colours};
 if(typeof module!=='undefined')module.exports=api;
 if(typeof document==='undefined')return;

 let manifest=null,indexPath='',selected=null,followNow=true,pair=null,pairTime=null,pending=null,loading=false,warning='',generation=0,popupWarning='',pathsVisible=false,animation=null,lastPaint=0;
 const cache=new Map(),requests=new Map(),surfaceLayers=['rm-smoke-surface','rm-smoke-edge'],pathLayers=['rm-smoke-glow','rm-smoke-tracks','rm-smoke-flow','rm-smoke-arrows'],layers=[...surfaceLayers,...pathLayers];
 const motion=root.matchMedia?.('(prefers-reduced-motion: reduce)');
 const active=()=>Boolean(enabled.smoke),notify=()=>root.dispatchEvent(new Event('rm-smoke-change'));
 const frame=()=>manifest?.frames.find(f=>stamp(f.valid_time_utc)===selected)||null;
 const ready=()=>pair&&pairTime===selected;
 async function json(url,compressed=false){
  const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Smoke HTTP '+response.status);
  if(!compressed)return response.json();
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>2*1024*1024)throw Error('Smoke byte budget');
  return bytes[0]===31&&bytes[1]===139?new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():JSON.parse(new TextDecoder().decode(bytes));
 }
 function getPair(f){
  const key=f.concentration_path;if(cache.has(key))return Promise.resolve(cache.get(key));if(requests.has(key))return requests.get(key);
  const request=Promise.all([json(f.concentration_path,true),json(f.trajectory_path,true)]).then(([surface,tracks])=>{
   const next=validatePair({surface,tracks},f);cache.set(key,next);while(cache.size>6)cache.delete(cache.keys().next().value);return next;
  }).finally(()=>requests.delete(key));requests.set(key,request);return request;
 }
 async function loadFrame(){
  const f=frame(),ticket=++generation;pair=null;pairTime=null;loading=Boolean(f);renderMap();notify();
  if(!f)return;
  try{
   const next=await getPair(f);if(ticket!==generation)return;pair=next;pairTime=selected;popupWarning='';
   const after=manifest.frames[f.forecast_hour+1];if(active()&&after)getPair(after).catch(()=>{});
  }catch(error){if(ticket===generation)popupWarning='โหลดเฟรมควันไม่สำเร็จ · ยังไม่มีข้อมูลเวลาที่เลือก';}
  finally{if(ticket===generation){loading=false;renderMap();notify();}}
 }
 function stopFlow(){if(animation!==null)root.cancelAnimationFrame(animation);animation=null;}
 function canAnimate(){return active()&&pathsVisible&&ready()&&pair.tracks.features.some(f=>f.geometry.coordinates.length>=2)&&map.ready&&!document.hidden&&!motion?.matches&&Boolean(root.requestAnimationFrame);}
 function syncFlow(){
  stopFlow();if(!canAnimate())return;lastPaint=0;
  const tick=time=>{
   if(!canAnimate()||!map.gl.getLayer('rm-smoke-flow')){stopFlow();return;}
   if(time-lastPaint>=80){map.gl.setPaintProperty('rm-smoke-flow','line-dasharray',flowDash(time%1800/1800*12));lastPaint=time;}
   animation=root.requestAnimationFrame(tick);
  };
  animation=root.requestAnimationFrame(tick);
 }
 function renderMap(){
  stopFlow();
  if(!map.ready)return;const gl=map.gl;
  if(!active()){for(const id of layers)if(gl.getLayer(id))gl.setLayoutProperty(id,'visibility','none');return;}
  const surface=ready()?pair.surface:empty(),tracks=ready()&&pathsVisible?{type:'FeatureCollection',features:pair.tracks.features.filter(f=>f.geometry.coordinates.length>=2)}:empty(),arrows=trackArrows(ready()&&pathsVisible?pair.tracks:null);
  for(const [id,data] of [['rm-smoke-surface-data',surface],['rm-smoke-track-data',tracks],['rm-smoke-arrow-data',arrows]]){
   if(gl.getSource(id))gl.getSource(id).setData(data);else gl.addSource(id,{type:'geojson',data});
  }
  const before=gl.getStyle().layers.find(l=>l.type==='symbol'&&!layers.includes(l.id))?.id;
  if(!gl.getLayer(layers[0]))gl.addLayer({id:layers[0],type:'fill',source:'rm-smoke-surface-data',paint:{'fill-opacity':.55,'fill-color':['match',['get','concentration_band'],1,colours[0],2,colours[1],3,colours[2],4,colours[3],5,colours[4],6,colours[5],colours[0]]}},before);
  if(!gl.getLayer(layers[1]))gl.addLayer({id:layers[1],type:'line',source:'rm-smoke-surface-data',paint:{'line-color':'#986260','line-width':.35,'line-opacity':.5}},before);
  if(!gl.getLayer('rm-smoke-glow'))gl.addLayer({id:'rm-smoke-glow',type:'line',source:'rm-smoke-track-data',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#aa8ac7','line-width':6,'line-opacity':.2,'line-blur':2}});
  if(!gl.getLayer('rm-smoke-tracks'))gl.addLayer({id:'rm-smoke-tracks',type:'line',source:'rm-smoke-track-data',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#80669e','line-width':1.2,'line-opacity':.5}});
  if(!gl.getLayer('rm-smoke-flow'))gl.addLayer({id:'rm-smoke-flow',type:'line',source:'rm-smoke-track-data',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#c8e9ed','line-width':2.1,'line-opacity':.95,'line-dasharray':flowDash(0),'line-dasharray-transition':{duration:0,delay:0}}});
  if(!gl.hasImage('rm-smoke-chevron')){
   const canvas=document.createElement('canvas');canvas.width=24;canvas.height=24;const ctx=canvas.getContext('2d');
   const ink=ctx.createLinearGradient(7,18,16,5);ink.addColorStop(0,'#6aaec0');ink.addColorStop(1,'#79569c');
   ctx.beginPath();ctx.moveTo(6,16);ctx.lineTo(12,7);ctx.lineTo(18,16);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#ffffff';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle=ink;ctx.lineWidth=2.6;ctx.stroke();gl.addImage('rm-smoke-chevron',ctx.getImageData(0,0,24,24));
  }
  if(!gl.getLayer('rm-smoke-arrows'))gl.addLayer({id:'rm-smoke-arrows',type:'symbol',source:'rm-smoke-arrow-data',layout:{'icon-image':'rm-smoke-chevron','icon-size':.75,'icon-rotate':['get','bearing'],'icon-rotation-alignment':'map','icon-allow-overlap':false,'icon-ignore-placement':true}});
  for(const id of surfaceLayers)gl.setLayoutProperty(id,'visibility','visible');
  for(const id of pathLayers)gl.setLayoutProperty(id,'visibility',pathsVisible?'visible':'none');
  syncFlow();
 }
 function status(){
  const text=[];if(loading)text.push('กำลังโหลดควัน ณ เวลาที่เลือก…');
  if(!manifest)text.push('ข้อมูลควันยังไม่พร้อม');
  if(warning||manifest?.refresh_warning)text.push('ใช้ชุดควันเดิมตามเวลาต้นทาง');
  if(popupWarning)text.push(popupWarning);
  if(manifest&&Date.now()>stamp(manifest.frames.at(-1).valid_time_utc))text.push('ชุดควันเก่ากว่าช่วงพยากรณ์ปัจจุบัน');
  if(ready()&&pair.surface.display_state!=='available')text.push(pair.surface.display_state==='below_display_threshold'?'ควันต่ำกว่าเกณฑ์แสดงผล 1 µg/m³':'ไม่มีควันที่ต้นทางคำนวณในเฟรมนี้');
  if(ready()&&!text.length)text.push('ควันจากแหล่งไฟตามแบบจำลอง'+(pathsVisible?' · เส้นทางตัวแทน '+pair.tracks.features.length+' เส้น':''));
  return text.join(' · ');
 }
 function refresh(){
  if(!active())return Promise.resolve();if(pending)return pending;
  pending=(async()=>{
   try{
    const index=await json('data/live/smoke.json?t='+Date.now());if(!/^data\/live\/smoke\/runs\/[a-f0-9]{20}\/manifest\.json$/.test(index.manifest))throw Error('Invalid smoke pointer');
    if(index.manifest!==indexPath){manifest=validateManifest(await json(index.manifest));indexPath=index.manifest;pair=null;pairTime=null;}
    warning=index.warning||'';
    if(followNow||!frame())selected=stamp(initialFrame(manifest).valid_time_utc);
    if(pairTime!==selected||!ready())await loadFrame();else{renderMap();notify();}
   }catch(error){warning='source_unavailable';notify();}
   finally{pending=null;}
  })();return pending;
 }
 function select(value){const f=manifest?.frames.find(f=>stamp(f.valid_time_utc)===Number(value));if(!f)return;selected=stamp(f.valid_time_utc);followNow=false;return loadFrame();}
 function now(){followNow=true;if(manifest){selected=stamp(initialFrame(manifest).valid_time_utc);return loadFrame();}}
 function detailHTML(){
  return `<div class="air-detail smoke-detail"><p class="eyebrow">GFAS / NOAA GFS · ระบบควนเคร็ง</p><h3>ควัน PM₂.₅ · ระดับ 2 เมตร</h3><p>${selected?esc(bangkokTime(new Date(selected).toISOString())):'กำลังโหลดข้อมูล…'} · ${frame()?'+'+frame().forecast_hour+' ชม.':''}</p><p>ค่าควันจากแหล่งไฟตามแบบจำลอง · ความเข้มข้น µg/m³ · เปิดเส้นทิศทางควันเพิ่มได้จากแถบเวลา</p><button class="popup-button" data-open-air-timeline="smoke">เลือกเวลาควัน / พยากรณ์</button><p class="muted">${esc(status())}</p><p>แบบจำลองเชิงทดลองจาก GFAS / GFS · ค่าควันระดับรับสัมผัส 2 เมตร · เส้นทางอาศัยลมผิวพื้นจากต้นทาง</p><p class="muted">เส้นไหลใช้บอกทิศทาง การเคลื่อนไหวบนจอไม่ใช่ความเร็วลม</p><details><summary>ที่มาข้อมูล</summary><p>ผลควันเป็นส่วนจากแหล่งไฟที่ต้นทางคำนวณ ไม่ใช่ค่าฝุ่นรวมในอากาศ และไม่ได้นำไปบวกกับ ET หรือ Air4Thai</p><p>รอบควัน ${esc(manifest?bangkokTime(manifest.reference_time_utc):'—')} · ช่วงพยากรณ์ 0–72 ชม. · พื้นที่คำนวณ 5 กม.</p><p>เส้นทาง ${number(manifest?.display_source_count,0)} เส้นตัวแทนจาก FIRMS เป็นเส้นทางติดตามการเคลื่อนที่ ไม่มีการกำหนดมวลฝุ่นให้จุดความร้อน</p><a href="https://rachane16.github.io/kuan-kreng-monitoring-platform/#smoke" target="_blank" rel="noopener">เปิดระบบควนเคร็ง</a></details></div>`;
 }
 function inspect(point){
  if(!active()||!ready()||!map.ready)return null;const gl=map.gl,p=gl.project([point.lng,point.lat]);
  const ids=['rm-smoke-surface',...(pathsVisible?['rm-smoke-tracks','rm-smoke-arrows']:[])].filter(id=>gl.getLayer(id));
  const hits=gl.queryRenderedFeatures([[p.x-4,p.y-4],[p.x+4,p.y+4]],{layers:ids});
  const track=hits.find(f=>f.layer.id!==layers[0]);
  if(track)return `<h3>ทิศทางการเคลื่อนที่ของควัน</h3><p>เส้นทางตัวแทนจาก FIRMS · อาศัยลมจากต้นทาง</p><p>เวลาที่เลือก ${esc(bangkokTime(new Date(selected).toISOString()))}<br>เริ่มตรวจพบ ${esc(bangkokTime(track.properties.acquired_utc))}</p><p>เส้นทางไม่ใช่ค่าความเข้มข้นฝุ่น</p>`;
  const f=hits[0];if(!f)return null;const p2=f.properties;
  return `<h3>ควัน PM₂.₅ · ระดับ 2 เมตร</h3><p><strong>${number(Number(p2.concentration_lower_ugm3))}–${p2.concentration_upper_ugm3==null?'ขึ้นไป':number(Number(p2.concentration_upper_ugm3))} µg/m³</strong></p><p>เวลาควัน ${esc(bangkokTime(p2.valid_time_utc))}<br>ค่าจากแหล่งไฟตามแบบจำลอง GFAS / GFS · 5 กม.</p>`;
 }
 map.gl.on('style.load',renderMap);
 document.addEventListener?.('visibilitychange',syncFlow);motion?.addEventListener?.('change',syncFlow);
 root.smokeLayer={active,refresh,select,now,status,detailHTML,inspect,colours,pathsVisible:()=>pathsVisible,setPathsVisible(on){pathsVisible=Boolean(on);renderMap();notify();},times:()=>manifest?.frames.map(f=>stamp(f.valid_time_utc))||[],selected:()=>selected??Math.floor(Date.now()/HOUR)*HOUR,frame,busy:()=>loading,layerChanged(on,wasOn){if(on&&!wasOn){followNow=true;pathsVisible=false;}if(!on){generation++;loading=false;}renderMap();if(on)refresh();notify();}};
})(typeof window!=='undefined'?window:globalThis);
