const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../assets/air-quality.js');
test('hourly station field keeps one coherent completed hour and never borrows 24h or future values',()=>{
 const now=Date.parse('2026-12-22T08:30:00Z');
 const stations={stations:['a','b','c'].map(stationID=>({stationID,lat:7,long:100,pm25:999,observed_at_utc:'2026-12-22T08:00:00Z'}))};
 const data={quantity:'pm25',unit:'ug/m3',averaging_hours:1,query_type:'hr',frames:[{valid_time_utc:'2026-12-22T07:00:00Z',cells:[['a',0],['b',10],['c',20]]},{valid_time_utc:'2026-12-22T08:00:00Z',cells:[['a',50]]},{valid_time_utc:'2026-12-22T09:00:00Z',cells:[['a',50],['b',50],['c',50]]}]};
 const field=A.hourlyStations(data,stations,now);assert.equal(field.time,'2026-12-22T07:00:00Z');assert.deepEqual(field.samples.map(s=>s.value),[0,10,20]);
 assert.equal(A.hourlyStations(data,stations,now+5*3600000).time,'2026-12-22T09:00:00Z');
 assert.deepEqual(A.hourlyStations(data,stations,now+26*3600000).samples,[]);
 assert.deepEqual(A.hourlyStations({...data,averaging_hours:24},stations,now).samples,[]);
});

test('latest hourly station labels expire individually at 24 hours and recover without mixing 24h means',()=>{
 const now=Date.parse('2026-12-24T08:00:00Z'),H=3600000;
 const catalogue={stations:['a','b','c','outage','returning'].map(stationID=>({stationID,lat:7,long:100,pm25:999}))};
 const frame=(hours,cells)=>({valid_time_utc:new Date(now-hours*H).toISOString(),cells});
 const hourly={quantity:'pm25',unit:'ug/m3',averaging_hours:1,query_type:'hr',frames:[frame(0,[['a',0]]),frame(4,[['a',20],['b',12]]),frame(24,[['c',7]]),frame(25,[['outage',90],['returning',85]]),frame(-1,[['b',99]])]};
 const rows=A.latestHourlyRows(hourly,catalogue,now);
 assert.deepEqual(rows.map(s=>[s.stationID,s.pm25]),[['a',0],['b',12],['c',7]]);
 assert.equal(rows[1].observed_at_utc,new Date(now-4*H).toISOString());assert.equal(rows[1].averaging_hours,1);
 assert.equal(A.latestHourlyRows(hourly,catalogue,now+1).some(s=>s.stationID==='c'),false);
 hourly.frames.push(frame(0,[['returning',15]]));assert.equal(A.latestHourlyRows(hourly,catalogue,now).find(s=>s.stationID==='returning').pm25,15);
 assert.deepEqual(A.latestHourlyRows({...hourly,averaging_hours:24},catalogue,now),[]);
});
