'use strict';

// Pure scientific operations. No network, state, credentials or public-layer edits.
const LabData=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x),valid=x=>finite(x)&&x>=0;
 const rainRateTicks=[0,.6,3,12,50,200];
 const rainRateStops=[
  [0,40,16,159],[.3,22,53,166],[.6,0,148,143],[1.8,0,171,131],
  [3,73,203,92],[7.5,202,217,34],[12,243,201,9],[31,244,159,33],
  [50,218,97,70],[125,186,49,96],[200,155,15,109]
 ];
 const accumulationTicks=[0,3,10,25,100,300];
 const accumulationStops=[
  [0,67,85,196],[3,67,85,196],[6.7,59,133,235],[10,41,185,233],
  [17.5,37,211,207],[25,45,226,167],[47,132,235,102],[64,196,234,52],
  [100,240,162,41],[154,226,99,21],[196,211,50,4],[245,176,31,4],[300,138,11,3]
 ];
 const probabilityStops=[
  [0,224,242,254],[10,125,211,252],[30,56,189,248],[50,37,99,235],
  [70,79,70,229],[90,124,58,237],[100,124,58,237]
 ];
 const probabilityTicks=probabilityStops.map(([tick])=>tick);
 const stopsByKind={rain:rainRateStops,accumulation:accumulationStops,probability:probabilityStops};
 function gradientLegend(ticks,stops,leading=0){
  const positions=stops.map(([amount,...rgb])=>{
   const firstHigher=ticks.findIndex(tick=>tick>amount);
   const i=firstHigher<0?ticks.length-2:firstHigher-1;
   const between=(amount-ticks[i])/(ticks[i+1]-ticks[i]);
   return `rgb(${rgb.join(',')}) ${(i+between+.5+leading)*100/(ticks.length+leading)}%`;
  });
  return `linear-gradient(90deg,${positions.join(',')})`;
 }
 const accumulationLegend=()=>({ticks:['mm',...accumulationTicks.slice(1)],gradient:gradientLegend(accumulationTicks,accumulationStops)});
 const rainRateLegend=()=>({ticks:['mm/h',...rainRateTicks],gradient:gradientLegend(rainRateTicks,rainRateStops,1)});
 const probabilityLegend=()=>({ticks:[...probabilityTicks],gradient:gradientLegend(probabilityTicks,probabilityStops)});
 function validate(model,scope='lab'){
  if(model?.scope!==scope||model.schema_version!==3||model.model_id!=='ecmwf_ifs'||model.rain_unit!=='mm'||model.rain_statistic!=='preceding_hour_sum'||model.interval_hours!==1)throw Error('ชนิดข้อมูลพยากรณ์ไม่ถูกต้อง');
  const g=model.grid;if(g?.nx!==22||g.ny!==20||g.west!==97.5||g.east!==103||g.north!==10.5||g.south!==5.5||Math.abs(g.dx-5.5/21)>1e-12||Math.abs(g.dy-5/19)>1e-12)throw Error('กริด LAB ไม่ตรงกัน');
  if(g.longitude?.length!==22||g.latitude?.length!==20||g.longitude.some((x,i)=>Math.abs(x-(97.5+i*g.dx))>1e-10)||g.latitude.some((x,i)=>Math.abs(x-(10.5-i*g.dy))>1e-10))throw Error('พิกัดกริดไม่ตรงกัน');
  if(!Array.isArray(model.frames)||model.frames.length!==72||model.forecast_frames!==72||model.forecast_horizon!==72)throw Error('ต้องมี 72 ช่วงเวลาพยากรณ์');
  if(!Number.isSafeInteger(model.collected_at)||model.collected_at<0||model.requested_coordinates?.length!==440||model.returned_grid_coordinates?.length!==440)throw Error('Metadata ไม่ครบ');
  model.requested_coordinates.forEach((p,k)=>{const lat=g.north-Math.floor(k/22)*g.dy,lon=g.west+(k%22)*g.dx,r=model.returned_grid_coordinates[k];if(p.length!==2||!p.every(finite)||Math.abs(p[0]-lat)>1e-9||Math.abs(p[1]-lon)>1e-9||r?.length!==2||!r.every(finite)||Math.abs(r[0]-lat)>.15||Math.abs(r[1]-lon)>.15)throw Error('พิกัดที่ร้องขอ/ส่งกลับไม่ตรงกัน');});
  model.frames.forEach((f,i)=>{
   if(!finite(f.start)||!finite(f.time)||f.time-f.start!==3600||i&&model.frames[i-1].time!==f.start)throw Error('ช่วงเวลาพยากรณ์ไม่ต่อเนื่อง');
   if(f.rain?.length!==440||f.rain.some(x=>x!==null&&(!finite(x)||x<0)))throw Error('ค่ากริด LAB ไม่ถูกต้อง');
   if(f.probability?.length!==440||f.probability.some(x=>x!==null&&(!finite(x)||x<0||x>100)))throw Error('ผลิตภัณฑ์ความน่าจะเป็นไม่ถูกต้อง');
   if(f.u||f.v)throw Error('ลมถูก Archive แล้ว');
   if(!model.probability_definition||model.probability_definition.source_resolution_degrees!==.25||model.probability_definition.interval_hours!==1||model.probability_definition.threshold_mm!==.1)throw Error('นิยามโอกาสฝนไม่ถูกต้อง');
  });if(!model.frames.some(f=>f.rain.some(finite)))throw Error('ไม่มีข้อมูลฝน');if(model.forecast_window_start!==model.frames[0].start||model.forecast_window_end!==model.frames.at(-1).time||model.model_run_at!==null)throw Error('เวลาโมเดล/ช่วงพยากรณ์ไม่ถูกต้อง');return model;
 }
 const frame=(m,time)=>m?.frames.find(f=>f.time===time)||null;
 function accumulate(model,start,hours){
  if(!finite(start)||!Number.isInteger(hours)||hours<1||hours>72)return null;
  const frames=model.frames.filter(f=>f.start>=start&&f.time<=start+hours*3600);
  if(frames.length!==hours||frames[0]?.start!==start||frames.at(-1)?.time!==start+hours*3600||frames.some((f,i)=>f.time-f.start!==3600||i&&frames[i-1].time!==f.start))return null;
  return Array.from({length:model.grid.nx*model.grid.ny},(_,k)=>frames.every(f=>valid(f.rain[k]))?frames.reduce((sum,f)=>sum+f.rain[k],0):null);
 }
 function rain(model,time,hours=1){const total=accumulate(model,time-hours*3600,hours);return total?.map(x=>x===null?null:x/hours)||null;}
 function sample(values,g,lon,lat){
  if(!values)return null;const x=(lon-g.west)/g.dx,y=(g.north-lat)/g.dy,eps=1e-9;
  if(x< -eps||y< -eps||x>g.nx-1+eps||y>g.ny-1+eps)return null;
  const px=Math.max(0,Math.min(g.nx-1,x)),py=Math.max(0,Math.min(g.ny-1,y)),i=Math.floor(px),j=Math.floor(py),u=px-i,v=py-j;
  const points=[[i,j,(1-u)*(1-v)],[Math.min(i+1,g.nx-1),j,u*(1-v)],[i,Math.min(j+1,g.ny-1),(1-u)*v],[Math.min(i+1,g.nx-1),Math.min(j+1,g.ny-1),u*v]].filter(p=>p[2]>1e-12);
  if(points.some(([a,b])=>!finite(values[b*g.nx+a])))return null;
  return points.reduce((s,[a,b,w])=>s+values[b*g.nx+a]*w,0);
 }
 function freshness(d,now=Date.now()/1000){return now>d.forecast_window_end?'Unavailable':now-d.collected_at>18*3600?'Stale':'Updated';}
 function colour(value,kind){
  const stops=stopsByKind[kind],probability=kind==='probability';
  if(!Array.isArray(stops)||!valid(value)||(probability?value>100:value===0))return [0,0,0,0];
  const alpha=kind==='rain'?Math.round(45+160*Math.min(1,value/.6)):205;
  const upper=stops.findIndex(stop=>stop[0]>=value);
  if(upper===0)return [...stops[0].slice(1),alpha];
  if(upper<0)return [...stops.at(-1).slice(1),alpha];
  const a=stops[upper-1],b=stops[upper],w=(value-a[0])/(b[0]-a[0]);
  return a.slice(1).map((x,j)=>Math.round(x+(b[j+1]-x)*w)).concat(alpha);
 }
 return Object.freeze({validate,frame,accumulate,rain,sample,freshness,colour,accumulationLegend,rainRateLegend,probabilityLegend});
})();
if(typeof module!=='undefined')module.exports=LabData;
