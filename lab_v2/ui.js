'use strict';
// Installed only by an isolated preview. The Production entry never imports it.
function installV2Lab({session,host,getParentMap,request,finalConfig}){
 if(host?.id!=='lab-dashboard'||typeof session?.current!=='function'||typeof request!=='function')throw Error('Existing authenticated LAB required');
 if(finalConfig?.forecast_hours!==120||finalConfig.enabled!==false||finalConfig.budget?.runs_per_day_total!==4)throw Error('Disabled 120-hour Operational plan required');
 const entry=document.createElement('button');entry.type='button';entry.textContent='Forecast V2 · PoC';
 host.querySelector('.lab-top-actions').prepend(entry);
 let root=null,view=null,popup=null,revision=0,models=new Map(),manifest=null,selected='ecmwf_ifs',kind='rain',wind=true,inertSiblings=[],parentWindHidden=false;
 const dates=t=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t*1000));
 const name=id=>id==='ecmwf_ifs'?'ECMWF IFS · GRIB2 0.1°':'NOAA GFS · GRIB2 0.25°';
 const api=createV2Access({request,onClear:()=>close('V2 ถูกปิด เซสชันหมดอายุ หรือบริการไม่พร้อม')});
 const heartbeat=createV2Heartbeat({validate:()=>api.capabilities(),clear:()=>api.clear()});
 function close(message){
  const hadRoot=Boolean(root);++revision;heartbeat.stop();popup?.remove();popup=null;view?.setExperimentalWind(null);view?.wind?.destroy();view?.gl.remove();view=null;models.clear();manifest=null;root?.remove();root=null;
  inertSiblings.forEach(([n,previous])=>n.inert=previous);inertSiblings=[];
  const parent=getParentMap();if(hadRoot&&parent?.wind)parent.wind.canvas.hidden=parentWindHidden;
  if(!host.hidden)entry.focus();
  if(message&&session.current()){const status=host.querySelector('#lab-map-status');if(status)status.textContent=message;}
 }
 function checkSelection(bundle){
  const m=bundle.manifest;
  if(!Array.isArray(m.datasets)||!m.datasets.length||m.datasets.length>2||new Set(m.datasets.map(x=>x.id)).size!==m.datasets.length||m.datasets.some(x=>!['ecmwf_ifs','gfs_global'].includes(x.id))||!m.datasets.some(x=>x.id===bundle.dataset.model_id))throw Error('Invalid V2 model inventory');
  validateV2(bundle.dataset);return bundle;
 }
 function sample(values,g,lng,lat){
  const x=(lng-g.west)/g.step,y=(g.north-lat)/g.step;if(x<0||y<0||x>g.nx-1||y>g.ny-1)return null;
  const i=Math.floor(x),j=Math.floor(y),i2=Math.min(i+1,g.nx-1),j2=Math.min(j+1,g.ny-1),a=values[j*g.nx+i],b=values[j*g.nx+i2],c=values[j2*g.nx+i],d=values[j2*g.nx+i2];
  return [a,b,c,d].every(Number.isFinite)?(a*(1-(x-i))+b*(x-i))*(1-(y-j))+(c*(1-(x-i))+d*(x-i))*(y-j):null;
 }
 function texture(values,d){
  const g=d.grid,c=document.createElement('canvas');c.width=c.height=192;const ctx=c.getContext('2d'),p=ctx.createImageData(192,192);
  const west=g.west,east=west+(g.nx-1)*g.step,north=g.north,south=north-(g.ny-1)*g.step;
  if(east===west||north===south)return null;
  const merc=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)),top=merc(north),bottom=merc(south);
  for(let y=0;y<192;y++){const lat=(2*Math.atan(Math.exp(top+(bottom-top)*y/191))-Math.PI/2)*180/Math.PI;
   for(let x=0;x<192;x++)p.data.set(LabData.colour(sample(values,g,west+(east-west)*x/191,lat),kind,ModelRainPalettes),(y*192+x)*4);
  }
  ctx.putImageData(p,0,0);return {image_url:c.toDataURL(),bounds:[[south,west],[north,east]]};
 }
 function render(){
  const d=models.get(selected);if(!d||!view||!session.current())return;validateV2(d);
  const f=d.frames[0],field=v2Layer(d,kind),q=s=>root.querySelector(s);
  view.setRain(texture(field.values,d),'v2-rain');
  view.setExperimentalWind(wind&&!document.hidden?developmentWind({u:f.u,v:f.v},d.grid):null);
  q('[data-v2-time]').textContent=dates(f.start)+' – '+dates(f.time)+' น. · Bangkok';
  q('[data-v2-meta]').textContent=name(selected)+' · '+d.grid.nx+' × '+d.grid.ny+' จุด · รอบ '+dates(d.model_run_at)+' · Lead +3 ชม.';
  q('[data-v2-status]').textContent=(f.time<Date.now()/1000?'ข้อมูลย้อนหลังเพื่อทดสอบ · ':'')+'PoC เพียง 1 เฟรม / 3 ชั่วโมง · ยังไม่ใช่พยากรณ์เต็ม 120 ชั่วโมง';
  q('[data-v2-target]').textContent=`เป้าหมาย ${finalConfig.forecast_hours} ชม. / 5 วัน · โมเดลนี้ทุก ${finalConfig.models[selected].step_hours} ชม. · 2 รอบ/วัน/โมเดล`;
  const key=kind==='rain'?{ticks:[0,.6,3,12,50,200],unit:'mm/h',stops:ModelRainPalettes.legend('LAB').stops}:{ticks:[0,10,25,50,100,200,400],unit:'mm',stops:[0,10,25,50,100,200,400].map(n=>{const c=LabData.colour(n||1e-8,'accumulation',ModelRainPalettes);return `rgb(${c.slice(0,3).join(',')})`;})};
  q('[data-v2-bar]').style.background='linear-gradient(90deg,'+key.stops.join(',')+')';q('[data-v2-unit]').textContent=key.unit;
  q('[data-v2-ticks]').replaceChildren(...key.ticks.map(t=>{const s=document.createElement('span');s.textContent=t;return s;}));
  q('[data-v2-credit]').textContent=selected==='ecmwf_ifs'?'© ECMWF · CC BY 4.0 · cropped and rain rate calculated':'NOAA/NWS · GFS · cropped and rain rate calculated · not an official NWS product';
 }
 function point(p){
  const d=models.get(selected);if(!d||!view)return;const f=d.frames[0],rain=sample(f.rain_mm,d.grid,p.lng,p.lat),u=sample(f.u,d.grid,p.lng,p.lat),v=sample(f.v,d.grid,p.lng,p.lat);
  const box=document.createElement('div'),title=document.createElement('strong'),time=document.createElement('p'),value=document.createElement('p');
  title.textContent=name(selected);time.textContent=dates(f.start)+' – '+dates(f.time)+' น.';
  value.textContent=rain===null?'นอกกริดทดลอง / ไม่มีข้อมูล':`เฉลี่ย 3 ชม. ${(rain/3).toFixed(2)} mm/h · สะสม ${rain.toFixed(2)} mm`;
  box.append(title,time,value);if(u!==null&&v!==null){const w=document.createElement('p');w.textContent='ลม 10 ม. ณ เวลาสิ้นสุด '+(Math.hypot(u,v)*3.6).toFixed(1)+' km/h';box.append(w);}
  popup?.remove();popup=new maplibregl.Popup({maxWidth:'270px'}).setLngLat(p).setDOMContent(box).addTo(view.gl);
 }
 async function open(){
  if(!session.current()||host.hidden)return;
  if(root){api.clear();return;}
  const version=++revision;
  try{
   const bundle=checkSelection(await api.select('ecmwf_ifs'));
   if(version!==revision||!session.current()||document.hidden)return;
   manifest=bundle.manifest;models=new Map([['ecmwf_ifs',bundle.dataset]]);selected='ecmwf_ifs';kind='rain';
   root=document.createElement('section');root.id='lab-v2-workspace';root.setAttribute('aria-label','RMWeather LAB V2');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.tabIndex=-1;
   root.innerHTML='<div id="lab-v2-map"></div><header><strong>RMWeather LAB <em>V2</em></strong><button type="button" data-v2-exit>กลับ LAB</button></header><aside><h2>GRIB2 Forecast</h2><p>พื้นที่ทดลองส่วนตัว · แคชเดิมเท่านั้น</p><p data-v2-target class="v2-target"></p><small>Operational 4 รัน/วัน · แยกจาก PoC 2 รัน/วัน · ยังไม่เปิดใช้งาน</small><label>แบบจำลอง<select data-v2-model></select></label><label>ข้อมูลตัวอย่างจริง<select data-v2-layer><option value="rain">ฝนเฉลี่ย 3 ชั่วโมง</option><option value="accumulation">ฝนสะสม 3 ชั่วโมง</option><option disabled>โอกาสฝน · ยังไม่มี Ensemble</option></select></label><label class="v2-check"><input type="checkbox" checked data-v2-wind>ลมเคลื่อนไหว · 10 เมตร</label><p data-v2-meta></p><p data-v2-status role="status"></p><button type="button" data-v2-area>ดูพื้นที่ข้อมูลทดลอง</button><button type="button" data-v2-domain>ขอบเขต 82–124°E / 6°S–30°N</button><small>Cloud / Schedule / Public Integration: Disabled</small><small>แผนที่ไม่มีข้อมูลนอกกริด PoC; การไล่สีไม่เพิ่มความละเอียด</small></aside><footer><time data-v2-time></time><div class="v2-playback"><button disabled title="PoC มีเพียงเฟรมเดียว">▶</button><input type="range" min="0" max="0" value="0" disabled aria-label="เวลา GRIB2 PoC"><span>1 / 1 เฟรม</span></div><div class="v2-key"><span data-v2-unit></span><div data-v2-bar></div><div data-v2-ticks></div></div><small data-v2-credit></small></footer>';
   inertSiblings=[...host.children].map(n=>[n,n.inert]);inertSiblings.forEach(([n])=>n.inert=true);
   host.append(root);const q=s=>root.querySelector(s),parent=getParentMap();if(parent?.wind){parentWindHidden=parent.wind.canvas.hidden;parent.wind.canvas.hidden=true;}
   view=new WeatherMap('lab-v2-map',{isolated:true});const style=JSON.parse(JSON.stringify(parent.gl.getStyle()));style.layers=style.layers.filter(l=>!l.id.startsWith('rm-'));for(const id of Object.keys(style.sources))if(id.startsWith('rm-'))delete style.sources[id];delete style.terrain;view.gl.setStyle(style);
   const fit=()=>{const g=models.get(selected).grid;view.gl.fitBounds([[g.west,g.north-(g.ny-1)*g.step],[g.west+(g.nx-1)*g.step,g.north]],{padding:innerWidth<700?{top:110,bottom:170,left:25,right:25}:{top:90,bottom:160,left:330,right:80},duration:0});};
   view.gl.on('style.load',()=>{fit();render();});view.onMapClick=point;
   for(const id of ['ecmwf_ifs','gfs_global']){const available=manifest.datasets.some(item=>item.id===id),o=document.createElement('option');o.value=id;o.textContent=name(id)+(available?'':' · ยังไม่พร้อม');o.disabled=!available;q('[data-v2-model]').append(o);}q('[data-v2-model]').value=selected;
   q('[data-v2-model]').onchange=async e=>{
    const model=e.target.value,current=revision;e.target.disabled=true;
    try{
     if(models.has(model))await api.capabilities();
     else {const next=checkSelection(await api.select(model,manifest.snapshot));if(current!==revision||!session.current())return;models.set(model,next.dataset);}
     if(current!==revision||!session.current())return;
     selected=model;popup?.remove();popup=null;heartbeat.validated();fit();render();
    }catch{api.clear();}finally{if(root&&current===revision)q('[data-v2-model]').disabled=false;}
   };q('[data-v2-layer]').onchange=e=>{kind=e.target.value;render();};q('[data-v2-wind]').onchange=e=>{wind=e.target.checked;render();};q('[data-v2-area]').onclick=fit;
   q('[data-v2-domain]').onclick=()=>view.gl.fitBounds([[82,-6],[124,30]],{padding:35});q('[data-v2-exit]').onclick=()=>api.clear();
   root.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.stopPropagation();api.clear();return;}
    if(event.key==='Tab'){event.stopPropagation();const buttons=[...root.querySelectorAll('button,input,select')].filter(n=>!n.disabled&&n.getClientRects().length);if(event.shiftKey&&document.activeElement===buttons[0]){event.preventDefault();buttons.at(-1).focus();}else if(!event.shiftKey&&document.activeElement===buttons.at(-1)){event.preventDefault();buttons[0].focus();}}
   });
   q('[data-v2-exit]').focus();heartbeat.validated();render();
  }catch{api.clear();}
 }
 entry.onclick=open;
 session.onChange(identity=>{if(!identity)api.clear();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)api.clear();else heartbeat.visibilityChanged();});
 window.addEventListener('pagehide',()=>api.clear());
 return Object.freeze({open,close:()=>api.clear()});
}
window.dispatchEvent(new Event('rmweather-v2-ready'));
