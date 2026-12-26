const {test}=require('node:test'),assert=require('node:assert/strict');
const {precipitationKey:key}=require('../assets/precipitation-legend.js');
test('radar reflection, model rain, and accumulation cannot share misleading units',()=>{
 assert.equal(key('rainviewer').unit,'');
 const model=key('radar',null,{modelOn:true,source:'model',model:{name:'IFS'}});
 assert.equal(model.unit,'mm/h');assert.deepEqual(model.ticks,['0','0.6','3','12','50','200']);assert.equal(model.secondary,undefined);assert.equal(model.profile,'windy-reference-v1');
 assert.equal(key(null,null,{}),null);
});

test('radar image sources use verbal levels while RainViewer TMD levels and model units stay independent',()=>{
 for(const provider of ['nowcast','radar']){
  const radar=key(provider,{id:'dbz'});assert.deepEqual(radar.ticks,['ฝนอ่อน','ปานกลาง','ฝนหนัก','หนักมาก']);assert.equal(radar.unit,'');
 }
 assert.equal(key('rainviewer').unit,'');
 assert.equal(key(null,null,{modelOn:true,model:{name:'IFS'},source:'model'}).unit,'mm/h');
});

test('SWIRLS has its own visible source-colour legend without an invented numeric conversion',()=>{
 const swirls=key('nowcast');
 assert.ok(swirls.label.includes('SWIRLS'));assert.ok(swirls.stops.length>1);
 assert.ok(swirls.ticks.length>1);assert.equal(swirls.unit,'');
 assert.notDeepEqual(swirls.stops,key('rainviewer').stops);
});

test('the public hourly ECMWF view uses the Dev Beta colours and units for all three products',()=>{
 const lab=require('../assets/lab-data.js');
 const forecast={modelOn:true,source:'model',model:{id:'ecmwf_ifs',scope:'public',name:'ECMWF Forecast'}};
 const ecmwf=key('rainviewer',null,forecast);
 assert.equal(ecmwf.label,'ECMWF Forecast · ฝนรายชั่วโมง');
 assert.equal(ecmwf.compact,true);
 assert.equal(ecmwf.unit,'mm/h');
 assert.deepEqual(ecmwf.ticks,['0','0.6','3','12','50','200']);
 const accumulation=key('rainviewer',null,{...forecast,hourlyKind:'accumulation'});
 assert.equal(accumulation.unit,'mm');
 assert.equal(accumulation.gradient,lab.accumulationLegend().gradient);
 const probability=key('rainviewer',null,{...forecast,hourlyKind:'probability'});
 assert.equal(probability.unit,'%');
 assert.deepEqual(probability.colours,lab.bands('probability').map(([, ,rgb])=>rgb));
});
