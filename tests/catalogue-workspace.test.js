const {test}=require('node:test'),assert=require('node:assert/strict');
const {selection,DEFAULTS}=require('../assets/catalogue-workspace.js');
test('switching catalogue replaces earlier data by default and air begins with stations/IDW plus hotspots',()=>{
 const p=selection('data','air',false,{data:2,air:0,model:0});assert.equal(p.replace,true);assert.equal(p.off,false);assert.equal(p.current,'air');assert.deepEqual(p.defaults,['air4thai','hotspots']);assert.deepEqual(DEFAULTS.data,['rainviewer','wind']);assert.deepEqual(DEFAULTS.model,['ecmwf_ifs']);
});
test('clicking an active catalogue again turns it off, while a fresh catalogue can be reopened',()=>{
 for(const group of Object.keys(DEFAULTS)){const p=selection(group,group,false,{[group]:2});assert.equal(p.off,true);assert.equal(p.current,null);assert.deepEqual(p.defaults,[]);assert.equal(selection(null,group,false,{[group]:0}).replace,true);}
});
test('cross-category overlays require the explicit overlay choice, including model and air combinations',()=>{
 for(const group of ['data','air','model']){const p=selection('air',group,true,{data:2,air:0,model:1});assert.equal(p.replace,false);assert.equal(p.off,false);assert.equal(p.current,group);}
 assert.throws(()=>selection('data','unknown',false,{}));
});
test('the rain catalogue adds an ECMWF shortcut before the weather map to the same model',()=>{
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const group=html.match(/<section class="layer-group" data-catalogue-group="data"><h2>ฝนและลม<\/h2>[\s\S]*?<\/section>/)[0];
 const cards=[...group.matchAll(/data-layer-card="([^"]+)"/g)].map(match=>match[1]);
 assert.deepEqual(cards,['rainviewer','wind','ecmwf-forecast','weather-map']);
 const models=[...html.matchAll(/data-model-preset="ecmwf_ifs"[^>]*>[\s\S]*?<strong>([^<]+)<\/strong>/g)];
 assert.deepEqual(models.map(match=>match[1]),['ECMWF Forecast','ECMWF Forecast']);
});
