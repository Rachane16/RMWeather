'use strict';

const ECMWFPoint=(()=>{
 const products={
  rain:['Rain Forecast','mm/h'],
  accumulation:['Rain Accumulation','mm'],
  probability:['Rain Probability','%'],
 };
 const formatValue=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
 const formatTime=stamp=>{
  const instant=new Date(stamp*1000).toISOString();
  return `<time datetime="${instant}">${bangkokTime(instant)}</time>`;
 };
 function card({point,kind,value,start,end}){
  const [title,unit]=products[kind];
  const hasValue=Number.isFinite(value);
  const [r,g,b,alpha]=LabData.colour(value,kind);
  const accent=alpha?`rgb(${r},${g},${b})`:'#628078';
  const hours=(end-start)/3600;
  return `<article class="ecmwf-point-card" aria-label="พยากรณ์ ECMWF 9km ณ พิกัดนี้">
   <header class="ecmwf-point-heading">
    <span class="ecmwf-point-icon"><svg aria-hidden="true"><use href="#i-pin"></use></svg></span>
    <div><h3>ECMWF 9km</h3><p>${point.lat.toFixed(4)}°, ${point.lng.toFixed(4)}°</p></div>
   </header>
   <div class="ecmwf-point-reading" style="--ecmwf-reading-colour:${accent}">
    <div class="ecmwf-point-product"><span>${title}</span>${kind==='accumulation'?`<small>${hours} ชม.</small>`:''}</div>
    ${hasValue?`<p class="ecmwf-point-value"><strong>${formatValue.format(value)}</strong><span>${unit}</span></p>`:'<p class="ecmwf-point-unavailable">ไม่มีค่าพยากรณ์ ณ จุดนี้</p>'}
   </div>
   <footer class="ecmwf-point-time"><span>ช่วงพยากรณ์ · เวลาไทย</span><p>${formatTime(start)} <span aria-hidden="true">–</span> ${formatTime(end)}</p></footer>
  </article>`;
 }
 return Object.freeze({card});
})();
