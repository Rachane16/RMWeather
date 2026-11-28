'use strict';
// Pass the existing LAB memory-session request callback. No second password,
// browser storage, fallback to Public data, or on-page Public integration.
function createV2Access({request,onClear}){
 let revision=0,active=false;const pending=new Set();
 function clear(){revision++;active=false;for(const c of pending)c.abort();pending.clear();onClear?.();}
 async function read(path){
  const version=revision,c=new AbortController();pending.add(c);
  try{const response=await request('/lab-v2/'+path,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal:c.signal});
   if(version!==revision)throw Error('V2 session cleared');
   if(!response.ok){clear();throw Error('V2 unavailable');}
   const value=await response.json();if(version!==revision)throw Error('V2 session cleared');return value;
  }catch(error){if(version===revision)clear();throw error;}finally{pending.delete(c);}
 }
 return Object.freeze({clear,
  async capabilities(){const value=await read('capabilities');if(value.scope!=='lab-v2'||value.enabled!==true){clear();throw Error('V2 disabled');}active=true;return value;},
  async json(model,snapshot){if(!active||!['ecmwf_ifs','gfs_global'].includes(model)||!/^[-a-f0-9]{36}$/.test(snapshot))throw Error('V2 data not selected');return read('data/'+model+'.json?snapshot='+snapshot);},
  async manifest(){if(!active)throw Error('V2 disabled');return read('data/manifest.json');}
 });
}
if(typeof module!=='undefined')module.exports={createV2Access};
