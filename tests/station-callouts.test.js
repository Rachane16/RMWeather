const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../assets/air-quality.js');
const now=Date.parse('2026-12-22T13:30:00Z');
const station=(id,value,lon=100)=>({stationID:id,pm25:value,lat:7,long:lon,observed_at_utc:'2026-12-22T13:00:00Z'});
test('screen collision gives highest concentration priority, is deterministic and reveals more labels when zoomed',()=>{
 const rows=[station('low',10),station('high',100,100.01),station('far',20,100.5)];
 const zoom=scale=>p=>({x:50+(p[0]-100)*scale,y:100});
 assert.deepEqual(A.declutter(rows,zoom(100),800,500).map(s=>s.stationID),['high','far']);
 assert.equal(A.declutter(rows,zoom(10000),8000,500).length,3);
 assert.deepEqual(A.declutter([...rows].reverse(),zoom(100),800,500).map(s=>s.stationID),['high','far']);
});
test('nearest real station uses distance and fresh observations, never an ET model point',()=>{
 const old={...station('old',99,100),observed_at_utc:'2026-12-22T08:00:00Z'};
 const result=A.nearestStation({lat:7,lng:100},[station('far',10,101),station('near',20,100.01),old],now);
 assert.equal(result.stationID,'near');assert.ok(result.distance>1&&result.distance<1.2);
});
test('combined hourly field matches completed hour ends, excludes duplicates, open periods and absent hourly metadata',()=>{
 const catalogue={stations:[station('a',999),station('b',999,100.1),station('c',999,100.2)]};
 const hourly={quantity:'pm25',unit:'ug/m3',query_type:'hr',averaging_hours:1,frames:[{valid_time_utc:'2026-12-22T13:00:00Z',cells:[['a',10],['b',20],['c',30]]}]};
 const psu={...station('psu',999,100.5),hourly_observations:[{period_start_utc:'2026-12-22T12:00:00Z',period_end_utc:'2026-12-22T13:00:00Z',pm25:7}]};
 const duplicate={...psu,stationID:'another',long:100};
 const wrong={...psu,stationID:'wrong',long:101,hourly_observations:[{period_start_utc:'2026-12-22T13:00:00Z',period_end_utc:'2026-12-22T14:00:00Z',pm25:88}]};
 const result=A.combinedHourly(hourly,catalogue,{stations:[psu,psu,duplicate,wrong,station('unknown',77,102)]},now);
 assert.equal(result.sensorCount,1);assert.deepEqual(result.samples.map(s=>s.value),[10,20,30,7]);
});
