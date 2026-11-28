const {test}=require('node:test'),assert=require('node:assert/strict'),Lab=require('../assets/lab-data.js');
const palette=require('../assets/model-rain-palettes.js'),{developmentSample}=require('../assets/development-data.js');
const make=()=>({scope:'lab',schema_version:2,model_id:'ecmwf_ifs',rain_unit:'mm',rain_statistic:'preceding_hour_sum',interval_hours:1,
 grid:{west:96,north:12,step:.75,nx:13,ny:11},frames:Array.from({length:168},(_,i)=>({start:i*3600,time:(i+1)*3600,rain:Array(143).fill(2),u:Array(143).fill(-3),v:Array(143).fill(4)}))});
test('LAB accumulations sum complete 3h through 7-day windows; mean is a rate',()=>{
 const d=Lab.validate(make());for(const h of [3,6,12,24,48,72,168])assert.equal(Lab.accumulate(d,0,h)[0],2*h);
 assert.equal(Lab.rain(d,10800,3)[0],2);assert.equal(Lab.wind(d,3600)[0],18);
 assert.equal(Lab.accumulate(d,3600,168),null);assert.equal(Lab.accumulate(d,1,3),null);
});
test('missing rain and missing timesteps never become zero or join a window',()=>{
 const d=make();d.frames[1].rain[0]=null;assert.equal(Lab.accumulate(d,0,3)[0],null);assert.equal(Lab.accumulate(d,0,3)[1],6);
 assert.equal(Lab.rain(d,3600,3),null);d.frames.splice(1,1);assert.throws(()=>Lab.validate(d),/ต่อเนื่อง/);assert.equal(Lab.accumulate(d,0,3),null);
});
test('comparison uses exact valid time and true available model count; spread is not probability',()=>{
 const d=make();assert.equal(Lab.frame(d,7200).time,7200);assert.equal(Lab.frame(d,7201),null);
 assert.deepEqual(Lab.stats([1,3,null,NaN]),{count:2,mean:2,min:1,max:3,sd:1,range:2});
 assert.equal(Lab.stats([1]).sd,null);assert.equal(Lab.stats([null]).count,0);assert.equal(Lab.frame(d,3600).probability,undefined);
});
test('probability requires an ensemble definition and 0–100 values, never deterministic rain',()=>{
 const d=make();d.frames[0].probability=Array(143).fill(50);assert.throws(()=>Lab.validate(d));d.probability_definition={threshold_mm:.1,interval_hours:1};assert.equal(Lab.validate(d),d);
 d.frames[0].probability[1]=101;assert.throws(()=>Lab.validate(d));
});
test('all palettes keep physical units separate and no-data transparent at grid boundaries',()=>{
 assert.deepEqual(Lab.colour(12,'rain',palette),palette.colour(12));assert.notDeepEqual(Lab.colour(12,'accumulation',palette),palette.colour(12));
 assert.equal(Lab.colour(null,'wind',palette)[3],0);assert.equal(Lab.colour(NaN,'probability',palette)[3],0);
 const d=make();assert.equal(developmentSample(d.frames[0].rain,d.grid,105,4.5),2);assert.equal(developmentSample(d.frames[0].rain,d.grid,105.01,4.5),null);
});
test('gauge verification excludes forecasts collected after event start and incomplete data',()=>{
 const pair={forecast:12,observed:10,issued_at:0,start:3600,end:7200};
 const v=Lab.verification([pair,{...pair,forecast:8},{...pair,issued_at:4000},{...pair,forecast:null}]);
 assert.deepEqual(v,{count:2,mae:2,rmse:2,bias:0});assert.equal(Lab.verification([]).count,0);assert.equal(Lab.verification([{...pair,start:Date.now()/1000+3600,end:Date.now()/1000+7200}]).count,0);
});
