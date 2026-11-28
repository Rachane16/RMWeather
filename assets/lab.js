'use strict';

(()=>{
 const el=id=>document.getElementById(id),dialog=el('lab-dialog'),entry=el('lab-open'),form=el('lab-login-form');
 const access=createLabAccess(),models=new Map(),names={ecmwf_ifs:'ECMWF IFS HRES',gfs_global:'NOAA GFS',icon_global:'DWD ICON',google_weathernext3_ensemble_mean:'WeatherNext 3 · Ensemble mean'};
 let revision=0,manifest=null,labMap=null,popup=null,timer=null,point={lng:100.5,lat:7.5},validTime=null,modelID='ecmwf_ifs',layer='rain',duration=24,accumStart=null;
 const date=t=>Number.isFinite(t)?new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t*1000)):'ไม่ทราบ';
 const value=(x,d=1)=>Number.isFinite(x)?x.toLocaleString('th-TH',{maximumFractionDigits:d}):'ไม่มีข้อมูล';
 const status=text=>{el('lab-status').textContent=text;if(el('lab-map-status'))el('lab-map-status').textContent=text;};
 const dashboard=document.createElement('section');dashboard.id='lab-dashboard';dashboard.hidden=true;dashboard.setAttribute('role','dialog');dashboard.setAttribute('aria-label','RMWeather LAB แผนที่ทดลอง');dashboard.setAttribute('aria-modal','true');dashboard.tabIndex=-1;
 dashboard.innerHTML=`<div id="lab-map" aria-label="แผนที่พยากรณ์ทดลอง"></div>
  <header class="lab-topbar"><div><strong><img src="assets/rmweather-logo.png" alt="RMWeather"><span>LAB</span></strong><small>ทดลอง · ข้อมูลส่วนตัว · เวลาไทย</small></div><div class="lab-top-actions"><button id="lab-account" type="button" aria-label="บัญชี / อัปเดต">บัญชี</button><button id="lab-return" type="button" aria-label="กลับหน้าสาธารณะ">กลับหน้าเว็บ</button></div></header>
  <aside class="lab-controls"><div class="lab-control-title"><h2>ชั้นข้อมูลทดลอง</h2><button id="lab-controls-toggle" type="button" aria-expanded="true" aria-label="ย่อหรือขยายตัวเลือก LAB">−</button></div><div id="lab-control-body">
   <label>แบบจำลอง<select id="lab-model">${Object.entries(names).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label>
   <label>ข้อมูล<select id="lab-layer"><option value="rain">พยากรณ์ฝน · mm/h</option><option value="accumulation">ฝนสะสม · mm</option><option value="probability">โอกาสฝน · ECMWF ENS · %</option><option value="wind">ความเร็วลม 10 ม. · km/h</option></select></label>
   <label id="lab-rain-option">ช่วงเฉลี่ยฝน<select id="lab-rain-hours"><option value="1">1 ชั่วโมง</option><option value="3">3 ชั่วโมง</option></select></label>
   <div id="lab-accum-options" hidden><label>ระยะสะสม<select id="lab-duration">${[3,6,12,24,48,72,168].map(h=>`<option value="${h}" ${h===24?'selected':''}>${h===168?'7 วัน':h+' ชั่วโมง'}</option>`).join('')}</select></label><label>เริ่มสะสม<select id="lab-accum-start"></select></label></div>
   <label class="lab-check"><input id="lab-wind-on" type="checkbox">ลมเคลื่อนไหวของโมเดลนี้</label><label class="lab-check"><input id="lab-wind-colour" type="checkbox">แถบสีความเร็วลมร่วมกับฝน</label>
   <label class="lab-check"><input id="lab-radar-reference" type="checkbox">ภาพเรดาร์ TMD อ้างอิง</label><p id="lab-reference-time" hidden></p>
   <p id="lab-model-meta"></p><p id="lab-map-status" role="status" aria-live="polite"></p>
   <div class="lab-button-pair"><button id="lab-compare-open" type="button">เปรียบเทียบ 4 โมเดล</button><button id="lab-validation-open" type="button">ตรวจสอบกับสถานี</button></div>
   <a href="https://open-meteo.com/" target="_blank" rel="noopener">ข้อมูล Open-Meteo · CC BY 4.0</a>
  </div></aside>
  <div class="lab-map-zoom"><button id="lab-region" type="button" aria-label="กลับพื้นที่ทดลอง">⌖</button><button id="lab-zoom-in" type="button" aria-label="ขยายแผนที่ LAB">+</button><button id="lab-zoom-out" type="button" aria-label="ย่อแผนที่ LAB">−</button></div>
  <footer class="lab-bottom"><section id="lab-clock"><div id="lab-clock-details"><div><strong id="lab-clock-model"></strong><button id="lab-clock-min" type="button" aria-label="ย่อแถบเวลา LAB">−</button></div><p id="lab-valid-time"></p><p id="lab-interval"></p><label>ความเร็ว<select id="lab-speed"><option value="1400">ช้า</option><option value="900" selected>ปกติ</option><option value="450">เร็ว</option></select></label><button id="lab-now" type="button">ช่วงปัจจุบัน</button></div>
   <div class="lab-playback"><button id="lab-prev" type="button" aria-label="เฟรมก่อนหน้า">‹</button><button id="lab-play" type="button" aria-label="เล่นข้อมูล LAB">▶</button><button id="lab-next" type="button" aria-label="เฟรมถัดไป">›</button><input id="lab-slider" type="range" min="0" max="0" value="0" aria-label="เวลาพยากรณ์ LAB"><time id="lab-mini-time"></time><button id="lab-clock-expand" type="button" hidden aria-label="ขยายแถบเวลา LAB">+</button></div></section>
   <section id="lab-legend" aria-label="เกณฑ์สี LAB"></section></footer>
  <section id="lab-analysis" hidden><header><h2 id="lab-analysis-title">เปรียบเทียบโมเดล</h2><button id="lab-analysis-close" type="button" aria-label="ปิดการวิเคราะห์">×</button></header><div id="lab-analysis-content"></div></section>`;
 document.body.append(dashboard);
 function stop(){if(timer)clearInterval(timer);timer=null;el('lab-play').textContent='▶';el('lab-play').setAttribute('aria-label','เล่นข้อมูล LAB');}
 function exitMap(){
  stop();popup?.remove();popup=null;labMap?.wind?.destroy();labMap?.gl.remove();labMap=null;dashboard.hidden=true;
  document.body.classList.remove('lab-active');document.querySelectorAll('[data-lab-inert]').forEach(n=>{n.inert=false;delete n.dataset.labInert;});
  if(typeof map!=='undefined'&&map.wind)map.wind.canvas.hidden=false;
  el('lab-analysis').hidden=true;el('lab-analysis-content').replaceChildren();el('lab-model-meta').textContent='';el('lab-legend').replaceChildren();
 }
 function clearView(){
  ++revision;manifest=null;models.clear();exitMap();el('lab-private-content').replaceChildren();form.hidden=false;el('lab-workspace').hidden=true;
  el('lab-password').value='';entry.classList.remove('active');entry.setAttribute('aria-pressed','false');validTime=null;accumStart=null;
  for(const id of ['lab-clock-model','lab-valid-time','lab-interval','lab-mini-time','lab-map-status'])el(id).textContent='';
  el('lab-reference-time').textContent='';
  el('lab-accum-start').replaceChildren();el('lab-slider').max=0;el('lab-slider').value=0;
 }
 access.onChange((identity,reason)=>{
  if(identity){form.hidden=true;el('lab-workspace').hidden=false;entry.classList.add('active');entry.setAttribute('aria-pressed','true');}
  else{clearView();if(reason==='expired'){status('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');if(!dialog.open)dialog.showModal();}}
 });
 function openMap(){
  if(labMap)return;
  dashboard.hidden=false;document.body.classList.add('lab-active');
  for(const node of document.body.children)if(node!==dashboard&&node!==dialog&&!['SCRIPT','STYLE','SVG'].includes(node.tagName)&&!node.inert){node.inert=true;node.dataset.labInert='true';}
  if(typeof map!=='undefined'&&map.wind)map.wind.canvas.hidden=true;
  labMap=new WeatherMap('lab-map',{isolated:true});
  // The LAB owns its camera, overlays and wind. Copy only the public basemap.
  const style=JSON.parse(JSON.stringify(map.gl.getStyle()));style.layers=style.layers.filter(l=>!l.id.startsWith('rm-'));
  for(const key of Object.keys(style.sources))if(key.startsWith('rm-'))delete style.sources[key];
  delete style.terrain;labMap.gl.setStyle(style);labMap.gl.fitBounds([[96,4.5],[105,12]],{padding:innerWidth<700?35:{top:50,bottom:100,left:330,right:45},duration:0});
  labMap.gl.on('style.load',()=>render());labMap.onMapClick=p=>{point={lng:p.lng,lat:p.lat};showPoint();if(!el('lab-analysis').hidden&&el('lab-analysis').dataset.kind==='compare')renderComparison();};
  dashboard.focus();
  if(innerWidth<700){el('lab-control-body').hidden=true;el('lab-controls-toggle').textContent='+';el('lab-controls-toggle').setAttribute('aria-expanded','false');dashboard.querySelector('.lab-controls').classList.add('is-mini');}
 }
 async function readModel(item,version){
  const data=await access.json(item.file,manifest.snapshot);if(version!==revision||!access.current())return;
  LabData.validate(data);if(data.model_id!==item.id||data.collected_at!==item.collected_at)throw Error('ข้อมูลต่างรุ่น กรุณาตรวจสถานะ LAB ใหม่');
  models.set(item.id,data);
 }
 async function loadManifest(){
  const version=++revision;status('กำลังตรวจสิทธิ์และโหลด LAB…');await access.validate();
  const result=await access.json('manifest.json');if(version!==revision||!access.current())return;
  if(result.scope!=='lab'||result.schema_version!==1||!Array.isArray(result.datasets))throw Error('สถานะ LAB ไม่ถูกต้อง');
  manifest=result;models.clear();el('lab-private-content').textContent=`บัญชี ${access.current().username} · เซสชันถึง ${date(access.current().expires/1000)} น. · ${result.datasets.length} โมเดล`;
  if(!result.datasets.length){status('ยังไม่มีข้อมูล LAB · กดอัปเดตผ่าน workflow เมื่อโควตาเพียงพอ');return;}
  await ModelRainPalettes.ready();
  const results=await Promise.allSettled(result.datasets.map(item=>readModel(item,version)));
  if(version!==revision||!access.current())return;
  const failed=results.filter(r=>r.status==='rejected');
  if(!models.size)throw Error('โหลดข้อมูล LAB ไม่สำเร็จ กรุณาตรวจสถานะใหม่');
  if(!models.has(modelID))modelID=models.keys().next().value;
  dialog.close();openMap();syncModel();status(failed.length?`บางโมเดลไม่พร้อม · แสดง ${models.size} โมเดลที่โหลดสำเร็จ`:'LAB พร้อม · คลิกแผนที่เพื่อดูค่า ณ พิกัด');
 }
 function syncModel(){
  const probability=models.get('ecmwf_ifs')?.probability_definition;
  el('lab-layer').querySelector('option[value="probability"]').disabled=!probability;
  if(layer==='probability'&&!probability){layer='rain';el('lab-layer').value=layer;}
  const data=models.get(modelID);el('lab-model').value=modelID;
  for(const option of el('lab-model').options){option.disabled=!models.has(option.value)||(layer==='probability'&&option.value!=='ecmwf_ifs');option.textContent=layer==='probability'&&option.value==='ecmwf_ifs'?'ECMWF IFS ENS · 0.25°':names[option.value];}
  if(!data)return;
  if(!LabData.frame(data,validTime))validTime=data.frames.find(f=>f.time>=Date.now()/1000)?.time||data.frames.at(-1).time;
  el('lab-accum-start').replaceChildren(...data.frames.map(f=>{const o=document.createElement('option');o.value=f.start;o.textContent=date(f.start);return o;}));
  if(!data.frames.some(f=>f.start===accumStart))accumStart=data.frames[0].start;
  el('lab-accum-start').value=accumStart;render();
 }
 function texture(values,kind){
  if(!values||!values.some(Number.isFinite))return null;
  const g=models.get(modelID).grid,canvas=document.createElement('canvas');canvas.width=260;canvas.height=260;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(260,260),merc=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),north=merc(12),south=merc(4.5);
  for(let y=0;y<260;y++){
   const lat=(2*Math.atan(Math.exp(north+(south-north)*y/259))-Math.PI/2)*180/Math.PI;
   for(let x=0;x<260;x++)pixels.data.set(LabData.colour(developmentSample(values,g,96+9*x/259,lat),kind,ModelRainPalettes),(y*260+x)*4);
  }
  ctx.putImageData(pixels,0,0);return {image_url:canvas.toDataURL(),bounds:[[4.5,96],[12,105]]};
 }
 function field(){const d=models.get(modelID);if(!d)return null;return layer==='rain'?LabData.rain(d,validTime,Number(el('lab-rain-hours').value)):layer==='accumulation'?LabData.accumulate(d,accumStart,duration):layer==='probability'?LabData.frame(d,validTime)?.probability||null:LabData.wind(d,validTime);}
 function legendRow(label,kind,ticks){
  const row=document.createElement('div');row.className='lab-legend-row';const title=document.createElement('span');title.textContent=label;
  const gradient=document.createElement('div');gradient.className='lab-gradient';gradient.style.background='linear-gradient(90deg,'+(kind==='rain'?ModelRainPalettes.legend('LAB').stops:ticks.map(t=>{const c=LabData.colour(t===0?1e-8:t,kind,ModelRainPalettes);return `rgb(${c.slice(0,3).join(',')})`;})).join(',')+')';
  const labels=document.createElement('div');labels.className='lab-legend-ticks';ticks.forEach(t=>{const s=document.createElement('span');s.textContent=t;labels.append(s);});row.append(title,gradient,labels);return row;
 }
 function render(){
  const d=models.get(modelID),f=LabData.frame(d,validTime);if(!d||!f||!labMap||!access.current())return;
  const values=field();labMap.setRain(texture(values,layer),'lab-field');
  const windColour=el('lab-wind-colour').checked&&layer!=='wind';labMap.setRain(windColour?texture(LabData.wind(d,validTime),'wind'):null,'lab-wind-colour');
  labMap.setExperimentalWind(!document.hidden&&el('lab-wind-on').checked?developmentWind(f,d.grid):null);
  el('lab-rain-option').hidden=layer!=='rain';el('lab-accum-options').hidden=layer!=='accumulation';
  el('lab-slider').max=d.frames.length-1;el('lab-slider').value=d.frames.findIndex(x=>x.time===validTime);
  el('lab-valid-time').textContent=date(validTime)+' น. · '+(Number.isFinite(d.model_run_at)?'Lead +'+((validTime-d.model_run_at)/3600)+' ชม.':'Lead ไม่ทราบ (ต้นทางไม่แจ้งรอบโมเดล)');
  el('lab-clock-model').textContent=layer==='probability'?'ECMWF IFS ENS · โอกาสฝน':d.name;el('lab-mini-time').textContent=date(validTime);el('lab-mini-time').dateTime=new Date(validTime*1000).toISOString();
  el('lab-interval').textContent=layer==='accumulation'?`${date(accumStart)} – ${date(accumStart+duration*3600)} · สะสม ${duration} ชม.`:layer==='rain'?`${date(validTime-Number(el('lab-rain-hours').value)*3600)} – ${date(validTime)} · อัตราเฉลี่ย ${el('lab-rain-hours').value} ชม.`:layer==='probability'?'ECMWF ENS 0.25° · โอกาส >0.1 mm ในชั่วโมงก่อนหน้า':'ลม 10 เมตร ณ เวลาที่เลือก';
  const old=Date.now()/1000-d.collected_at>86400||manifest.datasets.find(item=>item.id===modelID)?.status==='stale';
  el('lab-model-meta').textContent=`${old?'ข้อมูลเก่า · ':''}เก็บ ${date(d.collected_at)} · ต้นทาง ${layer==='probability'?'ENS ≈25':d.native_resolution_km} กม. · กริดตัวอย่าง 0.75° ≈ 83 กม. · ${d.frames.length} ชม.\nรอบโมเดล ${date(d.model_run_at)} · API รายชั่วโมง อาจผ่านการแทรกเวลา; การไล่สีไม่เพิ่มความละเอียด`;
  const labels={rain:`ฝนเฉลี่ย ${el('lab-rain-hours').value} ชม. · mm/h`,accumulation:`ฝนสะสม ${duration} ชม. · mm`,probability:'โอกาสฝน >0.1 mm / 1 ชม. · %',wind:'ความเร็วลม 10 ม. · km/h'};
  const ticks={rain:[0,.6,3,12,50,200],accumulation:[0,10,25,50,100,200,400],probability:[0,20,40,60,80,100],wind:[0,10,25,40,60,100]};
  el('lab-legend').replaceChildren(legendRow(labels[layer],layer,ticks[layer]));if(windColour)el('lab-legend').append(legendRow(labels.wind,'wind',ticks.wind));
  const reference=el('lab-radar-reference').checked,frames=typeof datasets!=='undefined'?datasets.radargis?.products?.find(p=>p.id==='dbz')?.frames||[]:[],radar=frames.filter(f=>Number.isFinite(Date.parse(f.frame_time))).at(-1);
  labMap.setRain(reference&&radar?radar:null,'lab-reference');el('lab-reference-time').hidden=!reference;
  if(reference){
   el('lab-reference-time').textContent=radar?`เรดาร์ ${date(Date.parse(radar.frame_time)/1000)} · ${Math.abs(Date.parse(radar.frame_time)/1000-validTime)<=900?'เวลาห่างไม่เกิน 15 นาที':'เวลาต่างจากพยากรณ์'} · อ้างอิงตำแหน่งฝนเท่านั้น ไม่แปลง dBZ เป็น mm`:'ภาพเรดาร์ TMD ยังไม่พร้อมในแคชสาธารณะ';
   if(radar){const key=precipitationKey('radargis',{id:'dbz'}),row=document.createElement('div');row.className='lab-legend-row';const title=document.createElement('span');title.textContent=key.label+' · ภาพอ้างอิง';const bar=document.createElement('div');bar.className='lab-gradient';bar.style.background='linear-gradient(90deg,'+key.stops.join(',')+')';const levels=document.createElement('div');levels.className='lab-legend-ticks';key.ticks.forEach(t=>{const s=document.createElement('span');s.textContent=t;levels.append(s);});row.append(title,bar,levels);el('lab-legend').append(row);}
  }
  if(!values?.some(Number.isFinite))status(layer==='accumulation'?'ข้อมูลไม่ครบช่วงสะสมที่เลือก · พื้นที่ไม่มีข้อมูลโปร่งใส':'ไม่มีข้อมูลชนิดนี้ในช่วงที่เลือก');
  else status((old?'ข้อมูลเก่า · ':'')+'ทดลอง · ค่าแผนที่เป็นการประมาณระหว่างกริด · เวลาไทย');
  if(popup)showPoint();
  if(!el('lab-analysis').hidden&&el('lab-analysis').dataset.kind==='compare')renderComparison();
 }
 function sample(values,d){return values?developmentSample(values,d.grid,point.lng,point.lat):null;}
 function showPoint(){
  const d=models.get(modelID),f=LabData.frame(d,validTime);if(!d||!f)return;const previous=popup;popup=null;previous?.remove();
  const u=sample(f.u,d),v=sample(f.v,d),speed=Number.isFinite(u)&&Number.isFinite(v)?Math.hypot(u,v)*3.6:null,dir=speed>0?(Math.atan2(-u,-v)*180/Math.PI+360)%360:null;
  const amount=sample(field(),d),unit=layer==='rain'?'mm/h':layer==='accumulation'?'mm':layer==='probability'?'%':'km/h';
  const node=document.createElement('div');node.className='lab-point';const h=document.createElement('h3');h.textContent=layer==='probability'?'ECMWF IFS ENS · >0.1 mm / 1 ชม.':d.name;
  const p=document.createElement('p');p.textContent=date(validTime)+' น.';const n=document.createElement('strong');n.textContent=value(amount)+' '+unit;
  const wind=document.createElement('p');wind.textContent=`ลม${layer==='probability'?' HRES':''} ${value(speed)} km/h · จากทิศ ${value(dir,0)}°`;
  node.append(h,p,n,wind);const next=new maplibregl.Popup({maxWidth:'260px',className:'lab-popup'}).setLngLat(point).setDOMContent(node).addTo(labMap.gl);popup=next;next.on('close',()=>{if(popup===next)popup=null;});
 }
 function step(delta){const frames=models.get(modelID)?.frames||[];if(!frames.length)return;const i=frames.findIndex(f=>f.time===validTime);validTime=frames[(i+delta+frames.length)%frames.length].time;if(layer==='accumulation'){accumStart=validTime-3600;el('lab-accum-start').value=accumStart;}render();}
 function play(){if(timer){stop();return;}el('lab-clock').classList.add('is-mini');el('lab-clock-expand').hidden=false;el('lab-play').textContent='Ⅱ';el('lab-play').setAttribute('aria-label','หยุดข้อมูล LAB');timer=setInterval(()=>{if(!document.hidden)step(1);},Number(el('lab-speed').value));}
 function renderComparison(){
  const root=el('lab-analysis-content');root.replaceChildren();
  const p=document.createElement('p');p.textContent=`พิกัด ${point.lat.toFixed(3)}, ${point.lng.toFixed(3)} · ${date(validTime)} · เปรียบเทียบ Valid time เดียวกัน · กดแผนที่เปลี่ยนพิกัด`;root.append(p);
  const table=document.createElement('table'),head=document.createElement('thead');head.innerHTML='<tr><th>โมเดล</th><th>ฝน 1 ชม. mm</th><th>ลม km/h</th><th>24 ชม. mm</th><th>48 ชม. mm</th><th>72 ชม. mm</th></tr>';table.append(head);
  const body=document.createElement('tbody'),columns=Array.from({length:5},()=>[]),start=validTime-3600;
  for(const [id,name] of Object.entries(names)){
   const d=models.get(id),f=LabData.frame(d,validTime),values=d?[sample(f?.rain,d),sample(LabData.wind(d,validTime),d),...[24,48,72].map(h=>sample(LabData.accumulate(d,start,h),d))]:Array(5).fill(null);
   const tr=document.createElement('tr');const label=document.createElement('th');label.textContent=name;if(d){const meta=document.createElement('small');meta.textContent='เก็บ '+date(d.collected_at)+' · รอบ '+date(d.model_run_at);meta.style.display='block';meta.style.fontWeight='400';label.append(meta);}tr.append(label);
   values.forEach((x,k)=>{columns[k].push(x);const td=document.createElement('td');td.textContent=value(x);tr.append(td);});body.append(tr);
  }
  for(const [key,label] of [['mean','เฉลี่ย'],['min','ต่ำสุด'],['max','สูงสุด'],['sd','ส่วนเบี่ยงเบน'],['count','จำนวนโมเดล']]){
   const tr=document.createElement('tr');const th=document.createElement('th');th.textContent=label;tr.append(th);columns.forEach(c=>{const td=document.createElement('td');td.textContent=value(LabData.stats(c)[key]);tr.append(td);});body.append(tr);
  }
  table.append(body);const scroll=document.createElement('div');scroll.className='lab-table-scroll';scroll.append(table);root.append(scroll);
  const svgNS='http://www.w3.org/2000/svg',svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 560 160');svg.setAttribute('role','img');svg.setAttribute('aria-label','กราฟฝนรายชั่วโมง 24 ชั่วโมงหลังเวลาที่เลือก');
  const series=Object.keys(names).map(id=>{const d=models.get(id);return Array.from({length:24},(_,i)=>d?sample(LabData.frame(d,validTime+i*3600)?.rain,d):null);});
  const max=Math.max(1,...series.flat().filter(Number.isFinite));const colours=['#138678','#e08630','#397ac1','#9d4baf'];
  series.forEach((values,k)=>{let segment=[];const draw=()=>{if(segment.length>1){const line=document.createElementNS(svgNS,'polyline');line.setAttribute('points',segment.join(' '));line.setAttribute('fill','none');line.setAttribute('stroke',colours[k]);line.setAttribute('stroke-width','2');svg.append(line);}segment=[];};values.forEach((x,i)=>{if(!Number.isFinite(x)){draw();return;}segment.push(`${30+i*22},${135-x/max*110}`);});draw();});
  const axis=document.createElementNS(svgNS,'text');axis.setAttribute('x','30');axis.setAttribute('y','155');axis.setAttribute('fill','currentColor');axis.setAttribute('font-size','12');axis.textContent=`ฝนรายชั่วโมง · 0–${value(max)} mm · ${date(validTime)} ถึง ${date(validTime+23*3600)}`;svg.append(axis);root.append(svg);
  const key=document.createElement('p');key.className='lab-chart-key';Object.values(names).forEach((name,k)=>{const span=document.createElement('span');span.style.color=colours[k];span.textContent=name;key.append(span);});root.append(key);
  const note=document.createElement('p');note.textContent='ฝนสะสมเริ่มจากต้นชั่วโมงที่เลือก · ช่วงไม่ครบแสดงไม่มีข้อมูล · Model spread ไม่ใช่โอกาสฝนหรือคะแนนความแม่นยำ · เวลาเก็บแต่ละโมเดลอาจต่างกัน รอบจริงไม่เปิดเผย';root.append(note);
 }
 function validation(){
  const root=el('lab-analysis-content');root.innerHTML=`<p>ตรวจฝนสะสมกับสถานีวัดฝนหน่วย mm ในช่วงเวลาเดียวกัน รับเฉพาะพยากรณ์ที่เก็บก่อนเริ่มช่วงตรวจวัด ไม่ใช้ dBZ เป็น mm</p>
   <label>นำเข้า CSV สถานี<input id="lab-gauge-file" type="file" accept=".csv,text/csv"></label><p>คอลัมน์: latitude,longitude,start,end,observed_mm · เวลา ISO 8601 พร้อม Z หรือ +07:00</p>
   <label>หรือวางข้อความ CSV<textarea id="lab-gauge-text" rows="4" maxlength="1048576" spellcheck="false" placeholder="latitude,longitude,start,end,observed_mm"></textarea></label><button id="lab-gauge-check" type="button">ตรวจสอบ CSV ที่วาง</button>
   <p id="lab-validation-result" role="status"></p><details><summary>เก็บหรือนำเข้าพยากรณ์ย้อนหลัง</summary>
   <button id="lab-export" type="button">ดาวน์โหลดพยากรณ์รอบนี้</button><label>นำเข้าพยากรณ์ LAB ที่เก็บไว้<input id="lab-archive-file" type="file" accept=".json,application/json"></label>
   <p>หากแอปเปิดไฟล์ไม่ได้ ใช้การวางข้อความแทน ข้อมูลประมวลผลในเครื่องและไม่ส่งขึ้นเซิร์ฟเวอร์</p><label>วางพยากรณ์ LAB รูปแบบ JSON<textarea id="lab-archive-text" rows="4" maxlength="8388608" spellcheck="false"></textarea></label><button id="lab-archive-read" type="button">อ่านพยากรณ์ที่วาง</button>
   <label>เก็บพยากรณ์หนึ่งโมเดล<select id="lab-export-model"></select></label><button id="lab-copy-forecast" type="button">คัดลอกพยากรณ์หนึ่งโมเดล</button><label id="lab-copy-fallback" hidden>ข้อความพยากรณ์สำหรับคัดลอก<textarea id="lab-copy-text" rows="4" readonly></textarea></label></details>`;
  const version=revision,alive=()=>version===revision&&access.current()&&!el('lab-analysis').hidden&&el('lab-analysis').dataset.kind==='validation';
  const report=message=>{if(alive())el('lab-validation-result').textContent=message;};let archives=[...models.values()];
  const exportModels=()=>el('lab-export-model').replaceChildren(...archives.map((d,i)=>{const option=document.createElement('option');option.value=i;option.textContent=d.name;return option;}));exportModels();
  const readArchive=text=>{if(!alive())return;archives=LabData.parseArchive(text);exportModels();report('อ่านพยากรณ์ที่เก็บไว้แล้ว เลือกไฟล์หรือวาง CSV สถานีเพื่อตรวจสอบ');};
  const checkCSV=text=>{if(!alive())return;const result=LabData.verifyGaugeCSV(archives,text,developmentSample);report(result.metrics.map(s=>`${s.name}: n=${s.count} · MAE ${value(s.mae)} · RMSE ${value(s.rmse)} · Bias ${value(s.bias)} mm`).join('\n')+`\nข้ามแถวรูปแบบผิด ${result.skipped} · ไม่นับคู่ที่ข้อมูลขาด เก็บหลังเริ่มเหตุการณ์ หรือยังไม่สิ้นสุดช่วงตรวจวัด`);};
  el('lab-export').onclick=()=>{if(!alive())return;const blob=new Blob([JSON.stringify({scope:'lab',exported_at:Date.now()/1000,models:archives})],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='RMWeather-LAB-forecast-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  el('lab-archive-file').onchange=async e=>{try{const file=e.target.files[0];if(!file||file.size>8*1024*1024)throw Error('ไฟล์ใหญ่เกิน 8 MiB');readArchive(await file.text());}catch(error){report(error.message);}};
  el('lab-gauge-file').onchange=async e=>{try{const file=e.target.files[0];if(!file||file.size>1024*1024)throw Error('CSV ใหญ่เกิน 1 MiB');checkCSV(await file.text());}catch(error){report(error.message);}};
  el('lab-gauge-check').onclick=()=>{try{checkCSV(el('lab-gauge-text').value);}catch(error){report(error.message);}};
  el('lab-archive-read').onclick=()=>{try{readArchive(el('lab-archive-text').value);}catch(error){report(error.message);}};
  el('lab-copy-forecast').onclick=async()=>{
   if(!alive())return;const d=archives[Number(el('lab-export-model').value)],text=JSON.stringify({scope:'lab',exported_at:Date.now()/1000,models:[d]});
   try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(text);report('คัดลอกพยากรณ์ '+d.name+' แล้ว บันทึกไว้เพื่อตรวจสอบหลังเหตุการณ์');}
   catch{if(alive()){el('lab-copy-fallback').hidden=false;el('lab-copy-text').value=text;report('อุปกรณ์ไม่อนุญาตคัดลอกอัตโนมัติ ใช้เมนูเลือกทั้งหมดและคัดลอกในช่องข้อความได้');}}
  };
 }
 entry.addEventListener('click',()=>{if(!dialog.open)dialog.showModal();el('lab-password').value='';if(access.current())loadManifest().catch(e=>status(e.message));else{clearView();status('เข้าสู่ระบบด้วยบัญชี LAB ที่ตั้งค่าไว้');el('lab-username').focus();}});
 el('lab-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
 dialog.addEventListener('close',()=>{el('lab-password').value='';if(!access.current())access.clear();});
 form.addEventListener('submit',async e=>{e.preventDefault();const username=el('lab-username').value,password=el('lab-password').value;el('lab-password').value='';el('lab-login').disabled=true;try{await access.login(username,password);await loadManifest();}catch(error){status(error.message);}finally{el('lab-login').disabled=false;}});
 el('lab-refresh').onclick=()=>loadManifest().catch(e=>status(e.message));
 const logout=async()=>{try{await access.logout();status('ออกจาก LAB แล้ว');dialog.close();entry.focus();}catch(error){status(error.message);if(!dialog.open)dialog.showModal();}};
 el('lab-logout').onclick=logout;el('lab-return').onclick=logout;el('lab-account').onclick=async()=>{dialog.showModal();const version=revision;try{const health=await access.json('health.json',manifest?.snapshot);if(version!==revision||!access.current())return;const b=health.budget;if(b){const p=document.createElement('p');p.textContent=`งบวันที่ ${b.day} UTC · จอง Public ${b.public} + LAB ${b.lab} / ${b.day_limit} calls · LAB สูงสุด ${b.lab_day_limit}/วัน · เป็นค่าจองประมาณการ ไม่ใช่มิเตอร์ของผู้ให้บริการ`;el('lab-private-content').append(p);}}catch(error){status(error.message);}};
 el('lab-model').onchange=e=>{stop();modelID=e.target.value;syncModel();};
 el('lab-layer').onchange=e=>{layer=e.target.value;if(layer==='probability')modelID='ecmwf_ifs';syncModel();};
 el('lab-duration').onchange=e=>{duration=Number(e.target.value);render();};el('lab-accum-start').onchange=e=>{stop();accumStart=Number(e.target.value);validTime=accumStart+3600;render();};
 ['lab-wind-on','lab-wind-colour','lab-rain-hours','lab-radar-reference'].forEach(id=>el(id).onchange=render);
 el('lab-slider').oninput=e=>{stop();validTime=models.get(modelID).frames[Number(e.target.value)].time;if(layer==='accumulation'){accumStart=validTime-3600;el('lab-accum-start').value=accumStart;}render();};
 el('lab-prev').onclick=()=>{stop();step(-1);};el('lab-next').onclick=()=>{stop();step(1);};el('lab-play').onclick=play;
 el('lab-speed').onchange=()=>{if(timer){stop();play();}};el('lab-now').onclick=()=>{stop();validTime=null;syncModel();};
 el('lab-clock-min').onclick=()=>{el('lab-clock').classList.add('is-mini');el('lab-clock-expand').hidden=false;};el('lab-clock-expand').onclick=()=>{el('lab-clock').classList.remove('is-mini');el('lab-clock-expand').hidden=true;};
 el('lab-controls-toggle').onclick=e=>{const hidden=!el('lab-control-body').hidden;el('lab-control-body').hidden=hidden;e.target.textContent=hidden?'+':'−';e.target.setAttribute('aria-expanded',String(!hidden));dashboard.querySelector('.lab-controls').classList.toggle('is-mini',hidden);};
 el('lab-zoom-in').onclick=()=>labMap?.gl.zoomIn();el('lab-zoom-out').onclick=()=>labMap?.gl.zoomOut();el('lab-region').onclick=()=>labMap?.gl.fitBounds([[96,4.5],[105,12]],{padding:40});
 el('lab-compare-open').onclick=()=>{el('lab-analysis').hidden=false;el('lab-analysis').dataset.kind='compare';el('lab-analysis-title').textContent='เปรียบเทียบ 4 โมเดล';renderComparison();};
 el('lab-validation-open').onclick=()=>{el('lab-analysis').hidden=false;el('lab-analysis').dataset.kind='validation';el('lab-analysis-title').textContent='ตรวจสอบกับสถานีวัดฝน';validation();};el('lab-analysis-close').onclick=()=>{el('lab-analysis').hidden=true;el('lab-analysis-content').replaceChildren();};
 dashboard.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!el('lab-analysis').hidden){el('lab-analysis-close').click();return;}el('lab-account').click();}if(e.key==='Tab'){const items=[...dashboard.querySelectorAll('button,input,select,a')].filter(n=>!n.disabled&&n.getClientRects().length);if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus();}}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){labMap?.setExperimentalWind(null);}else if(access.current()&&labMap){access.validate().then(render).catch(e=>status(e.message));}});
 window.addEventListener('pagehide',()=>access.clear());
})();
