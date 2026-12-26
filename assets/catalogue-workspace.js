/* Three explicit map presets; individual layer switches can still add overlays. */
(function(root){
 'use strict';
 const DEFAULTS={data:['rainviewer','wind'],air:['air4thai','hotspots'],model:['ecmwf_ifs']};
 const AIR=['airquality','air4thai','hotspots','neighbourfires','smoke'];
 function selection(current,next,overlay,counts){
  if(!DEFAULTS[next])throw Error('Unknown catalogue');
  const off=current===next&&counts[next]>0;
  return {current:off?null:next,off,replace:!off&&!overlay,defaults:off?[]:DEFAULTS[next]};
 }
 function catalogueRank(group,title){if(group==='air')return 1;if(group==='model')return 2;return ({'ฝนและลม':0,'ภาพเรดาร์':3,'กล้องและสถานีตรวจวัด (สงขลา)':4,'ข้อมูลทั่วประเทศ':5})[title]??6;}
 if(typeof module!=='undefined')module.exports={selection,DEFAULTS,catalogueRank};
 if(typeof document==='undefined')return;
 const node=id=>document.getElementById(id),groups=[...document.querySelectorAll('#layer-catalog .layer-group')];
 let current='data',overlay=false;
 const handheld=()=>Boolean(root.airQuality?.handheld());
 function arrangeGroups(){const mobile=handheld(),ordered=mobile?[...groups].sort((a,b)=>catalogueRank(a.dataset.catalogueGroup,a.querySelector('h2').textContent.trim())-catalogueRank(b.dataset.catalogueGroup,b.querySelector('h2').textContent.trim())):groups;for(const g of ordered)g.parentElement.insertBefore(g,node('no-layers-found'));}

 const controls={data:node('layers-toggle'),air:node('air-quality-quick'),model:node('development-open')};
 controls.data.after(controls.air,controls.model);
 const title={data:'สภาพอากาศ',air:'คุณภาพอากาศ',model:'แบบจำลองพยากรณ์'};
 groups.forEach(g=>{
  if(!g.dataset.catalogueGroup)g.dataset.catalogueGroup=g.hasAttribute('data-air-quality-group')?'air':g.querySelector('[data-model-preset],[data-forecast-layer]')?'model':'data';
 });
 const overlayLabel=document.createElement('label');overlayLabel.className='catalogue-overlay';overlayLabel.innerHTML='<span>เปิดซ้อนกับชั้นข้อมูลปัจจุบัน</span><input id="catalogue-overlay" type="checkbox" aria-label="เปิดซ้อนกับชั้นข้อมูลปัจจุบัน">';
 node('layer-catalog').querySelector('.layer-search').after(overlayLabel);
 overlayLabel.querySelector('input').addEventListener('change',e=>overlay=e.target.checked);
 for(const [key,id] of [['air','air-catalogue-count'],['model','model-catalogue-count']]){const badge=document.createElement('b');badge.id=id;badge.className='catalogue-count';badge.hidden=true;controls[key].append(badge);}
 for(const [key,id] of [['display','display-active-count'],['forecast-quick','model-active-count']]){const parent=node(key==='display'?'display-toggle':key),badge=document.createElement('b');badge.id=id;badge.className='map-active-count';badge.hidden=true;parent.append(badge);}
 function counts(){
  const all=[...document.querySelectorAll('#layer-catalog [data-toggle-layer]')].map(b=>b.dataset.toggleLayer).filter(k=>layerIsActive(k));
  const model=root.forecastLayers?.active('model')?1:0;
  const shared=model&&root.forecastLayers.model()==='ecmwf_ifs'?1:0;
  return {data:all.filter(k=>!AIR.includes(k)).length+(root.weatherToolVisibility?.['weather-map']?1:0)+shared,air:all.filter(k=>AIR.includes(k)).length,model,shared};
 }
 function filter(){
  const group=handheld()?'data':current||'data';arrangeGroups();
  groups.forEach(g=>g.hidden=(!handheld()&&g.dataset.catalogueGroup!==group)||![...g.querySelectorAll('.layer-card')].some(c=>!c.hidden));
  node('no-layers-found').hidden=groups.some(g=>!g.hidden);
  node('sidebar').querySelector('.drawer-header h1').textContent=title[group];
  node('sidebar').querySelector('.drawer-header .eyebrow').textContent={data:'WEATHER & WATER MONITOR',air:'AIR QUALITY',model:'FORECAST MODELS'}[group];
  node('sidebar').setAttribute('aria-label',title[group]);
 }
 function badge(id,value){const b=node(id);b.textContent=String(value);b.hidden=!value;}
 function sync(){
  const c=counts(),total=c.data+c.air+c.model-c.shared;
  badge('layers-count',handheld()?total:c.data);badge('air-catalogue-count',c.air);badge('model-catalogue-count',c.model);
  badge('display-active-count',total);badge('model-active-count',c.model);
  for(const [key,b] of Object.entries(controls)){b.setAttribute('aria-controls','sidebar');b.setAttribute('aria-pressed',String(c[key]>0));b.setAttribute('aria-expanded',String(current===key&&!node('sidebar').hidden));b.classList.toggle('catalogue-active',c[key]>0);}
 }
 function disableGroup(group){
  if(group==='model'){root.forecastLayers?.selectModel(root.forecastLayers.model(),false);return;}
  for(const key of Object.keys(enabled))if(Boolean(enabled[key])&&(group==='air'?AIR.includes(key):!AIR.includes(key)))setEnabled(key,false);
  if(group==='data'){
   for(const key of Object.keys(rainVisibility))if(rainVisibility[key])setRainEnabled(key,false);
   if(root.weatherToolVisibility?.['weather-map'])setWeatherTool('weather-map',false);
   if(root.forecastLayers?.active('model')&&root.forecastLayers.model()==='ecmwf_ifs')root.forecastLayers.selectModel('ecmwf_ifs',false);
  }
 }
 function choose(group){
  if(handheld()&&group==='data'){const open=!root.workspaceUI.isOpen('sidebar');node('layer-search').value='';node('layer-search').dispatchEvent(new Event('input'));showLayerCatalog();filter();root.workspaceUI.setOpen('sidebar',open);return;}
  const plan=selection(current,group,overlay,counts());
  setActiveCategory(null);
  if(plan.off)disableGroup(group);
  else{
   if(plan.replace)for(const g of ['data','air','model'])disableGroup(g);
   if(group==='model')root.forecastLayers.selectModel('ecmwf_ifs');
   else for(const key of plan.defaults){if(rainSources.includes(key))setRainEnabled(key,true);else setEnabled(key,true);}
  }
  current=plan.current;root.forecastLayers?.closeMenus();
  root.workspaceUI?.closeForWeatherTool();
  node('layer-search').value='';node('layer-search').dispatchEvent(new Event('input'));
  if(!plan.off&&!handheld()){showLayerCatalog();filter();root.workspaceUI.setOpen('sidebar',true);}else root.workspaceUI.setOpen('sidebar',false);
  root.localAirQuality?.layerSelected(plan.off?'none':group==='air'?'airquality':group);
  if(group!=='model')setActiveCategory(plan.off?null:group==='air'?'airquality':'overview');
  syncLayerMenu();
 }
 for(const [key,b] of Object.entries(controls))b.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();choose(key);},true);
 document.querySelector('.category-nav [data-view="airquality"]')?.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();choose('air');},true);
 node('development-nav')?.addEventListener('click',e=>{if(handheld()){e.preventDefault();e.stopImmediatePropagation();choose('model');}},true);
 node('layer-search').addEventListener('input',filter);
 node('reset-layers').addEventListener('click',()=>{current='data';overlay=false;overlayLabel.querySelector('input').checked=false;filter();sync();});
 root.addEventListener('resize',filter);
 root.catalogueWorkspace={choose,filter,sync};filter();sync();
})(typeof window!=='undefined'?window:globalThis);
