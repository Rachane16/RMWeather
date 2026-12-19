const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const A=require('../assets/air-quality.js');
const fixture=require('./fixtures/et-fire-upstream.json');
function bundle(){
 const grid=fixture.grid,id=grid.features[0].properties.grid_id;
 const point=(hour,minute,index)=>({type:'Feature',geometry:{type:'Point',coordinates:[100,15]},properties:{id:index.toString(16).padStart(24,'0'),inside_thailand:true,thai_date:'2026-12-19',acquired_utc:new Date(A.blockStart('2026-12-19',hour)+minute*60000).toISOString(),product:'MODIS',satellite:'T'}});
 return {schema_version:1,mock:false,air:{grid,metadata:{...fixture.cams.products.cams_et_pm25,frames:[{valid_time_utc:new Date(A.blockStart('2026-12-19',0)).toISOString(),cells:[[id,12.34567]]},{valid_time_utc:new Date(A.blockStart('2026-12-19',12)).toISOString(),cells:[[id,80.45678]]}]}},fire:{status:'available',time_zone:'Asia/Bangkok',quantity:'active_fire_detections',days:[{date:'2026-12-19',national_count:5,features:[point(5,59,1),point(6,0,2),point(11,59,3),point(12,0,4),point(17,0,5)]}]}};
}
test('ET display preserves model values and does not borrow a different hour for missing six-hour rounds',()=>{
 const d=A.validate(bundle()),zero=A.blockStart('2026-12-19',0),six=A.blockStart('2026-12-19',6);
 assert.equal(A.airFeatures(d,zero)[0].properties.pm25,12.34567);
 assert.equal(A.airFeatures(d,zero)[0].geometry,d.air.grid.features[0].geometry);
 assert.equal(A.airFrame(d,six),null);assert.deepEqual(A.airFeatures(d,six),[]);
 assert.equal(A.airFeatures(d,A.blockStart('2026-12-19',12))[0].properties.colour,'#da8b85');
 const direct=structuredClone(d);direct.air.metadata.id='cams_direct_pm25';assert.throws(()=>A.validate(direct),/ET product/);
});
test('Thai six-hour windows are half-open at 06:00 and 12:00 while full-day mode preserves observations',()=>{
 const d=bundle(),now=A.blockStart('2026-12-19',12)+2*3600000;
 assert.equal(A.fireSelection(d,A.blockStart('2026-12-19',0),'six-hour',now).features.length,1);
 const six=A.fireSelection(d,A.blockStart('2026-12-19',6),'six-hour',now);
 assert.deepEqual(six.features.map(f=>f.properties.id.slice(-1)),['2','3']);
 assert.equal(six.dailyCount,4);assert.equal(A.fireSelection(d,A.blockStart('2026-12-19',6),'day',now).features.length,4);
 assert.equal(A.fireSelection(d,A.blockStart('2026-12-19',18),'six-hour',now).reason,'future');
 const future=A.fireSelection(d,A.blockStart('2026-12-20',0),'day',now);assert.equal(future.available,false);assert.equal(future.dailyCount,null);
 assert.equal(A.fireSelection(d,A.blockStart('2026-12-18',0),'day',now).reason,'missing');
});
test('the timeline uses Thai midnight and six-hour steps without changing day at UTC midnight',()=>{
 assert.equal(A.thaiDay('2026-12-18T17:00:00Z'),'2026-12-19');
 assert.equal(A.currentBlock(Date.parse('2026-12-19T03:30:00Z')),A.blockStart('2026-12-19',6));
 assert.deepEqual(A.timeline(bundle()).map(t=>A.blockLabel(t)),['00:00–06:00','06:00–12:00','12:00–18:00','18:00–24:00']);
});
test('an unrefreshed hotspot period is NoData, while a partially covered period reports its real cutoff',()=>{
 const d=bundle(),now=A.blockStart('2026-12-19',18);
 d.fire.generated_at_utc=new Date(A.blockStart('2026-12-19',6)+4*3600000).toISOString();
 const later=A.fireSelection(d,A.blockStart('2026-12-19',12),'six-hour',now);
 assert.equal(later.available,false);assert.equal(later.reason,'not_updated');assert.equal(later.periodCount,null);
 const wholeDay=A.fireSelection(d,A.blockStart('2026-12-19',12),'day',now);
 assert.equal(wholeDay.available,true);assert.equal(wholeDay.dailyCount,2);assert.equal(wholeDay.periodCount,null);
 const partial=A.fireSelection(d,A.blockStart('2026-12-19',6),'six-hour',now);
 assert.equal(partial.available,true);assert.equal(partial.partial,true);assert.equal(partial.periodCount,1);
});
function harness(){
 const nodes={},requests=[],oldClicks=[];
 const node=id=>nodes[id]??={handlers:{},setAttribute(){},addEventListener(name,fn){this.handlers[name]=fn;}};
 const window={workspaceUI:{isOpen:()=>false,setOpen(){}},syncPlaybackDock(){}};
 class Clock extends Date{static now(){return A.blockStart('2026-12-19',12)+2*3600000;}}
 const env={window,document:{hidden:false,getElementById:node,addEventListener(){}},enabled:{wind:true,radar:true,airquality:false,hotspots:false},view:'overview',map:{ready:false,gl:{on(){}},onMapClick:p=>oldClicks.push(p)},bangkokTime:String,number:String,esc:String,renderResults(){},fetch:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),AbortSignal,TextDecoder,Uint8Array,Response,Blob,DecompressionStream,Date:Clock,setInterval:()=>123,clearInterval(){},console};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/air-quality.js'),'utf8'),env);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(i,body){requests[i].resolve({ok:true,json:async()=>body,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(body)).buffer});await settle();}
 return {env,nodes,requests,oldClicks,answer,settle,api:window.airQuality};
}
test('new datasets start off, perform no data fetch, and preserve normal map click handling',()=>{
 const h=harness();assert.equal(h.requests.length,0);assert.equal(h.nodes['air-clock-chip'].hidden,true);assert.equal(h.nodes['air-map-legend'].hidden,true);
 h.env.map.onMapClick({lng:100,lat:15});assert.equal(h.oldClicks.length,1);
});
test('activating ET loads its snapshot once and failed refresh retains the exact selected model values',async()=>{
 const h=harness();h.env.enabled.airquality=true;const loading=h.api.refresh();
 await h.answer(0,{pack:'data/live/air-quality/snapshot-aaaaaaaaaaaaaaaaaaaa.json.gz'});await h.answer(1,bundle());await loading;
 assert.equal(h.nodes['air-clock-chip'].hidden,false);assert.match(h.nodes['air-map-legend'].innerHTML,/ET-PM₂.₅/);
 const before=h.nodes['air-selected-time'].textContent;
 const again=h.api.refresh();h.requests[2].reject(Error('offline'));await again;
 assert.equal(h.nodes['air-selected-time'].textContent,before);assert.match(h.nodes['air-status'].textContent,/คงข้อมูลเดิม/);
 h.env.enabled.airquality=false;h.api.layerChanged();assert.equal(h.nodes['air-clock-chip'].hidden,true);assert.equal(h.nodes['air-map-legend'].hidden,true);
});
