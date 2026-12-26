'use strict';

// Passwords go only to the existing HTTPS gateway. Sessions never enter storage.
function createLabAccess({fetcher=(...args)=>fetch(...args),base='https://rmweather-development-access.rachane-16.chatgpt.site',now=()=>Date.now(),schedule=setTimeout,cancel=clearTimeout}={}){
 const files=/^(?:manifest|health|settings|forecast\/(?:ecmwf_ifs|weathernext_3))\.json$/;
 let token='',user=null,generation=0,expiryTimer=null;
 const controllers=new Set(),listeners=new Set();
 const failure=(message,status)=>Object.assign(Error(message),{status});
 function clear(reason='logout'){
  ++generation;token='';user=null;if(expiryTimer!==null)cancel(expiryTimer);expiryTimer=null;
  controllers.forEach(controller=>controller.abort());controllers.clear();listeners.forEach(fn=>fn(null,reason));
 }
 function current(){if(user&&user.expires<=now())clear('expired');return user?{...user}:null;}
 async function request(path,{method='GET',body,authorized=true,expectedSHA}={}){
  if(authorized&&!current())throw failure('กรุณาเข้าสู่ RMWeather LAB',401);
  const version=generation,controller=new AbortController(),timer=schedule(()=>controller.abort(),15000);controllers.add(controller);
  try{
   const response=await fetcher(base+'/lab/'+path,{method,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
    headers:{...(body?{'Content-Type':'application/json'}:{}),...(authorized?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
   if(version!==generation)throw failure('คำขอถูกยกเลิก',0);
   if(!response.ok){if(authorized&&response.status===401)clear('expired');throw failure(response.status===429?'ลองเข้าสู่ระบบอีกครั้งในอีก 15 นาที':response.status===401?'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง':'LAB ยังไม่พร้อม กรุณาลองใหม่',response.status);}
   let value;if(expectedSHA!==undefined){if(!/^[a-f0-9]{64}$/.test(expectedSHA))throw failure('SHA-256 metadata ไม่ถูกต้อง',0);const raw=await response.text(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');if(hash!==expectedSHA)throw failure('ข้อมูล LAB ไม่ผ่าน SHA-256',0);value=JSON.parse(raw);}else value=await response.json();if(version!==generation)throw failure('คำขอถูกยกเลิก',0);return value;
  }catch(error){if(error.status!==undefined||error.name==='AbortError')throw error;throw failure('เชื่อมต่อ LAB ไม่สำเร็จ กรุณาลองใหม่',0);}finally{cancel(timer);controllers.delete(controller);}
 }
 async function login(username,password){
  clear();const value=await request('auth/login',{method:'POST',body:{username,password},authorized:false});
  if(value.scope!=='lab'||!/^[-_A-Za-z0-9]{32,128}$/.test(value.token||'')||typeof value.username!=='string'||!Number.isFinite(value.expires)||value.expires<=now()||value.expires>now()+31*60000)throw failure('ข้อมูลเซสชัน LAB ไม่ถูกต้อง',0);
  token=value.token;user={username:value.username,expires:value.expires};expiryTimer=schedule(()=>clear('expired'),Math.max(0,value.expires-now()));
  listeners.forEach(fn=>fn(current(),'login'));return current();
 }
 async function logout(){
  const previous=token;clear();if(!previous)return;
  try{
   const response=await fetcher(base+'/lab/auth/logout',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers:{Authorization:'Bearer '+previous,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(15000)});
   if(!response.ok&&response.status!==401)throw Error('Logout not confirmed');
  }catch{throw failure('ออกจากเครื่องแล้ว แต่ยังยืนยันการออกจากเซิร์ฟเวอร์ไม่ได้',0);}
 }
 return Object.freeze({login,logout,current,clear,
  async validate(){const value=await request('auth/session');if(value.scope!=='lab'||value.username!==user?.username){clear('expired');throw failure('เซสชัน LAB ไม่ถูกต้อง',401);}return current();},
  async json(file,snapshot,expectedSHA){if(!files.test(file)||snapshot&&!/^[a-f0-9-]{36}$/i.test(snapshot))throw failure('ชื่อข้อมูล LAB ไม่ถูกต้อง',0);return request('data/'+file+(snapshot?'?snapshot='+snapshot:''),{expectedSHA});},
  onChange(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
 });
}
if(typeof module!=='undefined')module.exports={createLabAccess};
