const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {validate,recordsFor,WindTimeline,windOnly}=require('../assets/wind-forecast.js');
const {sampleWind}=require('../assets/map-engine.js');
function forecast(shift=0){
 const run='2026-12-19T06:00:00Z',start=Date.parse(run)+(7+shift)*3600000;
 return {schema_version:2,dataset_id:'noaa_gfs_10m_wind',model_run_time:run,native_resolution_degrees:.25,height_m:10,unit:'m/s',row_order:'south_to_north',column_order:'west_to_east',flattening:'row_major',latitudes:Array.from({length:65},(_,i)=>5+i*.25),longitudes:Array.from({length:37},(_,i)=>97+i*.25),window_start_utc:new Date(start).toISOString(),window_end_utc:new Date(start+72*3600000).toISOString(),frames:Array.from({length:73},(_,i)=>({model_run_time:run,forecast_hour:7+shift+i,valid_time:new Date(start+i*3600000).toISOString(),u:Array(2405).fill(i?10:-10),v:Array.from({length:2405},(_,k)=>Math.floor(k/37))}))};
}
test('real hourly wind contract rejects mixed runs, time gaps and nonfinite vectors',()=>{
 const d=forecast();assert.equal(validate(d),d);
 d.frames[4].model_run_time='2026-12-19T00:00:00Z';assert.throws(()=>validate(d),/Mixed/);
 d.frames[4].model_run_time=d.model_run_time;d.frames[4].u[0]=null;assert.throws(()=>validate(d),/arrays/);
 d.frames[4].u[0]=1;d.frames.splice(3,1);assert.throws(()=>validate(d),/72h/);
});
test('selecting a future hour changes native U/V direction without reversing north/south rows',()=>{
 const d=forecast(),state=new WindTimeline(()=>Date.parse(d.window_start_utc));state.update(d);
 assert.equal(state.index,0);assert.equal(sampleWind(recordsFor(d,state.frame),100.125,10.125)[0],-10);
 state.select(72);const records=recordsFor(d,state.frame),vector=sampleWind(records,100.125,10.125);
 assert.equal(vector[0],10);assert.equal(vector[1],20.5);assert.equal(records[0].header.forecastTime,79);
 assert.equal(Date.parse(state.frame.valid_time)-Date.parse(d.window_start_utc),72*3600000);
 assert.equal(sampleWind(records,96,10),null);
});
test('hourly refresh preserves a chosen valid time and never replaces a missing time with current wind',()=>{
 let now=Date.parse(forecast().window_start_utc);const s=new WindTimeline(()=>now);s.update(forecast());s.select(12);const stamp=s.selectedTime;
 s.update(forecast(1));assert.equal(s.selectedTime,stamp);assert.equal(s.index,11);
 s.select(0);s.update(forecast(2));assert.equal(s.frame,null);assert.equal(s.index,-1);
 assert.equal(recordsFor(s.data,s.frame),null);now=Date.parse(forecast(2).window_start_utc);s.now();assert.equal(s.index,0);assert.equal(s.followNow,true);
 now=Date.parse(forecast(3).window_start_utc);s.update(forecast(3));assert.equal(s.index,0);
});
test('Now in a retained snapshot means the actual current hour and expired snapshots do not masquerade as current',()=>{
 const d=forecast();let now=Date.parse(d.window_start_utc)+4*3600000;
 const s=new WindTimeline(()=>now);s.update(d);assert.equal(s.index,4);
 now+=80*3600000;s.now();assert.equal(s.frame,null);
});
test('wind playback is available only for wind alone, excluding default radar, stations and model or weather overlays',()=>{
 const enabled={wind:true,radar:true,cameras:false};
 assert.equal(windOnly({enabled,rainVisibility:{rainviewer:true}}),false);
 assert.equal(windOnly({enabled,rainVisibility:{rainviewer:false}}),true);
 assert.equal(windOnly({enabled:{...enabled,wind:false}}),false);
 for(const key of ['cameras','water','weather','thaiwater','rain','dam','windycams'])assert.equal(windOnly({enabled:{...enabled,[key]:true}}),false,key);
 for(const source of ['radar','nowcast','rainviewer'])assert.equal(windOnly({enabled,rainVisibility:{[source]:true}}),false,source);
 for(const overlay of ['model','weatherMap','experimental'])assert.equal(windOnly({enabled,[overlay]:true}),false,overlay);
});
function harness({rainviewer=false}={}){
 const nodes={},events={},sent=[],pending=[];
 function node(id){return nodes[id]??={handlers:{},style:{},addEventListener(event,callback){this.handlers[event]=callback;},setAttribute(){}};}
 let open=false;
 const window={workspaceUI:{isOpen:name=>name==='windtime'&&open,setOpen(name,on){open=on;node('wind-forecast-panel').hidden=!on;window.windForecast?.syncUI();}}};
 class Clock extends Date{static now(){return Date.parse('2026-12-19T13:00:00Z');}}
 const env={window,document:{hidden:false,getElementById:node,addEventListener:(name,fn)=>events[name]=fn},datasets:{wind:{records:['current-only']}},enabled:{wind:true},rainVisibility:{rainviewer},map:{setWind:records=>sent.push(records)},view:'overview',bangkokTime:String,icon:()=>'',esc:String,renderResults(){},fetch:url=>new Promise((resolve,reject)=>pending.push({url,resolve,reject})),AbortSignal,TextDecoder,Uint8Array,Response,Blob,DecompressionStream,setInterval:()=>123,clearInterval(){},Date:Clock,console};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/wind-forecast.js'),'utf8'),env);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(i,body){pending[i].resolve({ok:true,json:async()=>body,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(body)).buffer});await settle();}
 async function load(){const d=forecast();await answer(0,{pack:'data/live/wind-forecast/gfs-2026121906-f007-079.json.gz',frames:73,model_run_time:d.model_run_time,window_start_utc:d.window_start_utc,window_end_utc:d.window_end_utc});await answer(1,d);}
 return {env,nodes,pending,sent,answer,load,settle,api:window.windForecast};
}
test('default RainViewer plus wind hides both clocks for wind and direct open requests cannot bypass solo mode',async()=>{
 const h=harness({rainviewer:true});await h.load();
 assert.equal(h.nodes['wind-clock-chip'].hidden,true);assert.equal(h.nodes['wind-timeline-toggle'].hidden,true);
 h.api.open();assert.equal(h.env.window.workspaceUI.isOpen('windtime'),false);
 h.nodes['wind-chip-play'].handlers.click();assert.equal(h.nodes['wind-chip-play'].textContent,'▶');
 h.env.rainVisibility.rainviewer=false;h.api.syncUI();
 assert.equal(h.nodes['wind-clock-chip'].hidden,false);assert.equal(h.env.window.workspaceUI.isOpen('windtime'),false);
 h.nodes['wind-chip-play'].handlers.click();assert.equal(h.nodes['wind-chip-play'].textContent,'Ⅱ');
});
test('adding another dataset closes the wind panel, stops playback and restores current wind',async()=>{
 const h=harness();await h.load();h.nodes['wind-chip-next'].handlers.click();
 assert.equal(h.sent.at(-1)[0].data[0],10);
 h.api.open();assert.equal(h.env.window.workspaceUI.isOpen('windtime'),true);
 h.nodes['wind-forecast-play'].handlers.click();assert.equal(h.nodes['wind-chip-play'].textContent,'Ⅱ');
 h.env.enabled.water=true;h.api.syncUI();
 assert.equal(h.env.window.workspaceUI.isOpen('windtime'),false);assert.equal(h.nodes['wind-clock-chip'].hidden,true);
 assert.equal(h.nodes['wind-chip-play'].textContent,'▶');assert.equal(h.sent.at(-1)[0].data[0],-10);
});
test('browser adapter retains dated forecast on refresh failure and disables wind when toggled off',async()=>{
 const h=harness();assert.deepEqual(h.sent[0],['current-only']);await h.load();
 h.nodes['wind-forecast-slider'].handlers.input({target:{value:'72'}});
 assert.equal(h.sent.at(-1)[0].data[0],10);
 const selected=h.nodes['wind-forecast-time'].textContent;
 const refresh=h.api.refresh();h.pending[2].reject(Error('offline'));await refresh;
 assert.equal(h.nodes['wind-forecast-time'].textContent,selected);
 assert.match(h.nodes['wind-forecast-status'].textContent,/คงชุดเดิม/);
 h.env.enabled.wind=false;h.api.render();assert.equal(h.sent.at(-1),null);
});
test('overlapping refresh cannot overwrite a newer verified forecast',async()=>{
 const h=harness(),newer=h.api.refresh(),d=forecast(1);
 h.env.Date.now=()=>Date.parse(d.window_start_utc);
 await h.answer(1,{pack:'data/live/wind-forecast/gfs-2026121906-f008-080.json.gz',frames:73,model_run_time:d.model_run_time,window_start_utc:d.window_start_utc,window_end_utc:d.window_end_utc});
 await h.answer(2,d);await newer;
 await h.answer(0,{pack:'data/live/wind-forecast/gfs-2026121906-f007-079.json.gz',frames:73});
 assert.equal(h.pending.length,3);assert.equal(h.nodes['wind-forecast-time'].textContent,d.window_start_utc);
});
test('a selected hour falling outside the next publication clears rendered wind instead of keeping an old field',async()=>{
 const h=harness();await h.load();h.nodes['wind-forecast-slider'].handlers.input({target:{value:'0'}});
 const newer=h.api.refresh(),d=forecast(1);
 await h.answer(2,{pack:'data/live/wind-forecast/gfs-2026121906-f008-080.json.gz',frames:73,model_run_time:d.model_run_time,window_start_utc:d.window_start_utc,window_end_utc:d.window_end_utc});
 await h.answer(3,d);await newer;
 assert.equal(h.sent.at(-1),null);assert.match(h.nodes['wind-forecast-status'].textContent,/นอกช่วงข้อมูล/);
});
test('Now advances to the actual hour even when the publication pointer has not changed',async()=>{
 const h=harness();await h.load();h.env.Date.now=()=>Date.parse('2026-12-19T14:00:00Z');
 const refresh=h.api.refresh(),d=forecast();
 await h.answer(2,{pack:'data/live/wind-forecast/gfs-2026121906-f007-079.json.gz',frames:73,model_run_time:d.model_run_time,window_start_utc:d.window_start_utc,window_end_utc:d.window_end_utc});
 await refresh;assert.equal(h.pending.length,3);
 assert.equal(h.nodes['wind-forecast-time'].textContent,'2026-12-19T14:00:00.000Z');
 assert.equal(h.sent.at(-1)[0].data[0],10);
});
