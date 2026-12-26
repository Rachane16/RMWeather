const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('compact model timestamp follows the selected frame, including Bangkok date changes and empty data',()=>{
 const code=fs.readFileSync(require.resolve('../assets/development.js'),'utf8'),nodes={},classes=new Set();
 const stamp=Date.parse('2026-11-26T20:00:00Z')/1000;
 const node=id=>nodes[id]??={style:{},classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);}},closest(){return node('row');},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k==='datetime'?'dateTime':k];}};
 const frames=[{start:stamp-3600,time:stamp},{start:stamp,time:stamp+3600}];
 const context={window:{},state:{modelRain:true},modelInfo:{ecmwf_ifs:['ECMWF Forecast']},source:'model',indices:{model:0},data:{model:{id:'ecmwf_ifs',scope:'public',name:'ECMWF Forecast',frames,license:'CC BY 4.0'}},isHourly:model=>model?.scope==='public',forecastFrames:()=>frames,validEnd:frame=>frame.time,renderHourlyOptions(){},hourly:{kind:'rain'},hourlyModes:{rain:{detail:'ฝนรายชั่วโมง'}},Date,$:node,date:t=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(t*1000))};
 node('development-model').value='ecmwf_ifs';
 vm.createContext(context);vm.runInContext(code.slice(code.indexOf(' function renderClock(){'),code.indexOf(' function stop(){')),context);
 context.renderClock();assert.equal(node('development-mini-time').dateTime,'2026-11-26T20:00:00.000Z');assert.match(node('development-mini-time').textContent,/27/);assert.match(node('development-mini-time').textContent,/03:00/);
 assert.equal(node('development-clock-title').textContent,'ECMWF Forecast');assert.ok(classes.has('ecmwf-timeline'));
 context.indices.model=1;context.renderClock();assert.match(node('development-mini-time').textContent,/04:00/);
 assert.match(node('development-time-info').textContent,/ฝนรายชั่วโมง/);
 context.state.modelRain=false;context.renderClock();assert.equal(node('development-mini-time').textContent,'—');assert.equal(node('development-mini-time').dateTime,undefined);
 assert.equal(classes.has('ecmwf-timeline'),false);
});
