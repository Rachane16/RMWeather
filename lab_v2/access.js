'use strict';
// Pass the existing LAB memory-session request callback. No second password,
// browser storage, fallback to Public data, or on-page Public integration.
function createV2Access({request,onClear}){
 let revision=0,active=false;const pending=new Set(),inflight=new Map();
 function clear(){revision++;active=false;for(const c of pending)c.abort();pending.clear();inflight.clear();onClear?.();}
 async function read(path){
  const version=revision,c=new AbortController();pending.add(c);
  try{const response=await request('/lab-v2/'+path,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal:c.signal});
   if(version!==revision)throw Error('V2 session cleared');
   if(!response.ok){clear();throw Error('V2 unavailable');}
   const value=await response.json();if(version!==revision)throw Error('V2 session cleared');return value;
  }catch(error){if(version===revision)clear();throw error;}finally{pending.delete(c);}
 }
 function shared(path){
  if(inflight.has(path))return inflight.get(path);
  const version=revision,promise=read(path).finally(()=>{if(version===revision&&inflight.get(path)===promise)inflight.delete(path);});
  inflight.set(path,promise);return promise;
 }
 return Object.freeze({clear,
  async select(model,snapshot){
   if(!['ecmwf_ifs','gfs_global'].includes(model)||snapshot!==undefined&&!/^[-a-f0-9]{36}$/.test(snapshot))throw Error('Invalid V2 selection');
   const value=await shared('data/selection/'+model+'.json'+(snapshot?'?snapshot='+snapshot:''));
   if(value.scope!=='lab-v2-selection'||value.capabilities?.scope!=='lab-v2'||value.capabilities.enabled!==true||value.manifest?.scope!=='lab-v2'||!/^[-a-f0-9]{36}$/.test(value.manifest.snapshot)||snapshot&&value.manifest.snapshot!==snapshot||value.dataset?.model_id!==model){clear();throw Error('Invalid V2 selection bundle');}
   active=true;return value;
  },
  async capabilities(){const value=await shared('capabilities');if(value.scope!=='lab-v2'||value.enabled!==true){clear();throw Error('V2 disabled');}active=true;return value;},
  async json(model,snapshot){if(!active||!['ecmwf_ifs','gfs_global'].includes(model)||!/^[-a-f0-9]{36}$/.test(snapshot))throw Error('V2 data not selected');return read('data/'+model+'.json?snapshot='+snapshot);},
  async manifest(){if(!active)throw Error('V2 disabled');return read('data/manifest.json');}
 });
}
// Keep the original 60s revocation-check cadence while visible. Successful
// protected reads reset the next heartbeat instead of adding a duplicate call.
// Hiding the document clears private data immediately; no idle background polls.
function createV2Heartbeat({validate,clear,visible=()=>!document.hidden,now=()=>Date.now(),schedule=setTimeout,cancel=clearTimeout}){
 let timer=null,version=0;
 function stop(){version++;if(timer!==null)cancel(timer);timer=null;}
 function validated(){stop();const generation=version;
  if(!visible()){clear();return;}
  const deadline=now()+60000;
  timer=schedule(async()=>{
   timer=null;if(generation!==version)return;
   if(!visible()){stop();clear();return;}
   try{await validate();if(generation===version)validated();}catch{if(generation===version){stop();clear();}}
  },Math.max(0,deadline-now()));
 }
 return Object.freeze({validated,stop,visibilityChanged(){if(!visible()){stop();clear();}}});
}
if(typeof module!=='undefined')module.exports={createV2Access,createV2Heartbeat};
