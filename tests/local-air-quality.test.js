const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const L=require('../assets/local-air-quality.js'),A=require('../assets/air-quality.js');
const now=Date.parse('2026-12-20T05:00:00Z'),loc={lat:7,lon:100},station=(id,lat,pm25=10,age=1)=>({stationID:id,nameTH:id,lat,long:100,pm25,observed_at_utc:new Date(now-age*3600000).toISOString(),AQILast:{PM25:{color_id:'1',aqi:'20'}}});
test('the local card selects the nearest fresh station and excludes missing, future, old and distant values',()=>{
 const d={stations:[station('old',7,99,4),station('missing',7,null),station('future',7,30,-1),station('far',15),station('fresh',7.1),station('other',7.2)]};
 const n=L.nearestStation(d,loc,now);assert.equal(n.station.stationID,'fresh');assert.ok(n.distance>11&&n.distance<12);
 assert.equal(L.nearestStation(d,null,now),null);assert.equal(L.nearestStation(d,{lat:0,lon:0},now),null);
 assert.equal(L.nearestStation({stations:[station('zero',7,0)]},loc,now).station.pm25,0);
});
test('available pollutants retain source precision and units; missing values are omitted without losing real zero',()=>{
 const s=station('s',7);s.AQILast={...s.AQILast,PM10:{value:'0'},CO:{value:'0.40'},O3:{value:'-1'},NO2:{value:''},SO2:{value:'NaN'},AQI:{aqi:'27',param:'PM10'}};
 const p=A.stationPollutants(s);assert.deepEqual(p.map(x=>x.key),['PM10','CO','AQI']);assert.equal(p[0].value,0);assert.equal(p[1].reported,'0.40');assert.equal(p[1].unit,'ppm');assert.equal(p[2].param,'PM10');
 assert.equal(A.stationBand(s).rank,1);s.observed_at_utc=null;assert.deepEqual(A.stationPollutants(s),[]);
});
test('the local card uses device position and source health category, without enabling any map layer',()=>{
 const events={},card={innerHTML:'',classList:{toggle(){}},addEventListener(){}},s=station('local',7);s.observed_at_utc=new Date(now).toISOString();s.AQILast.PM10={value:'12'};
 let loads=0;const root={currentLocation:null,workspaceUI:{desktopWebsite:()=>true},addEventListener:(name,fn)=>events[name]=fn,airQuality:{stationData:()=>({stations:[s]}),stationBand:A.stationBand,stationPollutants:A.stationPollutants,stationWarning:()=>'',loadStations:()=>{loads++;return Promise.resolve();}}};
 class Clock extends Date{static now(){return now;}}
 const env={window:root,document:{getElementById:()=>card},navigator:{userAgent:'Desktop',platform:'Win32',maxTouchPoints:0},Date:Clock,esc:String,number:String,bangkokTime:String};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/local-air-quality.js'),'utf8'),env);assert.equal(loads,1);assert.match(card.innerHTML,/เปิดตำแหน่ง/);assert.doesNotMatch(card.innerHTML,/level-1/);
 root.currentLocation=loc;events['rm-current-location']();assert.match(card.innerHTML,/level-1\.png/);assert.match(card.innerHTML,/24 ชม/);assert.match(card.innerHTML,/data-air4thai-station="local"/);assert.match(card.innerHTML,/PM₁₀/);
 root.currentLocation={lat:15,lon:100};events['rm-current-location']();assert.match(card.innerHTML,/ไม่มีสถานี/);assert.doesNotMatch(card.innerHTML,/level-1/);
});
