'use strict';
// Protected ECMWF forecasts and the Dev Beta map.
(()=>{
 const el=id=>document.getElementById(id),dialog=el('lab-dialog'),entry=el('lab-open'),form=el('lab-login-form'),access=createLabAccess();
 let revision=0,dataset=null,labMap=null,popup=null,timer=null,index=0,layer='rain',hours=24,start=null,point={lng:100.5,lat:7.5},view='forecast';
 const views={forecast:'แบบจำลอง',air:'เช็คฝุ่น'};
 const modelName='ECMWF IFS HRES';
 const date=t=>Number.isFinite(t)?new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t*1000)):'Unknown';
 const hourIndex=value=>Math.max(0,value.frames.findIndex(frame=>frame.time>Date.now()/1000));
 const status=text=>{el('lab-status').textContent=text;if(el('lab-map-status'))el('lab-map-status').textContent=text;};
 const dashboard=document.createElement('section');dashboard.id='lab-dashboard';dashboard.hidden=true;dashboard.tabIndex=-1;dashboard.setAttribute('role','dialog');dashboard.setAttribute('aria-modal','true');dashboard.setAttribute('aria-label','RMWeather Dev Beta แผนที่ทดลอง');
 dashboard.innerHTML=`<div id="lab-map" aria-label="แผนที่ ECMWF IFS"></div>
 <header class="lab-topbar"><div><strong><img src="assets/rmweather-logo.png" alt="RMWeather"><span>Dev Beta</span></strong><small id="lab-map-subtitle">ภาคใต้ตอนล่างและทะเล</small></div><div class="lab-top-actions"><button id="lab-account">ข้อมูล / บัญชี</button><button id="lab-return">กลับหน้าเว็บ</button></div></header>
 <aside class="lab-controls"><div class="lab-control-title"><h2 id="lab-model-title">ECMWF IFS HRES</h2><button id="lab-controls-toggle" aria-expanded="true" aria-controls="lab-control-body">−</button></div>
 <nav class="lab-view-tabs" aria-label="หมวดข้อมูล Dev Beta">${Object.entries(views).map(([id,title])=>`<button type="button" data-lab-view="${id}" aria-pressed="${id==='forecast'}">${title}</button>`).join('')}</nav>
 <div id="lab-control-body"><div id="lab-forecast-controls">
 <label>ข้อมูล<select id="lab-layer"><option value="rain">Rain Forecast · mm/h</option><option value="accumulation">Rain Accumulation · mm</option><option id="lab-probability" value="probability">Rain Probability · %</option></select></label>
 <div id="lab-accum-options" hidden><label>ระยะสะสม<select id="lab-duration">${[1,3,6,12,24,48,72].map(h=>`<option value="${h}" ${h===24?'selected':''}>${h} ชั่วโมง</option>`).join('')}</select></label><label>เวลาเริ่มสะสม<select id="lab-accum-start"></select></label><small>ผลรวมช่วงเวลาที่เลือก ไม่ใช่ยอดสะสมตั้งแต่ต้น forecast ทุกครั้ง</small></div>
 <p id="lab-model-meta"></p><p id="lab-map-status" role="status"></p><a id="lab-model-source" href="https://open-meteo.com/en/docs/ecmwf-api" target="_blank" rel="noopener">Open-Meteo · ECMWF · CC BY 4.0</a>
 </div><section id="lab-observations" hidden></section></div></aside>
 <div class="lab-map-zoom"><button id="lab-region" aria-label="กลับขอบเขต Dev Beta">⌖</button><button id="lab-zoom-in" aria-label="ขยายแผนที่ Dev Beta">+</button><button id="lab-zoom-out" aria-label="ย่อแผนที่ Dev Beta">−</button></div>
 <footer class="lab-bottom"><section id="lab-clock"><div id="lab-clock-details"><div><strong id="lab-clock-model">ECMWF IFS · 72 ชั่วโมง</strong><button id="lab-clock-min" aria-label="ย่อแถบเวลา Dev Beta">−</button></div><p id="lab-valid-time"></p><p id="lab-interval"></p><label>วันและเวลา (Bangkok)<select id="lab-time-select"></select></label><label>ความเร็ว<select id="lab-speed"><option value="1400">ช้า</option><option value="900" selected>ปกติ</option><option value="450">เร็ว</option></select></label><button id="lab-now">ช่วงปัจจุบัน</button></div>
 <div class="lab-playback"><button id="lab-prev" aria-label="เฟรมก่อนหน้า">‹</button><button id="lab-play" aria-label="เล่นข้อมูล Dev Beta">▶</button><button id="lab-next" aria-label="เฟรมถัดไป">›</button><input id="lab-slider" type="range" min="0" max="71" value="0" aria-label="เวลาพยากรณ์ Dev Beta"><time id="lab-mini-time"></time><button id="lab-clock-expand" hidden aria-label="ขยายแถบเวลา Dev Beta">+</button></div></section><section id="lab-legend" aria-label="เกณฑ์สี Dev Beta"></section></footer>`;
 document.body.append(dashboard);
 const observations=LabObservations.create(el('lab-observations'));
 const viewButtons=[...dashboard.querySelectorAll('[data-lab-view]')];
 function stop(){clearInterval(timer);timer=null;el('lab-play').textContent='▶';el('lab-play').setAttribute('aria-label','เล่นข้อมูล Dev Beta');}
 function exit(){stop();observations.cancel();observations.setMap(null);popup?.remove();popup=null;labMap?.wind?.destroy();labMap?.gl.remove();labMap=null;dashboard.hidden=true;document.body.classList.remove('lab-active');document.querySelectorAll('[data-lab-inert]').forEach(n=>{n.inert=false;delete n.dataset.labInert;});if(typeof map!=='undefined'&&map.wind)map.wind.canvas.hidden=false;}
 function clear(){revision++;dataset=null;view='forecast';point={lng:100.5,lat:7.5};exit();el('lab-private-content').replaceChildren();form.hidden=false;el('lab-workspace').hidden=true;el('lab-password').value='';entry.classList.remove('active');entry.setAttribute('aria-pressed','false');}
 access.onChange(identity=>{if(identity){form.hidden=true;el('lab-workspace').hidden=false;entry.classList.add('active');entry.setAttribute('aria-pressed','true');}else clear();});
 function values(){const f=dataset.frames[index];return layer==='rain'?f.rain:layer==='probability'?f.probability:LabData.accumulate(dataset,start,hours);}
 function texture(v){
  if(!v)return null;const g=dataset.grid,c=document.createElement('canvas');c.width=c.height=192;const ctx=c.getContext('2d'),p=ctx.createImageData(192,192);
  const merc=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),top=merc(g.north),bottom=merc(g.south);
  for(let y=0;y<192;y++){const lat=(2*Math.atan(Math.exp(top+(bottom-top)*y/191))-Math.PI/2)*180/Math.PI;for(let x=0;x<192;x++)p.data.set(LabData.colour(LabData.sample(v,g,g.west+(g.east-g.west)*x/191,lat),layer,ModelRainPalettes),(y*192+x)*4);}
  ctx.putImageData(p,0,0);return {image_url:c.toDataURL(),bounds:[[g.south,g.west],[g.north,g.east]]};
 }
 function showPoint(){if(!dataset||!labMap)return;const n=document.createElement('div'),h=document.createElement('strong'),t=document.createElement('p'),v=document.createElement('p'),amount=LabData.sample(values(),dataset.grid,point.lng,point.lat);h.textContent=layer==='probability'?'ECMWF IFS ENS 0.25°':modelName;t.textContent=layer==='accumulation'?date(start)+' – '+date(start+hours*3600):date(dataset.frames[index].start)+' – '+date(dataset.frames[index].time);v.textContent=Number.isFinite(amount)?amount.toFixed(2)+' '+(layer==='rain'?'mm/h':layer==='accumulation'?'mm':'%'):'Unavailable / นอกกริด';n.append(h,t,v);popup?.remove();popup=new maplibregl.Popup({maxWidth:'270px'}).setLngLat(point).setDOMContent(n).addTo(labMap.gl);}
 function renderLegend(){
  const row=document.createElement('div'), title=document.createElement('span');
  row.className='lab-legend-row';
  title.textContent=layer==='rain'?'Rain Forecast · mm/h':layer==='accumulation'?'Rain Accumulation · mm':'Rain Probability · %';
  row.append(title);
  const bands=LabData.bands(layer);
  if(bands){
   const legend=document.createElement('div');legend.className='lab-legend-bands';
   for(const [,range,colour] of bands){
    const bin=document.createElement('div'), mark=document.createElement('i'), label=document.createElement('span');
    mark.setAttribute('aria-hidden','true');
    mark.style.backgroundColor=`rgb(${colour.join(',')})`;
    label.textContent=range;
    bin.append(mark,label);legend.append(bin);
   }
   row.append(legend);
  }else if(layer==='accumulation'){
   const {gradient,ticks}=LabData.accumulationLegend(),bar=document.createElement('div');
   bar.className='lab-accumulation-gradient';
   bar.style.backgroundImage=gradient;
   ticks.forEach(tick=>{const label=document.createElement('span');label.textContent=tick;bar.append(label);});
   row.append(bar);
  }else{
   const ticks=[0,.6,3,12,50,200];
   const bar=document.createElement('div'), labels=document.createElement('div');
   bar.className='lab-gradient';labels.className='lab-legend-ticks';
   bar.style.background='linear-gradient(90deg,'+ticks.map(x=>`rgb(${LabData.colour(x||1e-8,layer,ModelRainPalettes).slice(0,3)})`).join(',')+')';
   ticks.forEach(x=>{const item=document.createElement('span');item.textContent=x;labels.append(item);});
   row.append(bar,labels);
  }
  el('lab-legend').replaceChildren(row);
 }
 function render(){
  if(view!=='forecast'||!dataset||!labMap||!access.current())return;const f=dataset.frames[index],v=values();labMap.setRain(texture(v),'lab-rain');
  el('lab-accum-options').hidden=layer!=='accumulation';el('lab-slider').value=index;el('lab-time-select').value=index;
  el('lab-mini-time').textContent=date(f.time)+' · '+(index+1)+'/'+dataset.frames.length;el('lab-valid-time').textContent=date(f.start)+' – '+date(f.time)+' น. · Bangkok';
  el('lab-interval').textContent=layer==='accumulation'?date(start)+' – '+date(start+hours*3600)+` · ผลรวม ${hours} ชั่วโมง`:layer==='probability'?'IFS ENS 0.25° · โอกาส >0.1 mm ในชั่วโมงก่อนหน้า':'ปริมาณในชั่วโมงก่อนหน้า ÷ 1h · mm/h';
  const state=LabData.freshness(dataset);
  el('lab-model-meta').textContent=`${dataset.provenance==='synthetic-fixture'?'ข้อมูลสังเคราะห์เพื่อทดสอบ — ไม่ใช่พยากรณ์จริง\n':''}${state} · เก็บ ${date(dataset.collected_at)}\nModel run: Unknown · ต้นทาง IFS ≈9 km / Probability ENS 0.25°\nSampling 22×20, dx ${dataset.grid.dx.toFixed(6)}°, dy ${dataset.grid.dy.toFixed(6)}° ≈30 km\n72 เฟรมรายชั่วโมง · ${date(dataset.forecast_window_start)} – ${date(dataset.forecast_window_end)}\nAPI รายชั่วโมง; exact run/temporal interpolation ไม่ได้รับการยืนยัน`;
  renderLegend();
  status(v?.some(Number.isFinite)?state+' · ทดลอง · Sampling ไม่เพิ่มความละเอียดต้นทาง':layer==='accumulation'?'Unavailable — ข้อมูลไม่ครบช่วงสะสม':'Unavailable — ไม่มีข้อมูลจริงของชั้นนี้');if(popup)showPoint();
 }
 function openMap(){
  dashboard.hidden=false;document.body.classList.add('lab-active');for(const n of document.body.children)if(n!==dashboard&&n!==dialog&&!['SCRIPT','STYLE','SVG'].includes(n.tagName)&&!n.inert){n.inert=true;n.dataset.labInert='true';}
  if(typeof map!=='undefined'&&map.wind)map.wind.canvas.hidden=true;labMap=new WeatherMap('lab-map',{isolated:true});
  const style=JSON.parse(JSON.stringify(map.gl.getStyle()));style.layers=style.layers.filter(l=>!l.id.startsWith('rm-'));for(const id of Object.keys(style.sources))if(id.startsWith('rm-'))delete style.sources[id];delete style.terrain;labMap.gl.setStyle(style);
  observations.setMap(labMap.gl);
  const fit=()=>{
   const g=dataset.grid,bounds=view==='forecast'?[[g.west,g.south],[g.east,g.north]]:[[97.1,5.5],[105.7,20.6]];
   labMap.gl.fitBounds(bounds,{padding:innerWidth<700?35:{top:80,bottom:view==='forecast'?150:45,left:view==='forecast'?330:405,right:40},duration:0});
  };
  labMap.gl.on('style.load',()=>{fit();render();});
  labMap.onMapClick=p=>{
   point=p;
   if(view==='forecast')showPoint();
   if(view==='air'){
    if(el('lab-control-body').hidden)el('lab-controls-toggle').click();
    observations.onMapClick(p);
   }
  };
  el('lab-region').onclick=fit;el('lab-zoom-in').onclick=()=>labMap.gl.zoomIn();el('lab-zoom-out').onclick=()=>labMap.gl.zoomOut();
  changeView(view,innerWidth>=700||view!=='forecast');dashboard.focus();
 }
 function changeView(next,expand=true){
  view=next;stop();popup?.remove();popup=null;
  const forecast=view==='forecast';
  viewButtons.forEach(control=>control.setAttribute('aria-pressed',String(control.dataset.labView===view)));
  dashboard.dataset.labView=view;
  el('lab-control-body').hidden=!expand;
  el('lab-controls-toggle').textContent=expand?'−':'+';
  el('lab-controls-toggle').setAttribute('aria-expanded',String(expand));
  el('lab-model-title').textContent=forecast?modelName:views[view];
  el('lab-map-subtitle').textContent=forecast?modelName+' · ภาคใต้ตอนล่างและทะเล':views[view];
  el('lab-map').setAttribute('aria-label','แผนที่ '+el('lab-map-subtitle').textContent);
  el('lab-forecast-controls').hidden=!forecast;el('lab-observations').hidden=forecast;
  dashboard.querySelector('.lab-bottom').hidden=!forecast;
  labMap.setRain(null,'lab-rain');el('lab-region').click();
  observations.open(view);render();
 }
 viewButtons.forEach(control=>{control.onclick=()=>{if(labMap&&access.current())changeView(control.dataset.labView);};});
 function useDataset(next){
  stop();dataset=next;
  const count=next.frames.length;
  index=hourIndex(next);start=next.frames[index].start;
  el('lab-slider').max=count-1;
  el('lab-clock-model').textContent=modelName+' · '+count+' ชั่วโมง';
  for(const id of ['lab-time-select','lab-accum-start']){el(id).replaceChildren(...next.frames.map((f,i)=>{const o=document.createElement('option');o.value=id==='lab-time-select'?i:f.start;o.textContent=date(id==='lab-time-select'?f.time:f.start);return o;}));}
  [...el('lab-duration').options].forEach(o=>o.disabled=Number(o.value)>count);
  if(hours>count){hours=[1,3,6,12,24,48,72].filter(h=>h<=count).at(-1);el('lab-duration').value=hours;}
  el('lab-accum-start').value=start;
  if(labMap){el('lab-region').click();render();}
 }
 async function load(){
  const version=++revision;await ModelRainPalettes.ready();await access.validate();
  const manifest=await access.json('manifest.json');
  if(manifest.scope!=='lab'||manifest.datasets?.length!==1||manifest.datasets[0].id!=='ecmwf_ifs')throw Error('LAB simplified dataset ยังไม่พร้อม');
  const next=LabData.validate(await access.json('forecast/ecmwf_ifs.json',manifest.snapshot,manifest.datasets[0].sha256));
  if(version!==revision||!access.current())return;
  dialog.close();exit();useDataset(next);openMap();
 }
 function select(i){if(!dataset)return;stop();const count=dataset.frames.length;index=(i+count)%count;start=dataset.frames[index].start;el('lab-accum-start').value=start;render();}
 entry.addEventListener('click',()=>{dialog.showModal();el('lab-password').value='';if(access.current())load().catch(e=>status(e.message));else{status('');el('lab-username').focus();}});
 el('lab-close').onclick=()=>dialog.close();form.addEventListener('submit',async e=>{e.preventDefault();const username=el('lab-username').value,password=el('lab-password').value;el('lab-password').value='';el('lab-login').disabled=true;try{await access.login(username,password);await load();}catch(e){status(e.message);}finally{el('lab-login').disabled=false;}});
 el('lab-refresh').onclick=()=>load().catch(e=>status(e.message));const logout=async()=>{try{await access.logout();dialog.close();entry.focus();}catch(e){status(e.message);}};el('lab-logout').onclick=logout;el('lab-return').onclick=logout;el('lab-account').onclick=()=>{dialog.showModal();status('ECMWF IFS · Model run Unknown · เวลาไทย · เก็บข้อมูลเฉพาะ Dev Beta');};
 el('lab-layer').onchange=e=>{layer=e.target.value;render();};el('lab-duration').onchange=e=>{hours=Number(e.target.value);render();};el('lab-accum-start').onchange=e=>{start=Number(e.target.value);render();};el('lab-slider').oninput=e=>select(Number(e.target.value));el('lab-time-select').onchange=e=>select(Number(e.target.value));
 el('lab-prev').onclick=()=>select(index-1);el('lab-next').onclick=()=>select(index+1);el('lab-now').onclick=()=>select(hourIndex(dataset));
 function play(){if(timer){stop();return;}el('lab-play').textContent='Ⅱ';timer=setInterval(()=>{if(!document.hidden&&access.current()){index=(index+1)%dataset.frames.length;start=dataset.frames[index].start;el('lab-accum-start').value=start;render();}},Number(el('lab-speed').value));}el('lab-play').onclick=play;el('lab-speed').onchange=()=>{if(timer){stop();play();}};
 el('lab-clock-min').onclick=()=>{el('lab-clock').classList.add('is-mini');el('lab-clock-expand').hidden=false;};el('lab-clock-expand').onclick=()=>{el('lab-clock').classList.remove('is-mini');el('lab-clock-expand').hidden=true;};el('lab-controls-toggle').onclick=e=>{el('lab-control-body').hidden=!el('lab-control-body').hidden;e.target.textContent=el('lab-control-body').hidden?'+':'−';e.target.setAttribute('aria-expanded',String(!el('lab-control-body').hidden));};
 dashboard.addEventListener('keydown',e=>{if(e.key==='Escape')el('lab-account').click();if(e.key==='Tab'){const items=[...dashboard.querySelectorAll('button,input,select,a')].filter(n=>!n.disabled&&n.getClientRects().length);if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus();}}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else if(dataset&&access.current())access.validate().then(render).catch(e=>{clear();status(e.message);});});window.addEventListener('pagehide',()=>access.clear());
})();
