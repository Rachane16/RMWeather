'use strict';
const rainViewerLegendPalette=typeof module!=='undefined'?require('./rainviewer-tmd.js'):RainViewerTMD;
const modelLegendPalette=typeof module!=='undefined'?require('./model-rain-palettes.js'):ModelRainPalettes;
const hourlyLegendPalette=typeof module!=='undefined'?require('./lab-data.js'):LabData;

// Source-specific keys. Never label accumulated rain or lightning with dBZ.
function precipitationKey(kind,product,forecast){
 if(forecast?.modelOn&&forecast.model&&forecast.source==='model'){
  if(forecast.model.id==='ecmwf_ifs'&&forecast.model.scope==='public'){
   if(forecast.hourlyKind==='accumulation')return {
    ...hourlyLegendPalette.accumulationLegend(), label:'ECMWF Forecast · Rain Accumulation',
    unit:'mm',stops:[],compact:true,style:'accumulation',
   };
   if(forecast.hourlyKind==='probability'){
    const bands=hourlyLegendPalette.bands('probability');
    return {label:'ECMWF Forecast · Rain Probability (%)',unit:'%',stops:[],compact:true,style:'probability',
     ticks:bands.map(([,label])=>label),colours:bands.map(([, ,rgb])=>rgb)};
   }
   return {...modelLegendPalette.legend(forecast.model.name),label:'ECMWF Forecast · ฝนรายชั่วโมง',compact:true};
  }
  const key=modelLegendPalette.legend(forecast.model.name);
  return key;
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
  root.setAttribute('aria-label',key.label);$('development-legend-label').textContent=key.label;
  $('development-scale').style.background=key.stops.length?`linear-gradient(90deg,${key.stops.join(',')})`:'none';
  if(kind==='rainviewer'){
   const bar=document.querySelector('.radar-gradient');
   bar.style.background=`linear-gradient(90deg,${key.stops.join(',')})`;
   bar.title='RainViewer · สีเทียบช่วงการสะท้อน 10.5–66.5+ dBZ ตามเกณฑ์ TMD';
  }
  $('development-scale').parentElement.hidden=key.stops.length===0;
  $('development-scale-unit').textContent=key.unit;
  const labels=$('development-scale-labels');labels.style.backgroundImage=key.gradient||'';
  labels.replaceChildren(...key.ticks.map((t,i)=>{
   const span=document.createElement('span');
   span.textContent=t;
   if(key.secondary){const small=document.createElement('small');small.textContent=key.secondary[i];span.append(small);}
   if(key.colours){const swatch=document.createElement('i');swatch.style.backgroundColor=`rgb(${key.colours[i].join(',')})`;swatch.setAttribute('aria-hidden','true');span.prepend(swatch);}
   return span;
  }));
 };
 window.renderPrecipitationLegend();
}
if(typeof module!=='undefined')module.exports={precipitationKey};
