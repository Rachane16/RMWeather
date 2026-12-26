'use strict';

const SplitPanelTools=(()=>{
 function point(lat,lon){
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85)throw Error('Invalid comparison coordinates');
  return {lat,lon:((lon+180)%360+360)%360-180};
 }
 // MapLibre uses 512px world tiles; Windy radar uses 256px and caps at tile zoom 11.
 // Keep the reference map <=10 so both maps retain the same ground scale.
 const windyZoom=zoom=>Math.max(3,Math.min(11,Math.round(Number.isFinite(zoom)?zoom:8)+1));
 const dividerPosition=value=>Math.max(5,Math.min(95,Number.isFinite(value)?value:50));
 function radarFrames(envelope){
  const host=new URL(envelope.host);
  if(host.protocol!=='https:'||!/(^|\.)rainviewer\.com$/i.test(host.hostname)||host.username||host.password)throw Error('Invalid RainViewer host');
  const seen=new Set();
  return (envelope.radar?.past||[]).filter(f=>Number.isSafeInteger(f.time)&&f.time>0&&Number.isFinite(new Date(f.time*1000).getTime())&&/^\/v2\/radar\/[A-Za-z0-9/_-]+$/.test(f.path)&&!seen.has(f.time)&&(seen.add(f.time),true))
   .sort((a,b)=>a.time-b.time).map(f=>({frame_time:new Date(f.time*1000).toISOString(),colour_scheme:'tmd',tile:host.origin+f.path+'/256/{z}/{x}/{y}/2/0_0.png'}));
 }
 function reuseFrames(frames){
  return (frames||[]).filter(f=>{try{const url=new URL(f.tile);return Number.isFinite(Date.parse(f.frame_time))&&f.colour_scheme==='tmd'&&url.protocol==='https:'&&/(^|\.)rainviewer\.com$/i.test(url.hostname)&&!url.username&&!url.password;}catch{return false;}}).map(f=>({...f})).sort((a,b)=>Date.parse(a.frame_time)-Date.parse(b.frame_time));
 }
 return {point,windyZoom,dividerPosition,radarFrames,reuseFrames};
})();
if(typeof module!=='undefined')module.exports=SplitPanelTools;

if(typeof document!=='undefined')(()=>{
 const byId=id=>document.getElementById(id);
 const group=[...document.querySelectorAll('#layer-catalog .layer-group')].find(n=>n.querySelector('h2')?.textContent.trim()==='ฝนและลม')?.querySelector('.layer-grid');
 if(!group)return;
 const card=document.createElement('article');card.className='layer-card';card.dataset.layerCard='split-panel';card.dataset.search='Split Panel Map เปรียบเทียบ RainViewer เรดาร์ฝน ลม Windy แบ่งแผนที่';
 card.innerHTML='<button class="layer-card-toggle" id="split-panel-open" aria-haspopup="dialog" aria-controls="split-panel-dialog"><span class="layer-art art-split-panel"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M6 10h3m6 4h3"/></svg></span><strong>Split Panel Map</strong><small>RainViewer + ลม · เทียบ Windy</small></button>';
 group.append(card);
 const entry=byId('split-panel-open'),dialog=document.createElement('dialog');dialog.id='split-panel-dialog';dialog.className='split-panel-dialog';dialog.setAttribute('aria-labelledby','split-panel-title');
 dialog.innerHTML=`<header class="split-panel-toolbar"><div><p>RMWEATHER · COMPARE</p><h2 id="split-panel-title">Split Panel Map</h2></div><div class="split-panel-actions"><button id="split-panel-sync">เทียบตำแหน่งอีกครั้ง</button><button id="split-panel-layout" aria-label="สลับรูปแบบเปรียบเทียบ">แยกแผนที่</button><button id="split-panel-close" aria-label="ปิด Split Panel Map">×</button></div></header>
 <div class="split-panel-stage" aria-label="กรอบเปรียบเทียบเรดาร์แบบแถบเลื่อน">
  <section class="split-panel-windy-layer" aria-label="เรดาร์ฝน Windy"><iframe id="split-panel-windy-radar" title="Windy เรดาร์ฝนตรวจวัด" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></section>
  <div id="split-panel-map" aria-label="เลื่อนและซูมพื้นที่เปรียบเทียบ RainViewer และ Windy"></div>
  <div class="split-panel-map-badges"><strong id="split-panel-rain-label">RainViewer · เรดาร์ + ลม</strong><a id="split-panel-windy-link" href="https://www.windy.com/" target="_blank" rel="noopener">Windy · เรดาร์ ↗</a></div>
  <div class="split-panel-zoom"><button id="split-panel-reset" title="กลับตำแหน่งเริ่มต้น" aria-label="กลับตำแหน่งเริ่มต้น">⌂</button><button id="split-panel-zoom-in" aria-label="ขยายแผนที่เปรียบเทียบ">+</button><button id="split-panel-zoom-out" aria-label="ย่อแผนที่เปรียบเทียบ">−</button></div>
  <p id="split-panel-map-error" role="status" hidden></p><p id="split-panel-windy-status" role="status" hidden></p>
  <div id="split-panel-divider" class="split-panel-divider" role="slider" tabindex="0" aria-label="เลื่อนแบ่งภาพ RainViewer และ Windy" aria-orientation="horizontal" aria-valuemin="5" aria-valuemax="95" aria-valuenow="50"><span>‹ ›</span></div>
 </div>
 <footer class="split-panel-footer">
  <section id="split-panel-clock" class="split-panel-clock">
   <button id="split-panel-clock-toggle" aria-expanded="false" aria-controls="split-panel-clock-details" aria-label="เปิดแถบเวลา RainViewer"><strong>RainViewer</strong><time id="split-panel-mini-time">กำลังโหลด</time></button>
   <div id="split-panel-clock-details" hidden><header><strong>RainViewer · เรดาร์</strong><button id="split-panel-clock-min" aria-label="ย่อแถบเวลา RainViewer">−</button></header></div>
   <div class="split-panel-player"><button id="split-panel-prev" aria-label="เรดาร์เฟรมก่อนหน้า">‹</button><button id="split-panel-play" aria-label="เล่นเรดาร์ RainViewer">▶</button><button id="split-panel-next" aria-label="เรดาร์เฟรมถัดไป">›</button><input id="split-panel-slider" type="range" min="0" max="0" value="0" aria-label="เวลาเรดาร์ RainViewer"><time id="split-panel-time">กำลังโหลด</time></div>
  </section>
   <div class="split-panel-legend"><span>RainViewer · สีเทียบเกณฑ์ TMD</span><div id="split-panel-gradient"></div><div class="split-panel-ticks map-gradient-scale"><span>ฝนอ่อน</span><span>ปานกลาง</span><span>ฝนหนัก</span><span>หนักมาก</span></div></div>
 </footer>`;
 document.body.append(dialog);
 let compareMap=null,frames=[],index=0,timer=null,revision=0,controller=null,observer=null,initial=null,mainWind=null,mainWindHidden=false,resumeRadar=false,resizeFrame=0,syncTimer=null,windyTimer=null;
 const windMedia=matchMedia('(max-width:700px)');
 function resize(){if(resizeFrame)return;resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;compareMap?.gl.resize();});}
 function stop(){clearInterval(timer);timer=null;byId('split-panel-play').textContent='▶';byId('split-panel-play').setAttribute('aria-label','เล่นเรดาร์ RainViewer');}
 function showFrame(n){
  if(!frames.length)return;index=(n+frames.length)%frames.length;const f=frames[index];compareMap?.setRain(f,'rainviewer');
  byId('split-panel-slider').value=index;byId('split-panel-time').textContent=bangkokTime(f.frame_time);byId('split-panel-time').dateTime=f.frame_time;
  byId('split-panel-mini-time').textContent=bangkokTime(f.frame_time);byId('split-panel-mini-time').dateTime=f.frame_time;
  const old=Date.now()-Date.parse(frames.at(-1).frame_time)>2*3600000;
  byId('split-panel-clock-toggle').setAttribute('aria-label',`เปิดแถบเวลา RainViewer · ${bangkokTime(f.frame_time)}${old?' · ข้อมูลเรดาร์เก่า':''}`);
  if(old)byId('split-panel-rain-label').textContent='RainViewer · ข้อมูลเรดาร์เก่า';
 }
 function syncWindy(force=false){
  if(!compareMap)return;const center=compareMap.getCenter(),point=SplitPanelTools.point(center.lat,center.lng),zoom=SplitPanelTools.windyZoom(compareMap.gl.getZoom());
  const frame=byId('split-panel-windy-radar'),url=new URL(buildWindyEmbedURL({point,overlay:'radar',zoom}));url.searchParams.set('marker','false');
  const source=url.toString();
  if(force||frame.getAttribute('src')!==source){
   dialog.dataset.windyLoading='true';
   byId('split-panel-windy-status').hidden=false;byId('split-panel-windy-status').textContent='Windy กำลังโหลดตำแหน่งใหม่…';
   frame.src=source;clearTimeout(windyTimer);windyTimer=setTimeout(()=>{if(dialog.open){byId('split-panel-windy-status').hidden=false;byId('split-panel-windy-status').textContent='Windy ใช้เวลาโหลดนาน · กดเทียบตำแหน่งอีกครั้ง หรือเปิด Windy ↗';}},25000);
  }else{delete dialog.dataset.windyLoading;byId('split-panel-windy-status').hidden=true;}
  byId('split-panel-windy-link').href=`https://www.windy.com/?radar,${point.lat.toFixed(4)},${point.lon.toFixed(4)},${zoom}`;
 }
 async function readJSON(url,signal){const bounded=typeof AbortSignal.any==='function'?AbortSignal.any([signal,AbortSignal.timeout(25000)]):signal;const response=await fetch(url,{signal:bounded,cache:'no-cache',credentials:'omit'});if(!response.ok)throw Error('HTTP '+response.status);return response.json();}
 async function loadData(version,signal){
  const rainfall=async()=>{
   let available=SplitPanelTools.reuseFrames(typeof rainCollections!=='undefined'?rainCollections.rainviewer:null);
   if(!available.length)available=SplitPanelTools.radarFrames(await readJSON('https://api.rainviewer.com/public/weather-maps.json',signal));
   if(version!==revision||!dialog.open)return;if(!available.length)throw Error('No radar frames');
   frames=available;byId('split-panel-slider').max=frames.length-1;
   ['play','prev','next','slider'].forEach(key=>byId('split-panel-'+key).disabled=false);showFrame(frames.length-1);
  };
  const wind=async()=>{
   let data=typeof datasets!=='undefined'?datasets.wind:null;
   if(!data?.records)data=(await readJSON('data/live/wind.json',signal)).data;
   if(version!==revision||!dialog.open)return;if(!data?.records?.length)throw Error('No wind data');
   compareMap.setWind(data.records);compareMap.setWindContrast(windMedia.matches?2:3);
   const stamp=Date.parse(data.validTime),old=data.stale||!Number.isFinite(stamp)||Date.now()-stamp>6*3600000;
   if(old)byId('split-panel-rain-label').textContent='RainViewer · เรดาร์ + ลมข้อมูลเก่า';
  };
  await Promise.all([rainfall().catch(()=>{if(version===revision&&dialog.open){byId('split-panel-map-error').hidden=false;byId('split-panel-map-error').textContent='RainViewer ยังไม่พร้อม';}}),wind().catch(()=>{if(version===revision&&dialog.open)byId('split-panel-rain-label').textContent='RainViewer · เรดาร์';})]);
 }
 function setLayout(layout){
  dialog.dataset.layout=layout;byId('split-panel-layout').textContent=layout==='swipe'?'แยกแผนที่':'แถบเลื่อน';clearTimeout(syncTimer);
  if(compareMap){compareMap.gl.resize();syncWindy(true);}
  resize();
 }
 function finishMove(){
  if(!compareMap||!dialog.open)return;
  if(dialog.dataset.layout!=='swipe'){byId('split-panel-sync').classList.add('needs-sync');return;}
  const zoom=Math.round(compareMap.gl.getZoom());
  if(Math.abs(compareMap.gl.getZoom()-zoom)>.001){compareMap.gl.jumpTo({zoom});return;}
  clearTimeout(syncTimer);syncTimer=setTimeout(()=>{if(dialog.open&&dialog.dataset.layout==='swipe')syncWindy();},300);
 }
 function open(){
  if(dialog.open)return;const version=++revision;controller=new AbortController();frames=[];index=0;stop();
  ['play','prev','next','slider'].forEach(key=>byId('split-panel-'+key).disabled=true);
  byId('split-panel-time').textContent='กำลังโหลด';byId('split-panel-mini-time').textContent='กำลังโหลด';byId('split-panel-rain-label').textContent='RainViewer · เรดาร์ + ลม';byId('split-panel-map-error').hidden=true;expandClock(false);
  dialog.showModal();card.classList.add('is-active');setLayout('swipe');width(50);
  try{
   const center=map.getCenter();initial={center:[center.lng,center.lat],zoom:Math.round(Math.max(2,Math.min(10,map.gl.getZoom()))),pitch:0,bearing:0};
   mainWind=map.wind;mainWindHidden=Boolean(mainWind?.canvas.hidden);if(mainWind)mainWind.canvas.hidden=true;
   resumeRadar=typeof radarTimer!=='undefined'&&Boolean(radarTimer);if(resumeRadar)stopRadar();
   compareMap=new WeatherMap('split-panel-map',{isolated:true});compareMap.gl.setMaxZoom(10);compareMap.gl.setMinZoom(2);compareMap.gl.dragRotate.disable();compareMap.gl.touchZoomRotate.disableRotation();compareMap.gl.jumpTo(initial);
   const style=JSON.parse(JSON.stringify(map.gl.getStyle()));style.layers=style.layers.filter(l=>!l.id.startsWith('rm-'));for(const id of Object.keys(style.sources))if(id.startsWith('rm-'))delete style.sources[id];delete style.terrain;
   compareMap.gl.setStyle(style);compareMap.gl.on('error',event=>{if(event.sourceId==='rm-rain-rainviewer'&&dialog.open){byId('split-panel-map-error').hidden=false;byId('split-panel-map-error').textContent='ภาพเรดาร์เฟรมนี้โหลดไม่ได้ · ลองเลือกเวลาอื่น';}});
   compareMap.gl.on('movestart',()=>{clearTimeout(syncTimer);if(dialog.dataset.layout==='swipe'){dialog.dataset.windyLoading='true';byId('split-panel-windy-status').hidden=false;byId('split-panel-windy-status').textContent='หยุดเลื่อนเพื่อปรับตำแหน่ง Windy';}});
   compareMap.gl.on('moveend',finishMove);
   observer=new ResizeObserver(resize);observer.observe(byId('split-panel-map'));syncWindy();
   const legend=RainViewerTMD.legend(),gradient='linear-gradient(90deg,'+legend.stops.join(',')+')';
   byId('split-panel-gradient').style.background=gradient;
   dialog.querySelector('.split-panel-ticks').style.setProperty('--map-legend-gradient',gradient);
   loadData(version,controller.signal);
  }catch{byId('split-panel-map-error').hidden=false;byId('split-panel-map-error').textContent='เปิดแผนที่เปรียบเทียบไม่ได้ · ปิดแล้วลองใหม่';}
 }
 function cleanup(){
  revision++;controller?.abort();controller=null;stop();clearTimeout(syncTimer);clearTimeout(windyTimer);observer?.disconnect();observer=null;cancelAnimationFrame(resizeFrame);resizeFrame=0;
  compareMap?.wind?.destroy();compareMap?.gl.remove();compareMap=null;frames=[];
  byId('split-panel-windy-radar').removeAttribute('src');
  delete dialog.dataset.windyLoading;delete dialog.dataset.resizing;
  if(mainWind===map.wind&&mainWind)mainWind.canvas.hidden=mainWindHidden;
  if(resumeRadar&&enabled.radar&&radarFrames.length&&!radarTimer)byId('radar-play').click();resumeRadar=false;card.classList.remove('is-active');entry.focus({preventScroll:true});
 }
 entry.addEventListener('click',open);byId('split-panel-close').onclick=()=>dialog.close();dialog.addEventListener('close',cleanup);
 dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dialog.close();}});
 byId('split-panel-sync').onclick=()=>{clearTimeout(syncTimer);syncWindy(true);byId('split-panel-sync').classList.remove('needs-sync');};
 byId('split-panel-layout').onclick=()=>setLayout(dialog.dataset.layout==='swipe'?'columns':'swipe');
 function expandClock(on){byId('split-panel-clock').classList.toggle('is-expanded',on);byId('split-panel-clock-details').hidden=!on;byId('split-panel-clock-toggle').setAttribute('aria-expanded',String(on));}
 byId('split-panel-clock-toggle').onclick=()=>expandClock(true);byId('split-panel-clock-min').onclick=()=>expandClock(false);
 byId('split-panel-windy-radar').onload=()=>{if(!dialog.open)return;clearTimeout(windyTimer);delete dialog.dataset.windyLoading;byId('split-panel-windy-status').hidden=true;};
 byId('split-panel-reset').onclick=()=>{compareMap?.gl.jumpTo(initial);syncWindy();};
 byId('split-panel-zoom-in').onclick=()=>compareMap?.gl.zoomIn();byId('split-panel-zoom-out').onclick=()=>compareMap?.gl.zoomOut();
 byId('split-panel-slider').oninput=event=>{stop();showFrame(Number(event.target.value));};
 byId('split-panel-prev').onclick=()=>{stop();showFrame(index-1);};byId('split-panel-next').onclick=()=>{stop();showFrame(index+1);};
 byId('split-panel-play').onclick=()=>{if(timer){stop();return;}if(!frames.length)return;byId('split-panel-play').textContent='Ⅱ';byId('split-panel-play').setAttribute('aria-label','หยุดเรดาร์ RainViewer');timer=setInterval(()=>{if(!document.hidden&&compareMap?.isRainReady('rainviewer'))showFrame(index+1);},850);};
 const divider=byId('split-panel-divider');
 function width(value){const next=SplitPanelTools.dividerPosition(value);dialog.style.setProperty('--split-size',next+'%');divider.setAttribute('aria-valuenow',String(Math.round(next)));}
 divider.onkeydown=event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();event.stopPropagation();width(event.key==='Home'?5:event.key==='End'?95:Number(divider.getAttribute('aria-valuenow'))+(event.key==='ArrowRight'?5:-5));}};
 divider.onpointerdown=event=>{event.preventDefault();event.stopPropagation();divider.setPointerCapture(event.pointerId);dialog.dataset.resizing='true';};
 divider.onpointermove=event=>{if(!divider.hasPointerCapture(event.pointerId))return;const box=dialog.querySelector('.split-panel-stage').getBoundingClientRect();width((event.clientX-box.left)/box.width*100);};
 const endResize=()=>delete dialog.dataset.resizing;divider.onpointerup=endResize;divider.onlostpointercapture=endResize;
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();});
})();
