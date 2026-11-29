// Offline integration: real V2 client/UI modules against a small DOM/map test
// surface. No browser, map tile request, provider request or cloud binding.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

test('V2 UI loads ECMWF only, lazily switches models and clears private state when hidden',async()=>{
 class Node{
  constructor(){this.nodes=new Map();this.children=[];this.hidden=false;this.style={};this.events={};}
  setAttribute(){} focus(){} addEventListener(type,fn){this.events[type]=fn;}
  querySelector(key){if(!this.nodes.has(key))this.nodes.set(key,new Node());return this.nodes.get(key);}
  querySelectorAll(){return [];}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  prepend(n){n.parent=this;this.children.unshift(n);}
  replaceChildren(...nodes){this.children=nodes;}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  getContext(){return {createImageData:()=>({data:new Uint8ClampedArray(192*192*4)}),putImageData(){}};}
  toDataURL(){return 'data:image/png;base64,fixture';}
 }
 const host=new Node();host.id='lab-dashboard';host.children=[new Node()];
 const doc={hidden:false,events:{},createElement:()=>new Node(),addEventListener(type,fn){this.events[type]=fn;}};
 let authenticated=true,sessionListener;const paths=[],timers=new Map();let timerId=0;
 const snapshot='12345678-1234-1234-1234-123456789012';
 const data=model=>({scope:'lab-v2',schema_version:1,stage:'small-sample-poc',model_id:model,model_run_at:0,collected_at:1,native_grid_degrees:model==='ecmwf_ifs'?.1:.25,grid:{west:100,north:8,nx:2,ny:2,step:model==='ecmwf_ifs'?.1:.25},units:{rain_mm:'mm/3h',u:'m/s',v:'m/s'},probability:null,frames:[{start:0,time:10800,forecast_lead_hours:3,rain_mm:[0,3,6,null],u:[1,2,3,4],v:[-1,-2,-3,-4]}]});
 const capabilities={scope:'lab-v2',enabled:true};
 const request=async path=>{
  paths.push(path);assert.ok(path.startsWith('/lab-v2/'));
  if(path.endsWith('/capabilities'))return new Response(JSON.stringify(capabilities));
  const model=path.includes('/ecmwf_ifs.json')?'ecmwf_ifs':'gfs_global';
  return new Response(JSON.stringify({scope:'lab-v2-selection',capabilities,manifest:{scope:'lab-v2',snapshot,datasets:[{id:'ecmwf_ifs'},{id:'gfs_global'}]},dataset:data(model)}));
 };
 const parent={gl:{getStyle:()=>({version:8,layers:[],sources:{}})},wind:{canvas:{hidden:false}}};let mapsRemoved=0;
 class WeatherMap{constructor(){this.gl={setStyle(){},on(){},fitBounds(){},remove(){mapsRemoved++;}};}setRain(){}setExperimentalWind(){}}
 const context=vm.createContext({window:{dispatchEvent(){},addEventListener(){}},Event,document:doc,innerWidth:1000,
  AbortController,Response,Intl,Date,Map,Set,Uint8ClampedArray,console,WeatherMap,
  setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:id=>timers.delete(id),
  developmentWind:()=>({}),LabData:{colour:()=>[0,0,0,0]},ModelRainPalettes:{legend:()=>({stops:['blue','red']})}});
 for(const file of ['access.js','data.js','ui.js'])vm.runInContext(fs.readFileSync('lab_v2/'+file,'utf8'),context);
 const ui=context.installV2Lab({host,session:{current:()=>authenticated,onChange:fn=>sessionListener=fn},getParentMap:()=>parent,request,finalConfig:JSON.parse(fs.readFileSync('lab_v2/operational_config.json','utf8'))});
 await ui.open();assert.deepEqual(paths,['/lab-v2/data/selection/ecmwf_ifs.json']);assert.equal(timers.size,1);
 const root=host.children.find(n=>n.id==='lab-v2-workspace');assert.ok(root);assert.equal(parent.wind.canvas.hidden,true);
 const dropdown=root.querySelector('[data-v2-model]');dropdown.value='gfs_global';await dropdown.onchange({target:dropdown});
 assert.equal(paths.length,2);assert.equal(paths[1],'/lab-v2/data/selection/gfs_global.json?snapshot='+snapshot);
 assert.match(root.querySelector('[data-v2-target]').textContent,/ทุก 1 ชม/);
 dropdown.value='ecmwf_ifs';await dropdown.onchange({target:dropdown});assert.equal(paths.at(-1),'/lab-v2/capabilities');assert.equal(timers.size,1);
 doc.hidden=true;doc.events.visibilitychange();assert.equal(mapsRemoved,1);assert.equal(timers.size,0);
 assert.equal(parent.wind.canvas.hidden,false);assert.ok(!host.children.includes(root));
 doc.hidden=false;await ui.open();assert.equal(paths.at(-1),'/lab-v2/data/selection/ecmwf_ifs.json');
 authenticated=false;sessionListener(null);assert.equal(mapsRemoved,2);assert.equal(timers.size,0);
});
