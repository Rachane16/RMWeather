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
test('CSV file and pasted text use identical units, UTC intervals and verification results',()=>{
 const d={...make(),name:'TEST ONLY',collected_at:0};
 const csv='\uFEFFlatitude,longitude,start,end,observed_mm\r\n7.5,100.5,1970-01-01T08:00:00+07:00,1970-01-01T10:00:00+07:00,3';
 const parsed=Lab.parseGaugeCSV(csv);assert.equal(parsed.skipped,0);assert.equal(parsed.rows[0].start,3600);assert.equal(parsed.rows[0].end,10800);
 const result=Lab.verifyGaugeCSV([d],csv,developmentSample,20000);assert.equal(result.metrics[0].count,1);assert.equal(result.metrics[0].mae,1);assert.equal(result.metrics[0].bias,1);
 assert.equal(Lab.verifyGaugeCSV([d],csv,developmentSample,7200).metrics[0].count,0);
 d.frames[1].rain[84]=null;assert.equal(Lab.verifyGaugeCSV([d],csv,developmentSample,20000).metrics[0].count,0);
});
test('CSV rejects absent units/offsets, missing readings and impossible coordinates',()=>{
 const header='latitude,longitude,start,end,observed_mm\n';
 const valid='7.5,100.5,1970-01-01T01:00:00Z,1970-01-01T03:00:00Z,3';
 const rows=[valid.replace('7.5','NaN'),valid.replace('7.5','91'),valid.replace('100.5','181'),valid.replace('T01:00:00Z','T01:00:00'),valid.replace(',3',',-3'),valid.slice(0,-1)];
 assert.equal(Lab.parseGaugeCSV(header+rows.join('\n')).skipped,6);
 assert.throws(()=>Lab.parseGaugeCSV('latitude,longitude,rain_dbz\n7,100,30'),/หัวตาราง/);assert.throws(()=>Lab.parseGaugeCSV('x'.repeat(1048577)),/MiB/);
});
test('pasted forecast archives require LAB scope and the same validated schema as file imports',()=>{
 const d={...make(),name:'TEST ONLY',collected_at:0},raw=JSON.stringify({scope:'lab',models:[d]});
 assert.equal(Lab.parseArchive(raw)[0].model_id,'ecmwf_ifs');
 assert.throws(()=>Lab.parseArchive(JSON.stringify({scope:'public',models:[d]})));assert.throws(()=>Lab.parseArchive('{"scope":"lab","models":[]}'));
 assert.throws(()=>Lab.parseArchive(JSON.stringify({scope:'lab',models:[{...d,rain_unit:'dBZ'}]})));
});
