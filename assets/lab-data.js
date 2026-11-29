'use strict';

// Pure scientific operations. No network, state, credentials or public-layer edits.
const LabData=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x),valid=x=>finite(x)&&x>=0;
 function validate(model){
  if(model?.scope!=='lab'||model.schema_version!==3||model.model_id!=='ecmwf_ifs'||model.rain_unit!=='mm'||model.rain_statistic!=='preceding_hour_sum'||model.interval_hours!==1)throw Error('ชนิดข้อมูล LAB ไม่ถูกต้อง');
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
  const stops=kind==='probability'?[[0,244,248,252],[20,133,205,219],[40,28,162,163],[60,226,208,54],[80,235,120,36],[100,166,0,111]]:
   kind==='wind'?[[0,232,244,249],[10,88,180,216],[25,38,160,134],[40,209,205,51],[60,235,117,43],[100,173,41,126]]:
   [[0,239,244,252],[10,93,158,218],[25,25,170,144],[50,112,204,77],[100,244,191,31],[200,234,96,53],[400,155,0,115]];
  if(kind==='accumulation'&&value===0)return [0,0,0,0];
  let i=stops.findIndex(s=>s[0]>=value);if(i<0)i=stops.length-1;
  const a=stops[Math.max(0,i-1)],b=stops[i],w=i===0?0:Math.min(1,(value-a[0])/(b[0]-a[0]));
  return a.slice(1).map((x,j)=>Math.round(x+(b[j+1]-x)*w)).concat(kind==='wind'?135:175);
 }
 return Object.freeze({validate,frame,accumulate,rain,sample,freshness,colour});
})();
if(typeof module!=='undefined')module.exports=LabData;
