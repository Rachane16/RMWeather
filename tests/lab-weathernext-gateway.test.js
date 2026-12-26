'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {validateLive}=require('../assets/lab-weathernext.js');

const origin='https://rmweather-development-access.rachane-16.chatgpt.site';
const admin='/lab/admin/weathernext', data='/lab/data/forecast/weathernext_3.json';
const hour=3600, first=1800000000;

function snapshot(start=first) {
 const frames=Array.from({length:25},(_,i)=>({
  start:start+i*hour,time:start+(i+1)*hour,rain:Array(56*51).fill(0)
 }));
 return { model_id:'weathernext_3_0_0_0p1deg', model_run_at:start-3*hour, collected_at:start+20,
  forecast_window_start:start, forecast_window_end:start+25*hour, frames,
  grid:{nx:56,ny:51,west:97.5,east:103,south:5.5,north:10.5,dx:.1,dy:.1} };
}

async function gateway(){
 const {handleWeatherNext}=await import('../gateway/weathernext.mjs');
 let object;
 const bucket={
  async head(){return object;},async get(){return object;},
  async put(_key,body,{onlyIf,customMetadata}){
   if(object ? onlyIf.etagMatches!==object.etag : onlyIf.etagDoesNotMatch!=='*') return null;
   object={body,customMetadata,etag:'stored'};
   return object;
  }
 };
 return (path,{as,body,start=first}={})=>handleWeatherNext(new Request(origin+path,{
  method:body?'POST':'GET',
  headers:{Origin:'https://rachane16.github.io',Authorization:'Bearer '+as},
  ...(body?{body:JSON.stringify(body)}:{})
 }),{bucket,now:()=>1000*(start+25),
  isUploader:request=>request.headers.get('Authorization')==='Bearer upload',
  isViewer:request=>request.headers.get('Authorization')==='Bearer viewer'});
}

test('WeatherNext storage checks distinct roles and returns a validated private snapshot',async()=>{
 const request=await gateway();
 assert.equal((await request(data)).status,401);
 assert.equal((await request(admin,{as:'viewer',body:snapshot()})).status,401);
 assert.equal((await request(data,{as:'upload'})).status,401);
 assert.deepEqual(await (await request(admin,{as:'upload'})).json(),{protocol:'weathernext-v1',current:null});
 assert.equal((await request(data,{as:'viewer'})).status,404);
 assert.equal((await request(admin,{as:'upload',body:snapshot()})).status,201);
 const response=await request(data,{as:'viewer'});
 assert.equal(response.headers.get('cache-control'),'private, no-store');
 assert.equal(response.headers.get('access-control-allow-origin'),'https://rachane16.github.io');
 const forecast=validateLive(await response.json());
 assert.equal(forecast.live,true);
 assert.equal(forecast.frames[0].rain[0],0);
 assert.equal(forecast.frames.at(-1).time,first+25*hour);
});

test('incomplete or duplicate uploads retain the most recent WeatherNext snapshot',async()=>{
 const request=await gateway();
 assert.equal((await request(admin,{as:'upload',body:snapshot()})).status,201);
 const partial=snapshot(first+hour);
 partial.frames[1].rain.pop();
 assert.throws(()=>validateLive(partial),/ไม่สมบูรณ์/);
 assert.equal((await request(admin,{as:'upload',body:partial,start:first+hour})).status,422);
 assert.equal((await request(admin,{as:'upload',body:snapshot()})).status,409);
 assert.equal((await (await request(data,{as:'viewer'})).json()).forecast_window_start,first);
 assert.equal((await request(admin,{as:'upload',body:snapshot(first+hour),start:first+hour})).status,201);
});
