const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const S=require('../assets/smoke-layer.js');
const fixture=require('./fixtures/smoke-source.json');
const copy=x=>structuredClone(x);
function localManifest(){
 const m=copy(fixture.manifest);
 for(const f of m.frames)for(const [key,kind] of [['concentration_path','surface'],['trajectory_path','trajectories']])f[key]=`data/live/smoke/runs/aaaaaaaaaaaaaaaaaaaa/${kind}/f${String(f.forecast_hour).padStart(3,'0')}.geojson.gz`;
 return m;
}
test('only a complete real 2m quantitative smoke run with local hourly frame pairs is accepted',()=>{
 assert.equal(S.validateManifest(localManifest()).frames.length,73);
 for(const change of [m=>m.mock=true,m=>m.physics.vertical.receptor_height_agl_m=10,m=>m.concentration_available=false,m=>m.frames.pop(),m=>m.frames[2].valid_time_utc=m.frames[1].valid_time_utc,m=>m.frames[3].trajectory_path='../remote.gz']){
  const m=localManifest();change(m);assert.throws(()=>S.validateManifest(m));
 }
});
test('the real surface and massless trajectory fixture retain their quantities, receptor and selected time',()=>{
 const frame=fixture.manifest.frames[5],pair={surface:copy(fixture.surface),tracks:copy(fixture.tracks)};
 assert.equal(S.validatePair(pair,frame),pair);
 assert.deepEqual(pair.surface,fixture.surface);assert.deepEqual(pair.tracks,fixture.tracks);
 for(const change of [p=>p.surface.features[0].properties.unit='AQI',p=>p.surface.features[0].properties.receptor_height_agl_m=10,p=>p.surface.features[0].properties.valid_time_utc=fixture.manifest.frames[6].valid_time_utc,p=>p.tracks.features[0].properties.quantity='pm25',p=>p.tracks.features[0].properties.terminal_time_utc=fixture.manifest.frames[6].valid_time_utc]){
  const p=copy(pair);change(p);assert.throws(()=>S.validatePair(p,frame));
 }
});
test('direction arrows follow the final distinct segment and do not invent a bearing for a point',()=>{
 const make=c=>({type:'Feature',geometry:{type:'LineString',coordinates:c},properties:{source_id:'test'}});
 for(const [end,bearing] of [[[1,0],90],[[0,1],0],[[-1,0],270],[[0,-1],180]]){
  const result=S.trackArrows({features:[make([[0,0],end,end])]});
  assert.equal(result.features.length,1);assert.ok(Math.abs(result.features[0].properties.bearing-bearing)<1e-8);
  assert.deepEqual(result.features[0].geometry.coordinates,end);
 }
 assert.equal(S.trackArrows({features:[make([[0,0]]),make([[1,1],[1,1]])]}).features.length,0);
});
test('initial smoke time is the closest available hour and old runs retain their actual end time',()=>{
 const m=localManifest(),stamp=i=>Date.parse(m.frames[i].valid_time_utc);
 assert.equal(S.initialFrame(m,stamp(8)+20*60000).forecast_hour,8);
 assert.equal(S.initialFrame(m,stamp(8)+40*60000).forecast_hour,9);
 assert.equal(S.initialFrame(m,stamp(72)+7*86400000).forecast_hour,72);
});
function controller(reducedMotion=false){
 const requests=[],events=[],sources=new Map(),layers=new Map(),handlers={},documentEvents={},motionEvents={},animation=new Map(),paints=[];let nextAnimation=0;
 const gl={on(name,fn){handlers[name]=fn;},getLayer:id=>layers.get(id),setLayoutProperty(id,key,value){(layers.get(id).layout??={})[key]=value;},getSource:id=>sources.get(id),addSource(id,s){sources.set(id,{data:s.data,setData(data){this.data=data;}});},getStyle:()=>({layers:[]}),addLayer(l){layers.set(l.id,l);},hasImage:()=>true,setPaintProperty(id,key,value){layers.get(id).paint[key]=value;paints.push({id,key,value});}};
 class Clock extends Date{static now(){return Date.parse(fixture.manifest.frames[8].valid_time_utc);}}
 const motion={matches:reducedMotion,addEventListener(name,fn){motionEvents[name]=fn;}};
 const root={dispatchEvent:e=>events.push(e.type),matchMedia:()=>motion,requestAnimationFrame(fn){const id=++nextAnimation;animation.set(id,fn);return id;},cancelAnimationFrame(id){animation.delete(id);}},env={window:root,document:{hidden:false,addEventListener(name,fn){documentEvents[name]=fn;}},enabled:{smoke:false},map:{ready:true,gl},Event,AbortSignal,Date:Clock,Uint8Array,Response,Blob,TextDecoder,DecompressionStream,fetch:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject}))};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/smoke-layer.js'),'utf8'),env);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(i,data){requests[i].resolve({ok:true,json:async()=>data,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(data)).buffer});await settle();}
 function tick(time){for(const [id,fn] of [...animation]){animation.delete(id);fn(time);}}
 return {env,api:root.smokeLayer,requests,sources,layers,handlers,documentEvents,motion,motionEvents,animation,paints,tick,answer,settle};
}
async function loadedController(reducedMotion=false){
 const h=controller(reducedMotion);h.env.enabled.smoke=true;const loading=h.api.refresh(),m=localManifest();
 await h.answer(0,{manifest:'data/live/smoke/runs/aaaaaaaaaaaaaaaaaaaa/manifest.json'});await h.answer(1,m);
 const selected=m.frames.find(f=>Date.parse(f.valid_time_utc)===h.api.selected()),pair=copy({surface:fixture.surface,tracks:fixture.tracks});
 for(const feature of [...pair.surface.features,...pair.tracks.features])feature.properties.valid_time_utc=selected.valid_time_utc;
 await h.answer(2,pair.surface);await h.answer(3,pair.tracks);await loading;return h;
}
test('flow highlights move forward and wrap without changing the length or brightness of the pattern',()=>{
 for(const phase of [0,.5,2,6,10,11,11.9,12,24,-1]){
  const dash=S.flowDash(phase);assert.ok(dash.every(v=>v>=0));
  assert.ok(Math.abs(dash.reduce((a,b)=>a+b,0)-12)<1e-9);assert.ok(Math.abs(dash[0]+dash[2]-2)<1e-9);
 }
 assert.deepEqual(S.flowDash(0),S.flowDash(12));assert.deepEqual(S.flowDash(1),[0,1,2,9]);assert.deepEqual(S.flowDash(11),[1,10,1,0]);
});
test('smoke starts with only the original concentration surface; toggling paths does not fetch or alter it',async()=>{
 const h=await loadedController(),surface=JSON.stringify(h.sources.get('rm-smoke-surface-data').data),requests=h.requests.length,time=h.api.selected();
 assert.equal(h.api.pathsVisible(),false);assert.equal(h.layers.get('rm-smoke-surface').layout.visibility,'visible');
 for(const id of ['rm-smoke-glow','rm-smoke-tracks','rm-smoke-flow','rm-smoke-arrows'])assert.equal(h.layers.get(id).layout.visibility,'none');
 assert.equal(h.sources.get('rm-smoke-track-data').data.features.length,0);assert.equal(h.animation.size,0);
 h.api.setPathsVisible(true);assert.equal(h.api.pathsVisible(),true);assert.equal(h.sources.get('rm-smoke-track-data').data.features.length,1);
 h.api.setPathsVisible(false);
 assert.equal(JSON.stringify(h.sources.get('rm-smoke-surface-data').data),surface);assert.equal(h.requests.length,requests);assert.equal(h.api.selected(),time);
 assert.equal(h.layers.get('rm-smoke-surface').layout.visibility,'visible');assert.equal(h.animation.size,0);
});
test('flow animation stops when hidden or disabled, and style reload preserves the explicit path choice',async()=>{
 const h=await loadedController();h.api.setPathsVisible(true);assert.equal(h.animation.size,1);
 h.tick(100);const first=JSON.stringify(h.paints.at(-1).value);h.tick(260);assert.notEqual(JSON.stringify(h.paints.at(-1).value),first);
 h.env.document.hidden=true;h.documentEvents.visibilitychange();assert.equal(h.animation.size,0);
 h.env.document.hidden=false;h.documentEvents.visibilitychange();assert.equal(h.animation.size,1);
 h.layers.clear();h.sources.clear();h.handlers['style.load']();
 assert.equal(h.layers.get('rm-smoke-flow').layout.visibility,'visible');assert.equal(h.api.pathsVisible(),true);assert.equal(h.animation.size,1);
 h.env.enabled.smoke=false;h.api.layerChanged(false,true);assert.equal(h.animation.size,0);
 h.env.enabled.smoke=true;h.api.layerChanged(true,false);assert.equal(h.api.pathsVisible(),false);assert.equal(h.layers.get('rm-smoke-arrows').layout.visibility,'none');
});
test('reduced-motion preference keeps static paths and can stop an already running flow',async()=>{
 const h=await loadedController(true);h.api.setPathsVisible(true);assert.equal(h.animation.size,0);assert.equal(h.layers.get('rm-smoke-tracks').layout.visibility,'visible');
 h.motion.matches=false;h.motionEvents.change();assert.equal(h.animation.size,1);
 h.motion.matches=true;h.motionEvents.change();assert.equal(h.animation.size,0);
 assert.equal(h.layers.get('rm-smoke-surface').layout.visibility,'visible');
});
test('smoke is opt-in; failed time selection clears previous polygons and reports the selected missing frame',async()=>{
 const h=controller();await h.api.refresh();assert.equal(h.requests.length,0);
 h.env.enabled.smoke=true;const loading=h.api.refresh(),m=localManifest();
 await h.answer(0,{manifest:'data/live/smoke/runs/aaaaaaaaaaaaaaaaaaaa/manifest.json'});await h.answer(1,m);
 const selected=m.frames.find(f=>Date.parse(f.valid_time_utc)===h.api.selected());
 const pair=copy({surface:fixture.surface,tracks:fixture.tracks});
 for(const feature of [...pair.surface.features,...pair.tracks.features])feature.properties.valid_time_utc=selected.valid_time_utc;
 // The source fixture's terminal times precede every current selected frame.
 await h.answer(2,pair.surface);await h.answer(3,pair.tracks);await loading;
 assert.equal(h.api.busy(),false);assert.doesNotMatch(h.api.status(),/กำลังโหลด/);
 assert.equal(h.sources.get('rm-smoke-surface-data').data.features.length,1);
 const chosen=m.frames[1];const failed=h.api.select(Date.parse(chosen.valid_time_utc));
 assert.equal(h.sources.get('rm-smoke-surface-data').data.features.length,0);
 for(const request of h.requests.slice(4))request.reject(Error('offline'));
 await failed;assert.equal(h.api.busy(),false);assert.match(h.api.status(),/ยังไม่มีข้อมูลเวลาที่เลือก/);
 assert.equal(h.api.selected(),Date.parse(chosen.valid_time_utc));
 assert.equal(h.sources.get('rm-smoke-surface-data').data.features.length,0);
});
