const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validateV2,v2Layer}=require('../lab_v2/data');
const {createV2Access}=require('../lab_v2/access');
function data(){return {scope:'lab-v2',schema_version:1,stage:'small-sample-poc',model_id:'gfs_global',model_run_at:0,collected_at:1,native_grid_degrees:.25,grid:{west:100,north:7,step:.25,nx:2,ny:1},units:{rain_mm:'mm/3h',u:'m/s',v:'m/s'},probability:null,frames:[{start:0,time:10800,forecast_lead_hours:3,rain_mm:[3,null],u:[-2,null],v:[4,null]}]};}
test('V2 rain uses actual complete interval; probability and finer resolution are never invented',()=>{
 const d=data();assert.equal(validateV2(d),d);assert.deepEqual(v2Layer(d,'rain').values,[1,null]);assert.deepEqual(v2Layer(d,'accumulation').values,[3,null]);assert.equal(v2Layer(d,'probability').available,false);assert.deepEqual(v2Layer(d,'wind').u,[-2,null]);
 d.grid.step=.1;assert.throws(()=>validateV2(d));d.grid.step=.25;d.frames[0].rain_mm[0]=-1;assert.throws(()=>validateV2(d));
});
test('V2 server failure/logout aborts private reads and clears only V2 state',async()=>{
 let resolve,clears=0;const a=createV2Access({onClear:()=>clears++,request:(path,options)=>{
  assert.ok(path.startsWith('/lab-v2/'));assert.equal(options.cache,'no-store');assert.equal(options.credentials,'omit');
  if(path.endsWith('capabilities'))return Promise.resolve(new Response(JSON.stringify({scope:'lab-v2',enabled:true})));
  return new Promise(done=>{resolve=done;});
 }});
 await a.capabilities();const pending=a.json('gfs_global','12345678-1234-1234-1234-123456789012');a.clear();resolve(new Response(JSON.stringify(data())));await assert.rejects(pending,/cleared/);assert.equal(clears,1);await assert.rejects(a.manifest(),/disabled/);
 const unavailable=createV2Access({request:async()=>new Response('{}',{status:503}),onClear:()=>clears++});await assert.rejects(unavailable.capabilities());assert.equal(clears,2);
 const offline=createV2Access({request:async()=>{throw Error('network down');},onClear:()=>clears++});await assert.rejects(offline.capabilities());assert.equal(clears,3);
});
test('V2 module-load failure has no Public dependency or script reference',()=>{
 const fs=require('node:fs');for(const file of ['index.html','assets/app.js','service-worker.js','.github/workflows/pages.yml','.github/workflows/android.yml'])assert.doesNotMatch(fs.readFileSync(file,'utf8'),/lab_v2\//);
});
