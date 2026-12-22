const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../assets/air-quality.js');
test('hourly station field keeps one coherent completed hour and never borrows 24h or future values',()=>{
 const now=Date.parse('2026-12-22T08:30:00Z');
 const stations={stations:['a','b','c'].map(stationID=>({stationID,lat:7,long:100,pm25:999,observed_at_utc:'2026-12-22T08:00:00Z'}))};
 const data={quantity:'pm25',unit:'ug/m3',averaging_hours:1,query_type:'hr',frames:[{valid_time_utc:'2026-12-22T07:00:00Z',cells:[['a',0],['b',10],['c',20]]},{valid_time_utc:'2026-12-22T08:00:00Z',cells:[['a',50]]},{valid_time_utc:'2026-12-22T09:00:00Z',cells:[['a',50],['b',50],['c',50]]}]};
 const field=A.hourlyStations(data,stations,now);assert.equal(field.time,'2026-12-22T07:00:00Z');assert.deepEqual(field.samples.map(s=>s.value),[0,10,20]);
 assert.deepEqual(A.hourlyStations(data,stations,now+5*3600000).samples,[]);
 assert.deepEqual(A.hourlyStations({...data,averaging_hours:24},stations,now).samples,[]);
});
