const {test}=require('node:test'),assert=require('node:assert/strict');
const {createLabAccess}=require('../assets/lab-access.js');
const token='t'.repeat(43),stamp=1795900000000;
function fixture(handler){
 let id=0,clock=stamp;const timers=new Map(),calls=[];
 const access=createLabAccess({now:()=>clock,schedule:(fn,delay)=>{timers.set(++id,{fn,delay});return id;},cancel:id=>timers.delete(id),fetcher:async(url,options)=>{
  calls.push({url,options});return handler?handler(url,options):{ok:true,status:200,json:async()=>url.endsWith('/login')?{token,scope:'lab',username:'lab-test',expires:stamp+1800000}:{scope:'lab',username:'lab-test',expires:stamp+1800000,datasets:[]}};
 }});
 return {access,calls,timers,advance:ms=>clock+=ms};
}
test('LAB login, reads and logout use scoped bearer requests without storage or cookies',async()=>{
 const {access,calls}=fixture();await assert.rejects(access.json('manifest.json'),e=>e.status===401);assert.equal(calls.length,0);
 const result=await access.login('lab-test','test-only-password');assert.deepEqual(Object.keys(result).sort(),['expires','username']);
 assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.cache,'no-store');assert.equal(calls[0].options.headers.Authorization,undefined);
 await access.json('manifest.json');assert.ok(calls[1].url.endsWith('/lab/data/manifest.json'));assert.equal(calls[1].options.headers.Authorization,'Bearer '+token);
 for(const path of ['../manifest.json','/public/data/ecmwf_ifs.json','forecast/best_match.json'])await assert.rejects(access.json(path));
 await access.logout();assert.equal(access.current(),null);assert.ok(calls.at(-1).url.endsWith('/lab/auth/logout'));assert.equal(calls.at(-1).options.headers.Authorization,'Bearer '+token);
 await assert.rejects(access.json('manifest.json'),e=>e.status===401);
});

test('pinned LAB data validates the exact response SHA-256 before parsing',async()=>{
 const raw='{"scope":"lab","zero":0}',sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
 const f=fixture(async url=>url.endsWith('/login')?{ok:true,json:async()=>({token,scope:'lab',username:'lab-test',expires:stamp+1800000})}:new Response(raw));
 await f.access.login('lab-test','test-only-password');assert.deepEqual(await f.access.json('forecast/ecmwf_ifs.json',undefined,sha),{scope:'lab',zero:0});
 await assert.rejects(f.access.json('forecast/ecmwf_ifs.json',undefined,'0'.repeat(64)),/SHA-256/);
});
test('local expiry and server rejection clear the private session immediately',async()=>{
 const f=fixture();await f.access.login('lab-test','test-only-password');f.advance(1800001);assert.equal(f.access.current(),null);
 let rejected=false;
 const g=fixture(async url=>({ok:!rejected,status:rejected?401:200,json:async()=>({token,scope:'lab',username:'lab-test',expires:stamp+1800000})}));
 await g.access.login('lab-test','test-only-password');rejected=true;await assert.rejects(g.access.validate(),e=>e.status===401);assert.equal(g.access.current(),null);
});
test('logout cancels pending reads and late private responses cannot repopulate state',async()=>{
 let release,reading;
 const wait=new Promise(resolve=>release=resolve),f=fixture(async(url,options)=>{
  if(url.endsWith('/login'))return {ok:true,json:async()=>({token,scope:'lab',username:'lab-test',expires:stamp+1800000})};
  if(url.includes('/data/')){reading=options.signal;return {ok:true,json:async()=>{await wait;return {private:true};}};}
  return {ok:true,json:async()=>({ok:true})};
 });
 await f.access.login('lab-test','test-only-password');const pending=f.access.json('manifest.json');await Promise.resolve();await f.access.logout();assert.equal(reading.aborted,true);release();await assert.rejects(pending);assert.equal(f.access.current(),null);
});
test('missing login configuration, invalid session data and offline logout never unlock the client',async()=>{
 const bad=fixture(async()=>({ok:true,json:async()=>({token,username:'lab-test',expires:stamp+1800000})}));
 await assert.rejects(bad.access.login('lab-test','test-only-password'));assert.equal(bad.access.current(),null);
 let offline=false;const f=fixture(async url=>{if(offline)throw Error('offline');return {ok:true,json:async()=>({token,scope:'lab',username:'lab-test',expires:stamp+1800000})};});
 await f.access.login('lab-test','test-only-password');offline=true;await assert.rejects(f.access.logout(),/ยืนยัน/);assert.equal(f.access.current(),null);
});

test('LAB model requests pin an exact snapshot and reject query injection',async()=>{
 const f=fixture();await f.access.login('lab-test','test-only-password');const id='00000000-0000-4000-8000-000000000001';
 await f.access.json('forecast/ecmwf_ifs.json',id);assert.ok(f.calls.at(-1).url.endsWith('?snapshot='+id));
 await assert.rejects(f.access.json('forecast/ecmwf_ifs.json','../private?x=1'));
});
