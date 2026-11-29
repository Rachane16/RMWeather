const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validateV2,v2Layer}=require('../lab_v2/data');
const {createV2Access,createV2Heartbeat}=require('../lab_v2/access');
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

test('selected-model requests are lazy, coalesced only in flight and never survive logout',async()=>{
 let resolve,calls=0;
 const a=createV2Access({request:(path)=>{calls++;assert.equal(path,'/lab-v2/data/selection/gfs_global.json');return new Promise(done=>resolve=done);}});
 const bundle={scope:'lab-v2-selection',capabilities:{scope:'lab-v2',enabled:true},manifest:{scope:'lab-v2',snapshot:'12345678-1234-1234-1234-123456789012'},dataset:data()};
 const first=a.select('gfs_global'),second=a.select('gfs_global');assert.equal(calls,1);
 resolve(new Response(JSON.stringify(bundle)));assert.deepEqual(await first,await second);
 const pending=a.select('gfs_global');assert.equal(calls,2);a.clear();resolve(new Response(JSON.stringify(bundle)));
 await assert.rejects(pending,/cleared/);await assert.rejects(a.manifest(),/disabled/);
 await assert.rejects(a.select('../public'));await assert.rejects(a.select('gfs_global','bad'));
});

test('selection fails closed for model/snapshot mismatch and heartbeat coalesces simultaneous checks',async()=>{
 const id='12345678-1234-1234-1234-123456789012';let resolve,calls=0;
 const a=createV2Access({request:()=>{calls++;return new Promise(done=>resolve=done);}});
 const x=a.capabilities(),y=a.capabilities();assert.equal(calls,1);resolve(new Response('{"scope":"lab-v2","enabled":true}'));await Promise.all([x,y]);
 const bad=createV2Access({request:async()=>new Response(JSON.stringify({scope:'lab-v2-selection',capabilities:{scope:'lab-v2',enabled:true},manifest:{scope:'lab-v2',snapshot:id},dataset:{model_id:'ecmwf_ifs'}}))});
 await assert.rejects(bad.select('gfs_global'),/Invalid/);await assert.rejects(bad.manifest(),/disabled/);
});

test('visible heartbeat retains 60s checks, resets on protected reads, and clears on hiding/failure',async()=>{
 let clock=0,visible=true,clears=0,validations=0,sequence=0;const timers=new Map();
 const h=createV2Heartbeat({now:()=>clock,visible:()=>visible,validate:async()=>{validations++;},clear:()=>clears++,schedule:(fn,ms)=>{const id=++sequence;timers.set(id,{fn,ms});return id;},cancel:id=>timers.delete(id)});
 h.validated();assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,60000);
 clock=30000;h.validated();assert.equal(timers.size,1); // A successful data read replaces, not adds, a poll.
 const run=async()=>{const [id,timer]=[...timers.entries()][0];timers.delete(id);clock+=timer.ms;await timer.fn();};
 await run();assert.equal(validations,1);assert.equal(timers.size,1);
 visible=false;h.visibilityChanged();assert.equal(clears,1);assert.equal(timers.size,0);
 visible=true;h.visibilityChanged();assert.equal(timers.size,0); // Explicit authenticated reopen required.
 let reject;const pending=createV2Heartbeat({visible:()=>true,validate:()=>new Promise((_,r)=>reject=r),clear:()=>clears++,schedule:(fn)=>{timers.set(99,{fn,ms:60000});return 99;},cancel:id=>timers.delete(id)});
 pending.validated();const tick=run();pending.stop();reject(Error('revoked'));await tick;assert.equal(clears,1); // A late failed check cannot disturb another view.
 const failed=createV2Heartbeat({visible:()=>true,validate:async()=>{throw Error('offline');},clear:()=>clears++,schedule:(fn)=>{timers.set(100,{fn,ms:60000});return 100;},cancel:id=>timers.delete(id)});
 failed.validated();await run();assert.equal(clears,2);assert.equal(timers.size,0);
});
