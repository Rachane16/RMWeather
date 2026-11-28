const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('PWA worker never intercepts authorization/LAB/auth/admin or stores responses',async()=>{
 const handlers={},network=[],context={URL,self:{addEventListener:(key,fn)=>handlers[key]=fn,skipWaiting(){},clients:{claim(){}}},fetch:async request=>{network.push(request);return 'network';},caches:{open(){throw Error('No response may enter a service-worker cache');}}};
 vm.runInNewContext(fs.readFileSync('service-worker.js','utf8'),context);
 for(const [path,auth] of [['/RMWeather/lab/data/manifest.json',false],['/lab/auth/login',false],['/admin/snapshot',false],['/anything',true]]){
  handlers.fetch({request:{url:'https://example.test'+path,headers:{has:()=>auth}},respondWith(){throw Error('Protected request intercepted');}});
 }
 let response;handlers.fetch({request:{url:'https://example.test/RMWeather/',headers:{has:()=>false}},respondWith:p=>response=p});assert.equal(await response,'network');assert.equal(network.length,1);
});
