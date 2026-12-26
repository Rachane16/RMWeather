'use strict';

// Pure scientific operations. No network, state, credentials or public-layer edits.
const LabData=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x),valid=x=>finite(x)&&x>=0;
 const accumulationTicks=[0,3,10,25,100,300];
 const accumulationStops=[
  [0,67,85,196],[3,67,85,196],[6.7,59,133,235],[10,41,185,233],
  [17.5,37,211,207],[25,45,226,167],[47,132,235,102],[64,196,234,52],
  [100,240,162,41],[154,226,99,21],[196,211,50,4],[245,176,31,4],[300,138,11,3]
 ];
 const probabilityBands=[
   [0,'0–<10',[224,242,254]],[10,'10–<30',[125,211,252]],[30,'30–<50',[56,189,248]],
   [50,'50–<70',[37,99,235]],[70,'70–<90',[79,70,229]],[90,'90–100',[124,58,237]]
 ];
 const bands=kind=>kind==='probability'?probabilityBands:undefined;
 function accumulationLegend(){
  const positions=accumulationStops.map(([amount,...rgb])=>{
   const firstHigher=accumulationTicks.findIndex(tick=>tick>amount);
   const i=firstHigher<0?accumulationTicks.length-2:firstHigher-1;
   const between=(amount-accumulationTicks[i])/(accumulationTicks[i+1]-accumulationTicks[i]);
   return `rgb(${rgb.join(',')}) ${(i+between+.5)*100/accumulationTicks.length}%`;
  });
  return {ticks:['mm',...accumulationTicks.slice(1)],gradient:`linear-gradient(90deg,${positions.join(',')})`};
 }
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
 function colour(value,kind,palette){
  if(!valid(value))return [0,0,0,0];
  if(kind==='rain')return palette.colour(value);
  if(kind==='probability'){
   if(value>100)return [0,0,0,0];
   return [...probabilityBands.findLast(([minimum])=>value>=minimum)[2],205];
  }
  if(kind!=='accumulation'||value===0)return [0,0,0,0];
  const upper=accumulationStops.findIndex(stop=>stop[0]>=value);
  if(upper<0)return [...accumulationStops.at(-1).slice(1),205];
  const a=accumulationStops[upper-1],b=accumulationStops[upper],w=(value-a[0])/(b[0]-a[0]);
  return a.slice(1).map((x,j)=>Math.round(x+(b[j+1]-x)*w)).concat(205);
 }
 return Object.freeze({validate,frame,accumulate,rain,sample,freshness,colour,bands,accumulationLegend});
})();
if(typeof module!=='undefined')module.exports=LabData;
