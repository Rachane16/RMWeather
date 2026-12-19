const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../assets/app.js'),'utf8');

test('retired radar sources are absent from the catalogue, selectors and credits',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.doesNotMatch(html,/radargis|RODDSS|value="rod"|data-layer-card="rod"/i);
 for(const source of ['rainviewer','radar','nowcast']){
  assert.ok(html.includes(`data-layer-card="${source}"`));
  assert.ok(html.includes(`<option value="${source}">`));
 }
 const legend=require('../assets/precipitation-legend.js');
 assert.equal(legend.precipitationKey('radargis'),null);
 assert.equal(legend.precipitationKey('rod'),null);
});

test('retired sources cannot be activated or fetched through an old caller',async()=>{
 const calls=[];
 const context={rainVisibility:{rainviewer:true,radar:false,nowcast:false},getJSON:url=>calls.push(url),map:{setRain:()=>calls.push('map')},rainRequests:{}};
 const start=app.indexOf('function setRainEnabled('),end=app.indexOf('function showRadarFrame(',start);
 vm.createContext(context);vm.runInContext(app.slice(start,end),context);
 for(const source of ['radargis','rod']){
  context.setRainEnabled(source,true);
  await context.loadRadar(source);
 }
 assert.deepEqual(calls,[]);
 assert.deepEqual(Object.keys(context.rainVisibility),['rainviewer','radar','nowcast']);
});

test('refresh requests all remaining datasets without either retired radar snapshot',async()=>{
 const calls=[],nodes={};
 const context={refreshing:false,datasets:{},fetched:{},enabled:{},rainVisibility:{},window:{},$:id=>nodes[id]??={},getJSON:async url=>{calls.push(url);return url.startsWith('data/live/manifest')?{generated_at:'2026-12-19T00:00:00Z',datasets:{}}:{data:[],fetched_at:'2026-12-19T00:00:00Z'};},number:String,songkhlaCamera:()=>false,stale:()=>false,time:String,renderMarkers(){},renderResults(){},console};
 const start=app.indexOf('async function refreshData('),end=app.indexOf('function weatherIcon(',start);
 vm.createContext(context);vm.runInContext(app.slice(start,end),context);await context.refreshData();
 assert.equal(calls.length,9);
 assert.ok(calls.some(url=>url.startsWith('data/live/wind.json')));
 assert.ok(calls.some(url=>url.startsWith('data/live/radar.json')));
 assert.ok(calls.some(url=>url.startsWith('data/live/nowcast.json')));
 assert.ok(calls.every(url=>!/radargis|\/rod\.json/.test(url)));
});
