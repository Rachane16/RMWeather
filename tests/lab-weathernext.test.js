const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const zlib=require('node:zlib');
const {parse}=require('../assets/lab-weathernext.js');
const LabData=require('../assets/lab-data.js');

const archive=zlib.gunzipSync(fs.readFileSync('data/archive/weathernext-3-20261224.csv.gz')).toString();

test('Earth Engine archive contains complete dated hourly grids and usable rain accumulation',()=>{
 const data=parse(archive);
 assert.equal(data.model_run_at,Date.parse('2026-12-24T00:00:00Z')/1000);
 assert.equal(data.forecast_window_end,Date.parse('2026-12-24T12:00:00Z')/1000);
 assert.deepEqual([data.frames.length,data.grid.nx,data.grid.ny],[12,56,51]);
 assert.ok(data.forecast_window_end < Date.now()/1000-3600,'The bundled dataset must be historical');
 assert.equal(LabData.sample(data.frames[0].rain,data.grid,97.5,5.5),0.08159147);
 const sum=LabData.accumulate(data,data.frames[0].start,3);
 assert.equal(sum[0],data.frames.slice(0,3).reduce((total,f)=>total+f.rain[0],0));
});

test('incomplete grids and mixed runs fail instead of becoming fabricated rain',()=>{
 const lines=archive.trimEnd().split(/\r?\n/);
 assert.throws(()=>parse(lines.slice(0,-1).join('\n')),/กริด/);
 lines[1]=lines[1].replace('2026-12-24T00:00:00Z','2026-12-23T23:00:00Z');
 assert.throws(()=>parse(lines.join('\n')),/เดียว/);
});
