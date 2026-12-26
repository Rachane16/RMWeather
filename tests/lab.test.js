const {test}=require('node:test'),assert=require('node:assert/strict'),Lab=require('../assets/lab-data.js');
const palette=require('../assets/model-rain-palettes.js');
function make(){const dx=5.5/21,dy=5/19;return {requested_coordinates:Array.from({length:440},(_,k)=>[10.5-Math.floor(k/22)*dy,97.5+(k%22)*dx]),returned_grid_coordinates:Array.from({length:440},(_,k)=>[10.5-Math.floor(k/22)*dy,97.5+(k%22)*dx]),scope:'lab',schema_version:3,model_id:'ecmwf_ifs',model_run_at:null,collected_at:0,forecast_window_start:0,forecast_window_end:259200,forecast_horizon:72,forecast_frames:72,rain_unit:'mm',rain_statistic:'preceding_hour_sum',interval_hours:1,probability_definition:{source_resolution_degrees:.25,threshold_mm:.1,interval_hours:1},grid:{west:97.5,east:103,north:10.5,south:5.5,nx:22,ny:20,dx,dy,longitude:Array.from({length:22},(_,i)=>97.5+i*dx),latitude:Array.from({length:20},(_,j)=>10.5-j*dy)},frames:Array.from({length:72},(_,i)=>({start:i*3600,time:(i+1)*3600,rain:Array(440).fill(2),probability:Array(440).fill(50)}))};}
test('72 hourly frames and every approved accumulation period preserve interval amounts',()=>{const d=Lab.validate(make());for(const h of [1,3,6,12,24,48,72])assert.equal(Lab.accumulate(d,0,h)[0],2*h);assert.equal(Lab.rain(d,3600,1)[0],2);assert.equal(Lab.accumulate(d,3600,72),null);assert.equal(Lab.frame(d,72*3600).time,259200);});
test('missing rain/timesteps and out-of-range probability never become zero or false certainty',()=>{const d=make();d.frames[1].rain[0]=null;assert.equal(Lab.accumulate(d,0,3)[0],null);d.frames[0].probability[0]=101;assert.throws(()=>Lab.validate(d));d.frames[0].probability[0]=null;assert.equal(Lab.validate(d),d);d.frames.splice(1,1);assert.throws(()=>Lab.validate(d));});
test('rectangular coordinate sampling includes all edges/sea, preserves gaps and no extrapolation',()=>{const d=make(),g=d.grid;for(const [x,y] of [[97.5,10.5],[103,5.5],[97.5,5.5],[103,10.5]])assert.equal(Lab.sample(d.frames[0].rain,g,x,y),2);assert.equal(Lab.sample(d.frames[0].rain,g,103.01,6),null);d.frames[0].rain[1]=null;assert.equal(Lab.sample(d.frames[0].rain,g,97.5,10.5),2);assert.equal(Lab.sample(d.frames[0].rain,g,97.5+g.dx/2,10.5),null);});
test('probability stays percent and never sums, unit palettes remain independent',()=>{const d=Lab.validate(make());assert.equal(Lab.frame(d,3600).probability[0],50);assert.equal(Lab.colour(null,'probability',palette)[3],0);assert.notDeepEqual(Lab.colour(12,'accumulation',palette),Lab.colour(12,'rain',palette));assert.equal(Lab.wind,undefined);assert.equal(Lab.stats,undefined);});
test('ECMWF legend thresholds match the rendered colours, including every abrupt transition',()=>{
 const radar=require('../assets/rainviewer-tmd.js');
 assert.deepEqual(Lab.colour(0.1,'rain',palette).slice(0,3),radar.colourForDBZ(26.5).rgb);
 assert.deepEqual(Lab.colour(25,'rain',palette).slice(0,3),radar.colourForDBZ(46.5).rgb);
 assert.deepEqual(Lab.colour(.5,'accumulation',palette).slice(0,3),[255,255,255]);
 assert.deepEqual(Lab.colour(4.99,'accumulation',palette).slice(0,3),[200,183,96]);
 assert.deepEqual(Lab.colour(5,'accumulation',palette).slice(0,3),[222,174,30]);
 assert.deepEqual(Lab.colour(1000,'accumulation',palette).slice(0,3),[148,11,40]);
 assert.deepEqual(Lab.colour(0,'probability',palette).slice(0,3),[224,242,254]);
 assert.deepEqual(Lab.colour(90,'probability',palette).slice(0,3),[124,58,237]);
 for(const kind of ['accumulation','probability']){
  for(const [minimum,,rgb] of Lab.bands(kind)){
   if(minimum===0 && kind==='accumulation')continue;
   assert.deepEqual(Lab.colour(minimum,kind,palette).slice(0,3),rgb);
  }
 }
 assert.equal(Lab.bands('rain','weathernext_3_0_0_0p1deg'),undefined);
});
test('freshness uses collection and validity separately, never invents source run time',()=>{const d=make();assert.equal(Lab.freshness(d,3600),'Updated');assert.equal(Lab.freshness(d,20*3600),'Stale');assert.equal(Lab.freshness(d,73*3600),'Unavailable');d.model_run_at=1;assert.throws(()=>Lab.validate(d));});
module.exports={make};
