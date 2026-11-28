'use strict';
// Optional LAB-only adapter. Deliberately not referenced by index.html, Public,
// existing LAB or service-worker.js during the isolated PoC stage.
function validateV2(value){
 if(value?.scope!=='lab-v2'||value.schema_version!==1||value.stage!=='small-sample-poc'||!['ecmwf_ifs','gfs_global'].includes(value.model_id))throw Error('Invalid V2 schema');
 const {grid,frames}=value,spacing=value.model_id==='ecmwf_ifs'?.1:.25;
 if(!grid||grid.step!==spacing||!Number.isInteger(grid.nx)||!Number.isInteger(grid.ny)||grid.nx<1||grid.ny<1||grid.nx*grid.ny>441||!Number.isFinite(grid.west)||!Number.isFinite(grid.north)||grid.west<82||grid.north>30||grid.west+(grid.nx-1)*spacing>124.000001||grid.north-(grid.ny-1)*spacing< -6.000001)throw Error('Invalid V2 grid');
 if(!Number.isFinite(value.model_run_at)||!Number.isFinite(value.collected_at)||value.native_grid_degrees!==spacing||!Array.isArray(frames)||frames.length!==1||value.units?.rain_mm!=='mm/3h'||value.units?.u!=='m/s'||value.units?.v!=='m/s'||value.probability!==null)throw Error('Invalid V2 metadata');
 for(const f of frames){
  if(f.start!==value.model_run_at||f.time-f.start!==10800||f.forecast_lead_hours!==3)throw Error('Invalid V2 interval');
  for(const key of ['rain_mm','u','v'])if(!Array.isArray(f[key])||f[key].length!==grid.nx*grid.ny||f[key].some(n=>n!==null&&(!Number.isFinite(n)||key==='rain_mm'&&n<0)))throw Error('Invalid V2 values');
 }
 return value;
}
function v2Layer(value,kind){
 validateV2(value);const f=value.frames[0];
 if(kind==='probability')return {available:false,reason:'ยังไม่มีข้อมูล Ensemble Probability จากต้นทาง'};
 if(kind==='rain')return {available:true,grid:value.grid,values:f.rain_mm.map(v=>v===null?null:v/3),unit:'mm/h',start:f.start,time:f.time};
 if(kind==='accumulation')return {available:true,grid:value.grid,values:f.rain_mm.slice(),unit:'mm/3h',start:f.start,time:f.time};
 if(kind==='wind')return {available:true,grid:value.grid,u:f.u.slice(),v:f.v.slice(),unit:'m/s',time:f.time,temporality:'instantaneous'};
 throw Error('Unsupported V2 layer');
}
if(typeof module!=='undefined')module.exports={validateV2,v2Layer};
