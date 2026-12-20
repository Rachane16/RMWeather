const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const L=require('../assets/local-air-quality.js'),A=require('../assets/air-quality.js'),IDW=require('../assets/pm25-idw.js');
const now=Date.parse('2026-12-20T07:20:00Z'),loc={lat:7,lon:100};
function bundle(){const off=.1/Math.cos(7*Math.PI/180);return {air:{metadata:{frames:[{valid_time_utc:'2026-12-20T07:00:00Z',cells:[['a',10],['b',20],['c',30]]}]},grid:{features:[{properties:{grid_id:'a',latitude:7.1,longitude:100}},{properties:{grid_id:'b',latitude:6.9,longitude:100}},{properties:{grid_id:'c',latitude:7,longitude:100+off}}]}}};}
test('device ET IDW uses the same native-grid samples and 120km options as the map',()=>{
 const data=bundle(),d=L.estimateAt(data,loc,now),expected=IDW.idw(A.etSamples(data,now-now%3600000),loc.lon,loc.lat,{radiusKm:120,count:8,minimum:3});
 assert.equal(d.value,expected);assert.ok(Math.abs(d.value-20)<1e-7);assert.equal(d.count,3);assert.equal(d.time,data.air.metadata.frames[0].valid_time_utc);assert.equal(d.source,'ET');
 const exact=L.estimateAt(data,{lat:7.1,lon:100},now);assert.equal(exact.value,10);assert.equal(exact.exact,true);
});
test('device card selects the nearest current ET hour, independent of a map playback selection',()=>{
 const data=bundle();data.air.metadata.frames.push({valid_time_utc:'2026-12-20T08:00:00Z',cells:[['a',40],['b',40],['c',40]]});
 assert.equal(L.estimateAt(data,loc,now).time,'2026-12-20T07:00:00Z');assert.equal(L.estimateAt(data,loc,now+20*60000).time,'2026-12-20T08:00:00Z');
 assert.equal(L.estimateAt(data,{lat:0,lon:0},now),null);assert.equal(L.estimateAt(data,loc,now+5*3600000),null);
 data.air.metadata.frames[0].cells.pop();data.air.metadata.frames[1].cells.shift();assert.equal(L.estimateAt(data,loc,now),null,'Never combine incomplete grids from different hours');
});
test('mobile card starts visible, follows air/fire selections, and can return to startup',()=>{
 const v=new L.CardVisibility();assert.equal(v.visible,true);for(const other of ['wind','cameras','water','model','overview']){v.choose(other);assert.equal(v.visible,false);}
 for(const air of ['airquality','air4thai','hotspots','smoke']){v.choose(air);assert.equal(v.visible,true);}v.choose('wind');v.reset();assert.equal(v.visible,true);
});
test('card close and minimize choices survive category switches until explicitly restored',()=>{
 const v=new L.CardVisibility();v.minimize();assert.equal(v.minimized,true);v.close();v.choose('wind');v.choose('air4thai');assert.equal(v.visible,true);assert.equal(v.closed,true);v.restore();assert.equal(v.closed,false);assert.equal(v.minimized,true);v.reset();assert.equal(v.minimized,false);assert.equal(v.closed,false);assert.equal(v.visible,true);
});
test('source pollutants keep their units, precision and real zero, while missing values are omitted',()=>{
 const s={observed_at_utc:'2026-12-20T07:00:00Z',AQILast:{PM10:{value:'0'},CO:{value:'0.40'},O3:{value:'-1'},NO2:{value:''},SO2:{value:'NaN'},AQI:{aqi:'27',param:'PM10'}}};
 const p=A.stationPollutants(s);assert.deepEqual(p.map(x=>x.key),['PM10','CO','AQI']);assert.equal(p[0].value,0);assert.equal(p[1].reported,'0.40');assert.equal(p[1].unit,'ppm');assert.equal(p[2].param,'PM10');
});
test('both IDW popups include the shared concentration illustration, actual time and unit',()=>{
 for(const source of ['ET','Air4Thai']){const e=A.estimateHTML(loc,{source,value:11.5,count:3,time:'2026-12-20T07:00:00Z',location:true});assert.match(e,/air-reading-card/);assert.match(e,/11.5/);assert.match(e,/level-1.png/);assert.match(e,/µg\/m³/);assert.match(e,/14:00/);assert.doesNotMatch(e,/AQI รวม/);}
 assert.equal(A.estimateBand(15).rank,1);assert.equal(A.estimateBand(15.1).rank,2);assert.equal(A.estimateBand(75.1).rank,5);assert.equal(A.estimateBand(null).image,null);
 const fire=A.hotspotHTML(loc,{satellite:'<script>',product:'VIIRS',frp_mw:0,confidence:'h',acquired_utc:'2026-12-20T07:00:00Z'});assert.match(fire,/0 <small>MW/);assert.match(fire,/&lt;script&gt;/);assert.match(fire,/สูง/);
});
test('ET card shares the model loader without requesting Air4Thai or changing enabled map layers',async()=>{
 const data=bundle(),events={},card={innerHTML:'',hidden:false,classList:{toggle(){}},setAttribute(){},addEventListener(){}},root={PM25IDW:IDW,currentLocation:loc,workspaceUI:{desktopWebsite:()=>true},addEventListener:(k,fn)=>events[k]=fn,matchMedia:()=>({addEventListener:(k,fn)=>events['media-'+k]=fn}),airQuality:{...A,modelData:()=>data,loadMirror:()=>Promise.resolve()}};
 class Clock extends Date{static now(){return now;}}
 const env={window:root,document:{getElementById:id=>id==='local-air-restore'?null:card,addEventListener(){}},navigator:{userAgent:'Desktop',platform:'Win32',maxTouchPoints:0},Date:Clock,esc:String,number:String,bangkokTime:String,fetch:()=>assert.fail('No separate Air4Thai request'),setEnabled:()=>assert.fail('Do not enable ET on the map')};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/local-air-quality.js'),'utf8'),env);await new Promise(r=>setImmediate(r));assert.match(card.innerHTML,/ET-PM₂.₅/);assert.match(card.innerHTML,/แบบจำลองรายชั่วโมง/);assert.match(card.innerHTML,/20/);assert.match(card.innerHTML,/<time datetime=/);assert.match(card.innerHTML,/µg\/m³/);assert.doesNotMatch(card.innerHTML,/Air4Thai|เฉลี่ย 1 ชม/);
 root.localAirQuality.layerSelected('wind');assert.equal(card.hidden,true);root.workspaceUI.desktopWebsite=()=>false;events['media-change']();assert.equal(card.hidden,true);root.localAirQuality.layerSelected('hotspots');assert.equal(card.hidden,false);
 data.air.metadata.frames[0].cells=[['a',50],['b',50],['c',50]];events['rm-et-pm25-change']();assert.match(card.innerHTML,/50/);
});
