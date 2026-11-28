'use strict';

// Pure scientific operations. No network, state, credentials or public-layer edits.
const LabData=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x),valid=x=>finite(x)&&x>=0;
 function validate(model){
  if(model?.scope!=='lab'||model.schema_version!==2||model.rain_unit!=='mm'||model.rain_statistic!=='preceding_hour_sum'||model.interval_hours!==1)throw Error('ชนิดข้อมูล LAB ไม่ถูกต้อง');
  const g=model.grid;if(g?.nx!==13||g.ny!==11||g.step!==.75||g.west!==96||g.north!==12)throw Error('กริด LAB ไม่ตรงกัน');
  if(!Array.isArray(model.frames)||!model.frames.length||model.frames.length>168)throw Error('ไม่มีช่วงเวลาพยากรณ์');
  model.frames.forEach((f,i)=>{
   if(!finite(f.start)||!finite(f.time)||f.time-f.start!==3600||i&&model.frames[i-1].time!==f.start)throw Error('ช่วงเวลาพยากรณ์ไม่ต่อเนื่อง');
   for(const key of ['rain','u','v'])if(f[key]?.length!==143||f[key].some(x=>x!==null&&(!finite(x)||key==='rain'&&x<0)))throw Error('ค่ากริด LAB ไม่ถูกต้อง');
   if(f.probability&&(!model.probability_definition||f.probability.length!==143||f.probability.some(x=>x!==null&&(!finite(x)||x<0||x>100))))throw Error('ผลิตภัณฑ์ความน่าจะเป็นไม่ถูกต้อง');
  });return model;
 }
 const frame=(m,time)=>m?.frames.find(f=>f.time===time)||null;
 function accumulate(model,start,hours){
  if(!finite(start)||!Number.isInteger(hours)||hours<1||hours>168)return null;
  const frames=model.frames.filter(f=>f.start>=start&&f.time<=start+hours*3600);
  if(frames.length!==hours||frames[0]?.start!==start||frames.at(-1)?.time!==start+hours*3600||frames.some((f,i)=>f.time-f.start!==3600||i&&frames[i-1].time!==f.start))return null;
  return Array.from({length:model.grid.nx*model.grid.ny},(_,k)=>frames.every(f=>valid(f.rain[k]))?frames.reduce((sum,f)=>sum+f.rain[k],0):null);
 }
 function rain(model,time,hours=1){const total=accumulate(model,time-hours*3600,hours);return total?.map(x=>x===null?null:x/hours)||null;}
 function wind(model,time){const f=frame(model,time);return f?f.u.map((u,i)=>finite(u)&&finite(f.v[i])?Math.hypot(u,f.v[i])*3.6:null):null;}
 function stats(values){
  const good=values.filter(finite),count=good.length;if(!count)return {count:0,mean:null,min:null,max:null,sd:null,range:null};
  const mean=good.reduce((a,b)=>a+b,0)/count,min=Math.min(...good),max=Math.max(...good);
  return {count,mean,min,max,sd:count>1?Math.sqrt(good.reduce((s,v)=>s+(v-mean)**2,0)/count):null,range:count>1?max-min:null};
 }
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
 function verification(pairs,now=Date.now()/1000){
  const good=pairs.filter(p=>valid(p.forecast)&&valid(p.observed)&&finite(p.issued_at)&&finite(p.start)&&finite(p.end)&&p.issued_at<p.start&&p.end>p.start&&p.end<=now);
  if(!good.length)return {count:0,mae:null,rmse:null,bias:null};
  const errors=good.map(p=>p.forecast-p.observed);return {count:good.length,mae:errors.reduce((s,x)=>s+Math.abs(x),0)/good.length,rmse:Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/good.length),bias:errors.reduce((s,x)=>s+x,0)/good.length};
 }
 function parseGaugeCSV(text){
  if(typeof text!=='string'||text.length>1024*1024)throw Error('CSV ใหญ่เกิน 1 MiB');
  const lines=text.trim().replace(/^\uFEFF/,'').split(/\r?\n/).map(r=>r.split(',').map(v=>v.trim()));
  if(lines[0].join(',')!=='latitude,longitude,start,end,observed_mm')throw Error('หัวตาราง CSV ไม่ตรงรูปแบบ');
  const rows=[];let skipped=0;
  for(const r of lines.slice(1)){
   if(r.length!==5||r.some(v=>!v)||!r.slice(2,4).every(t=>/(Z|[+-]\d{2}:\d{2})$/.test(t))){skipped++;continue;}
   const lat=Number(r[0]),lon=Number(r[1]),start=Date.parse(r[2])/1000,end=Date.parse(r[3])/1000,observed=Number(r[4]),hours=(end-start)/3600;
   if(!finite(lat)||Math.abs(lat)>90||!finite(lon)||Math.abs(lon)>180||!valid(observed)||!finite(start)||!finite(end)||!Number.isInteger(hours)||hours<1||hours>168){skipped++;continue;}
   rows.push({lat,lon,start,end,hours,observed});
  }
  return {rows,skipped};
 }
 function verifyGaugeCSV(models,text,sampler,now=Date.now()/1000){
  const {rows,skipped}=parseGaugeCSV(text);
  const metrics=models.map(model=>{
   const pairs=rows.map(row=>{const total=accumulate(model,row.start,row.hours),forecast=total?sampler(total,model.grid,row.lon,row.lat):null;return {...row,forecast,issued_at:model.collected_at};});
   return {model_id:model.model_id,name:model.name,...verification(pairs,now)};
  });
  return {metrics,skipped};
 }
 function parseArchive(text){
  if(typeof text!=='string'||text.length>8*1024*1024)throw Error('ไฟล์ใหญ่เกิน 8 MiB');
  const data=JSON.parse(text);
  if(data.scope!=='lab'||!Array.isArray(data.models)||!data.models.length||data.models.length>4)throw Error('ไม่ใช่พยากรณ์ LAB');
  return data.models.map(validate);
 }
 return Object.freeze({validate,frame,accumulate,rain,wind,stats,colour,verification,parseGaugeCSV,verifyGaugeCSV,parseArchive});
})();
if(typeof module!=='undefined')module.exports=LabData;
