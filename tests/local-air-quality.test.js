const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const L=require('../assets/local-air-quality.js'),A=require('../assets/air-quality.js'),IDW=require('../assets/pm25-idw.js');
const now=Date.parse('2026-12-20T07:20:00Z'),loc={lat:7,lon:100};
function bundle(){const off=.1/Math.cos(7*Math.PI/180);return {stations:{stations:[{stationID:'a',lat:7.1,long:100},{stationID:'b',lat:6.9,long:100},{stationID:'c',lat:7,long:100+off}]},hourly:{schema_version:1,quantity:'pm25',unit:'ug/m3',query_type:'hr',averaging_hours:1,frames:[{valid_time_utc:'2026-12-20T07:00:00Z',cells:[['a',10],['b',20],['c',30]]}]}};}
test('device IDW uses actual same-hour observations rather than a nearest-station or 24h value',()=>{
 const {stations,hourly}=bundle(),d=L.estimateAt(L.validateHourly(hourly),stations,loc,now);
 assert.ok(Math.abs(d.value-20)<1e-7);assert.equal(d.count,3);assert.equal(d.time,hourly.frames[0].valid_time_utc);assert.equal(d.averagingHours,1);
 const exact=L.estimateAt(hourly,stations,{lat:7.1,lon:100},now);assert.equal(exact.value,10);assert.equal(exact.exact,true);
});
test('hourly card chooses the newest covered hour, without mixing hours or filling missing coverage',()=>{
 const {stations,hourly}=bundle();hourly.frames.unshift({valid_time_utc:'2026-12-20T08:00:00Z',cells:[['a',99],['b',99],['c',99]]});
 hourly.frames.push({valid_time_utc:'2026-12-20T06:00:00Z',cells:[['a',5],['b',5],['c',5]]});hourly.frames[1].cells.pop();
 assert.equal(L.estimateAt(hourly,stations,loc,now).value,5);assert.equal(L.estimateAt(hourly,stations,{lat:0,lon:0},now),null);
 assert.equal(L.estimateAt(hourly,stations,loc,now+5*3600000),null);
 const bad=structuredClone(hourly);bad.averaging_hours=24;assert.throws(()=>L.validateHourly(bad));
});
test('mobile card starts visible, follows air/fire selections, and can return to the startup state',()=>{
 const v=new L.CardVisibility();assert.equal(v.visible,true);for(const other of ['wind','cameras','water','model','overview']){v.choose(other);assert.equal(v.visible,false);}
 for(const air of ['airquality','air4thai','hotspots','smoke']){v.choose(air);assert.equal(v.visible,true);}v.choose('wind');v.reset();assert.equal(v.visible,true);
});
test('source pollutants keep their units, precision and real zero, while missing values are omitted',()=>{
 const s={observed_at_utc:'2026-12-20T07:00:00Z',AQILast:{PM10:{value:'0'},CO:{value:'0.40'},O3:{value:'-1'},NO2:{value:''},SO2:{value:'NaN'},AQI:{aqi:'27',param:'PM10'}}};
 const p=A.stationPollutants(s);assert.deepEqual(p.map(x=>x.key),['PM10','CO','AQI']);assert.equal(p[0].value,0);assert.equal(p[1].reported,'0.40');assert.equal(p[1].unit,'ppm');assert.equal(p[2].param,'PM10');
});
test('modern IDW/fire popups distinguish estimates from stations and escape source text',()=>{
 const e=A.estimateHTML(loc,{source:'Air4Thai',value:11.5,count:3,time:'2026-12-20T07:00:00Z',period:'เฉลี่ย 1 ชม.',location:true});assert.match(e,/air-reading-card/);assert.match(e,/11.5/);assert.match(e,/IDW/);assert.doesNotMatch(e,/AQI รวม/);
 const fire=A.hotspotHTML(loc,{satellite:'<script>',product:'VIIRS',frp_mw:0,confidence:'h',acquired_utc:'2026-12-20T07:00:00Z'});assert.match(fire,/0 <small>MW/);assert.match(fire,/&lt;script&gt;/);assert.match(fire,/สูง/);
});
test('desktop keeps its card while mobile can hide it; card fetches only the public hourly/station snapshots',async()=>{
 const {stations,hourly}=bundle(),events={},card={innerHTML:'',hidden:false,classList:{toggle(){}},setAttribute(){},addEventListener(){}},root={PM25IDW:IDW,currentLocation:loc,workspaceUI:{desktopWebsite:()=>true},addEventListener:(k,fn)=>events[k]=fn,matchMedia:()=>({addEventListener:(k,fn)=>events['media-'+k]=fn}),airQuality:{stationData:()=>stations,loadStations:()=>Promise.resolve()}};
 class Clock extends Date{static now(){return now;}}
 const env={window:root,document:{getElementById:()=>card,addEventListener(){}},navigator:{userAgent:'Desktop',platform:'Win32',maxTouchPoints:0},Date:Clock,AbortSignal,esc:String,number:String,bangkokTime:String,fetch:async()=>({ok:true,json:async()=>hourly})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/local-air-quality.js'),'utf8'),env);await new Promise(r=>setImmediate(r));assert.match(card.innerHTML,/เฉลี่ย 1 ชม/);assert.match(card.innerHTML,/20/);
 root.localAirQuality.layerSelected('wind');assert.equal(card.hidden,false);root.workspaceUI.desktopWebsite=()=>false;events['media-change']();assert.equal(card.hidden,true);
 root.localAirQuality.layerSelected('hotspots');assert.equal(card.hidden,false);
});
