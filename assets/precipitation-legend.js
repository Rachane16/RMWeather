'use strict';
const rainViewerLegendPalette=typeof module!=='undefined'?require('./rainviewer-tmd.js'):RainViewerTMD;
const modelLegendPalette=typeof module!=='undefined'?require('./model-rain-palettes.js'):ModelRainPalettes;
const hourlyLegendPalette=typeof module!=='undefined'?require('./lab-data.js'):LabData;

// Source-specific keys. Never label accumulated rain or lightning with dBZ.
function precipitationKey(kind,product,forecast){
 if(forecast?.modelOn&&forecast.model&&forecast.source==='model'){
  if(forecast.model.id==='ecmwf_9km'){
   if(forecast.hourlyKind==='accumulation')return {
    ...hourlyLegendPalette.accumulationLegend(), label:'ECMWF 9km · Rain Accumulation',
    unit:'mm',stops:[],compact:true,style:'accumulation',
   };
   if(forecast.hourlyKind==='probability')return {
    ...hourlyLegendPalette.probabilityLegend(),label:'ECMWF 9km · Rain Probability (%)',
    unit:'%',stops:[],compact:true,style:'probability',
   };
   return {...hourlyLegendPalette.rainRateLegend(),label:'ECMWF 9km · Rain Forecast',unit:'mm/h',stops:[],compact:true,style:'rain-rate'};
  }
  const key=modelLegendPalette.legend(forecast.model.name);
  return forecast.model.id==='ecmwf_ifs'?{...key,compact:true}:key;
 }
 if(kind==='nowcast')return {label:'SWIRLS · พยากรณ์ฝนจากเรดาร์ · ระดับสีต้นทาง',unit:'',stops:['#00b900','#00ed00','#a5ff00','#ffff00','#ffc000','#ff6000','#ff0000','#c00060','#ff00ff'],ticks:['ฝนอ่อน','ปานกลาง','ฝนหนัก','หนักมาก']};
 if(kind==='rainviewer')return rainViewerLegendPalette.legend();
 if(kind==='radar')return {label:'TMD · เรดาร์ฝน · ระดับสีต้นทาง',unit:'',stops:['#00b900','#00ed00','#a5ff00','#ffff00','#ffc000','#ff6000','#ff0000','#c00060','#ff00ff','#ffb0ff','#f1e4f1'],ticks:['ฝนอ่อน','ปานกลาง','ฝนหนัก','หนักมาก']};
 return null;
}
if(typeof window!=='undefined'){
 let forecast={};
 window.renderPrecipitationLegend=next=>{
  if(next)forecast={...forecast,...next};
  const active=typeof rainVisibility!=='undefined'&&rainVisibility[radarKind],kind=active?radarKind:null;
  const key=precipitationKey(kind,null,forecast),root=$('development-map-legend');
  root.hidden=!key;root.classList.toggle('ecmwf-legend',Boolean(key?.compact));if(!key)return;
  root.dataset.legendStyle=key.style||'scale';
  const scaleGradient=key.stops.length?`linear-gradient(90deg,${key.stops.join(',')})`:'none';
  const title=$('development-legend-label');
  root.setAttribute('aria-label',key.label);title.textContent=key.label;title.dataset.gradientUnit=key.unit;
  $('development-scale').style.background=scaleGradient;
  if(kind==='rainviewer'){
   const bar=document.querySelector('.radar-gradient');
   const radar=rainViewerLegendPalette.legend();
   bar.style.background=`linear-gradient(90deg,${radar.stops.join(',')})`;
   bar.title='RainViewer · สีเทียบช่วงการสะท้อน 10.5–66.5+ dBZ ตามเกณฑ์ TMD';
  }
  $('development-scale').parentElement.hidden=key.stops.length===0;
  $('development-scale-unit').textContent=key.unit;
  const labels=$('development-scale-labels');labels.style.backgroundImage=key.gradient||'';
  labels.classList.toggle('map-gradient-scale',Boolean(key.stops.length));
  const stops=key.stops.map((stop,i)=>key.stops.length===key.ticks.length?`${stop} ${(i+.5)*100/key.ticks.length}%`:stop);
  labels.style.setProperty('--map-legend-gradient',stops.length?`linear-gradient(90deg,${stops.join(',')})`:'none');
  labels.replaceChildren(...key.ticks.map((t,i)=>{
   const span=document.createElement('span');
   span.textContent=t;
   if(key.secondary){const small=document.createElement('small');small.textContent=key.secondary[i];span.append(small);}
   return span;
  }));
 };
 window.renderPrecipitationLegend();
}
if(typeof module!=='undefined')module.exports={precipitationKey};
