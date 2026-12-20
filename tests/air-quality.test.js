const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const A=require('../assets/air-quality.js'),IDW=require('../assets/pm25-idw.js');
const fixture=require('./fixtures/et-fire-upstream.json');
const now=Date.parse('2026-12-19T15:27:00Z');
function bundle(){
 const point=(hour,minute,index)=>({type:'Feature',geometry:{type:'Point',coordinates:[100,15]},properties:{id:index.toString(16).padStart(24,'0'),inside_thailand:true,thai_date:'2026-12-19',acquired_utc:new Date(A.blockStart('2026-12-19',hour)+minute*60000).toISOString(),product:'MODIS',satellite:'T'}});
 return {schema_version:2,mock:false,air:{grid:fixture.grid,metadata:fixture.cams.products.cams_et_pm25},fire:{status:'available',time_zone:'Asia/Bangkok',quantity:'active_fire_detections',generated_at_utc:new Date(now).toISOString(),days:[{date:'2026-12-19',national_count:5,features:[point(0,0,1),point(11,59,2),point(12,0,3),point(17,0,4),point(22,28,5)]}]}};
}
test('hourly ET samples preserve provider values and never substitute a missing hour',()=>{
 const d=A.validate(bundle()),frame=d.air.metadata.frames[10],at=Date.parse(frame.valid_time_utc);
 assert.equal(A.etSamples(d,at)[0].value,frame.cells[0][1]);
 assert.equal(A.etSamples(d,at)[0].lat,d.air.grid.features[0].properties.latitude);
 const missing=structuredClone(d);missing.air.metadata.frames.splice(10,1);
 assert.equal(A.airFrame(missing,at),null);assert.deepEqual(A.etSamples(missing,at),[]);
 const direct=structuredClone(d);direct.air.metadata.id='cams_direct_pm25';assert.throws(()=>A.validate(direct),/ET product/);
});
test('ET starts nearest wall-clock time and limits history to the preceding 24 hours, independent of CAMS retrieval/run time',()=>{
 const d=bundle(),times=A.etTimeline(d,now);
 assert.equal(times[0],A.hourStart(now)-24*3600000);
 assert.ok(times.every((t,i)=>!i||t-times[i-1]===3600000));
 assert.equal(A.initialET(d,now),Date.parse('2026-12-19T15:00:00Z'));
 assert.equal(A.initialET(d,Date.parse('2026-12-19T15:50:00Z')),Date.parse('2026-12-19T16:00:00Z'));
 const expired=structuredClone(d);expired.air.metadata.frames=expired.air.metadata.frames.filter(f=>Date.parse(f.valid_time_utc)<times[0]);
 assert.deepEqual(A.etTimeline(expired,now),[]);assert.equal(A.initialET(expired,now),A.hourStart(now));
});
test('hotspots start at Thai midnight, exclude future acquisitions, and split exactly at noon',()=>{
 const d=bundle(),today=A.blockStart('2026-12-19');
 assert.equal(A.fireSelection(d,today,'day',now).features.length,4);
 assert.equal(A.fireSelection(d,today,'day',now).periodCount,4);
 assert.deepEqual(A.fireSelection(d,today,'half-day',now).features.map(f=>f.properties.id.slice(-1)),['1','2']);
 assert.deepEqual(A.fireSelection(d,today+12*3600000,'half-day',now).features.map(f=>f.properties.id.slice(-1)),['3','4']);
 assert.equal(A.fireSelection(d,A.blockStart('2026-12-20'),'day',now).reason,'future');
 assert.equal(A.fireSelection(d,A.blockStart('2026-12-14'),'day',now).reason,'outside_history');
});
test('hotspot timeline has exactly two rounds per Thai day and five dates including today',()=>{
 const times=A.fireTimeline(now);
 assert.equal(times.length,10);assert.equal(times[0],A.blockStart('2026-12-15'));
 assert.equal(times.at(-1),A.blockStart('2026-12-19',12));
 assert.deepEqual([...new Set(times.map(A.halfLabel))],['00:00–12:00','12:00–24:00']);
 assert.equal(A.thaiDay('2026-12-18T17:00:00Z'),'2026-12-19');
});
test('a hotspot round ahead of upstream coverage is NoData rather than zero fires',()=>{
 const d=bundle();d.fire.generated_at_utc=new Date(A.blockStart('2026-12-19',10)).toISOString();
 const later=A.fireSelection(d,A.blockStart('2026-12-19',12),'half-day',now);
 assert.equal(later.available,false);assert.equal(later.reason,'not_updated');assert.equal(later.periodCount,null);
 const day=A.fireSelection(d,A.blockStart('2026-12-19',12),'day',now);
 assert.equal(day.available,true);assert.equal(day.dailyCount,1);assert.equal(day.periodCount,1);assert.equal(day.partial,true);
});
test('Air4Thai IDW uses only fresh PM2.5 readings and preserves unavailable station markers',()=>{
 const station=(id,pm25,time)=>({stationID:id,pm25,observed_at_utc:time,lat:14,long:100});
 const d=A.validateStations({schema_version:1,quantity:'pm25',unit:'ug/m3',retrieved_at_utc:new Date(now).toISOString(),stations:[station('fresh',0,new Date(now-3600000).toISOString()),station('old',80,new Date(now-4*3600000).toISOString()),station('missing',null,null),station('future',22,new Date(now+3600000).toISOString())]});
 assert.deepEqual(A.stationSamples(d,now).map(s=>s.id),['fresh']);assert.equal(A.stationSamples(d,now)[0].value,0);assert.equal(d.stations.length,4);
});
test('IDW preserves exact sample values, equal-distance means, and constant fields without inventing remote coverage',()=>{
 const samples=[{lon:100,lat:0,value:10},{lon:102,lat:0,value:30}];
 assert.equal(IDW.idw(samples,100,0,{radiusKm:300,minimum:2}),10);
 assert.equal(IDW.idw(samples,101,0,{radiusKm:300,minimum:2}),20);
 assert.equal(IDW.idw(samples,110,0,{radiusKm:200,minimum:2}),null);
 assert.equal(IDW.idw(samples,101,0,{radiusKm:300,minimum:3}),null);
 const constant=samples.map(s=>({...s,value:42}));assert.equal(IDW.idw(constant,100.2,.1,{radiusKm:300,minimum:2}),42);
 const value=IDW.idw(samples,100.2,.1,{radiusKm:300,minimum:2});assert.ok(value>=10&&value<=30);
 assert.deepEqual(IDW.rgba(NaN),[0,0,0,0]);
});
function harness(desktop=false,mobileDevice=false){
 const nodes={},requests=[],oldClicks=[],home={append(child){child.parentElement=this;}};
 const node=id=>nodes[id]??={innerHTML:'',handlers:{},classes:new Set(),classList:{toggle(c,on){if(on)node(id).classes.add(c);else node(id).classes.delete(c);}},parentElement:home,append(child){child.parentElement=this;},setAttribute(){},addEventListener(name,fn){this.handlers[name]=fn;}};
 let open=false;const window={workspaceUI:{isOpen:()=>open,setOpen:(name,on)=>{open=on;},desktopWebsite:()=>desktop},syncPlaybackDock(){},addEventListener(){},PM25IDW:IDW};
 class Clock extends Date{static now(){return now;}}
 const env={window,navigator:{userAgent:mobileDevice?'Android':'Desktop',platform:'Win32',maxTouchPoints:0},document:{hidden:false,getElementById:node,addEventListener(){}},enabled:{wind:true,radar:true,airquality:false,hotspots:false,air4thai:false},view:'overview',map:{ready:false,gl:{on(){}},onMapClick:p=>oldClicks.push(p)},bangkokTime:String,number:String,esc:String,renderResults(){},fetch:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),AbortSignal,TextDecoder,Uint8Array,Response,Blob,DecompressionStream,Date:Clock,setInterval:()=>123,clearInterval(){},console};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/air-quality.js'),'utf8'),env);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(i,body){requests[i].resolve({ok:true,json:async()=>body,arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(body)).buffer});await settle();}
 return {env,nodes,requests,oldClicks,answer,settle,api:window.airQuality,home,open(on){open=on;window.airQuality.syncUI();}};
}
test('new layers start off without fetching or taking over existing map clicks',()=>{
 const h=harness();assert.equal(h.requests.length,0);assert.equal(h.nodes['air-clock-stack'].hidden,true);assert.equal(h.nodes['air-map-legend'].hidden,true);
 h.env.map.onMapClick({lng:100,lat:15});assert.equal(h.oldClicks.length,1);
});
test('ET follows current time initially and failed refresh preserves selection while desktop alone docks the legend below the clock',async()=>{
 const h=harness(true);h.env.enabled.airquality=true;const loading=h.api.refresh();
 await h.answer(0,{schema_version:2,pack:'data/live/air-quality/snapshot-aaaaaaaaaaaaaaaaaaaa.json.gz'});await h.answer(1,bundle());await loading;
 assert.equal(h.nodes['air-clock-time'].textContent,'2026-12-19T15:00:00.000Z');
 assert.equal(h.nodes['air-map-legend'].parentElement,h.nodes['air-clock-stack']);
 h.open(true);assert.equal(h.nodes['air-map-legend'].parentElement,h.nodes['air-timeline']);
 const before=h.nodes['air-selected-time'].textContent,again=h.api.refresh();h.requests[2].reject(Error('offline'));await again;
 assert.equal(h.nodes['air-selected-time'].textContent,before);assert.match(h.nodes['air-status'].textContent,/คงข้อมูลเดิม/);
 const mobile=harness(false);mobile.env.enabled.airquality=true;mobile.api.syncUI();assert.equal(mobile.nodes['air-map-legend'].parentElement,mobile.home);
 const landscapePhone=harness(true,true);landscapePhone.env.enabled.airquality=true;landscapePhone.api.syncUI();assert.equal(landscapePhone.nodes['air-map-legend'].parentElement,landscapePhone.home);
});
test('ET hourly selection does not change daily hotspots, and choosing a fire round does not move ET',async()=>{
 const h=harness();h.env.enabled.airquality=true;h.env.enabled.hotspots=true;const loading=h.api.refresh();
 await h.answer(0,{schema_version:2,pack:'data/live/air-quality/snapshot-aaaaaaaaaaaaaaaaaaaa.json.gz'});await h.answer(1,bundle());await loading;
 h.nodes['air-hour'].handlers.change({target:{value:'21'}});
 assert.match(h.nodes['air-map-legend'].innerHTML,/ทั้งวัน/);
 h.nodes['air-time-source'].handlers.change({target:{value:'fire'}});
 h.nodes['air-fire-mode'].handlers.change({target:{value:'am'}});
 assert.match(h.nodes['air-map-legend'].innerHTML,/00:00–12:00/);
 h.nodes['air-time-source'].handlers.change({target:{value:'et'}});
 assert.equal(h.nodes['air-clock-time'].textContent,'2026-12-19T14:00:00.000Z');
});
test('Air4Thai has no clock, docks its legend on desktop, and starts with station markers enabled',async()=>{
 const h=harness(true);h.env.enabled.air4thai=true;h.api.syncUI();
 assert.equal(h.nodes['air-clock-chip'].hidden,true);assert.equal(h.nodes['air-static-controls'].hidden,false);
 assert.equal(h.nodes['air-map-legend'].parentElement,h.nodes['air-clock-stack']);
 assert.equal(h.nodes['air4thai-map-stations'].checked,true);
 h.nodes['air4thai-map-stations'].handlers.change({target:{checked:false}});
 assert.equal(h.nodes['air4thai-stations-show'].checked,false);assert.equal(h.requests.length,0);
 h.env.enabled.air4thai=false;h.api.layerChanged('air4thai',false,true);
 h.env.enabled.air4thai=true;h.api.layerChanged('air4thai',true,false);
 assert.equal(h.nodes['air4thai-map-stations'].checked,true);assert.equal(h.nodes['air-clock-chip'].hidden,true);
});
test('hotspots remain whole-day when stepping through days, and half-day mode is explicitly selected',()=>{
 const h=harness();h.env.enabled.hotspots=true;h.api.syncUI();
 assert.equal(h.nodes['air-fire-mode'].value,'day');assert.equal(h.nodes['air-slider'].max,4);
 h.nodes['air-chip-prev'].handlers.click();assert.equal(h.nodes['air-fire-mode'].value,'day');
 h.nodes['air-fire-mode'].handlers.change({target:{value:'pm'}});
 assert.equal(h.nodes['air-fire-mode'].value,'pm');assert.equal(h.nodes['air-slider'].max,9);
 h.api.layerChanged('hotspots',true,true);assert.equal(h.nodes['air-fire-mode'].value,'pm');
 h.api.layerChanged('hotspots',true,false);assert.equal(h.nodes['air-fire-mode'].value,'day');
});
test('station illustrations follow the source PM2.5 colour category, without classifying estimated IDW or missing data',()=>{
 const station={pm25:10,AQILast:{PM25:{color_id:'1',aqi:'18'}}};
 assert.equal(A.stationBand(station).label,'ดีมาก');assert.match(A.stationBand(station).image,/level-1\.png$/);
 station.AQILast.PM25.color_id='5';assert.equal(A.stationBand(station).rank,5);
 station.pm25=null;assert.equal(A.stationBand(station).rank,null);assert.equal(A.stationBand(station).image,null);
 assert.equal(A.stationBand({pm25:10}).rank,null);
});
