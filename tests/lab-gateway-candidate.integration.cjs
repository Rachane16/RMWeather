const {test}=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{readFileSync}=require('node:fs');
class Bucket{
 constructor(){this.objects=new Map();this.seq=0;}
 async get(key){const o=this.objects.get(key);if(!o)return null;const b=typeof o.body==='string'?new TextEncoder().encode(o.body):o.body;return {etag:o.etag,body:new Response(b).body,text:async()=>new TextDecoder().decode(b),json:async()=>JSON.parse(new TextDecoder().decode(b)),arrayBuffer:async()=>b.buffer};}
 async put(key,body,opts={}){const old=this.objects.get(key),c=opts.onlyIf;if(c?.etagMatches&&c.etagMatches!==old?.etag||c?.etagDoesNotMatch==='*'&&old)return null;const etag=String(++this.seq);this.objects.set(key,{etag,body});return {etag};}
 async delete(keys){for(const k of Array.isArray(keys)?keys:[keys])this.objects.delete(k);}
 async list({prefix}){return {objects:[...this.objects.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false};}
}
const origin='https://rachane16.github.io',pub='p'.repeat(64),lab='l'.repeat(64);
function req(path,token,body){return new Request('https://fixture.test'+path,{method:body?'POST':'GET',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});}
const snapshot=()=>JSON.parse(execFileSync('python',['-c','import json;from scripts.lab_fixture import fixture,files;print(json.dumps({"files":files(fixture(0))}))'],{encoding:'utf8'}));
test('patched gateway preserves authenticated schema-2 reads until complete schema-3 promotion',async()=>{
 const {candidateWorker}=await import('../../RMWeather-access/worker/lab-simplified-candidate.mjs'),m=await candidateWorker();
 const e={BUCKET:new Bucket(),AUTH_USERNAME:'fixture',AUTH_PASSWORD_SALT:'salt',AUTH_PASSWORD_HASH:await m.passwordHash('fixture-pass','salt'),AUTH_RATE_PEPPER:'fixture',UPLOAD_TOKEN:pub,LAB_UPLOAD_TOKEN:lab};
 const legacy={scope:'lab',schema_version:2,model_id:'gfs_global',grid:{nx:13,ny:11,step:.75}};
 await e.BUCKET.put('lab/current.json',JSON.stringify({id:'legacy',files:['manifest.json','forecast/gfs_global.json']}));
 await e.BUCKET.put('lab/snapshots/legacy/manifest.json',JSON.stringify({scope:'lab',schema_version:1,datasets:[{id:'gfs_global',file:'forecast/gfs_global.json'}]}));
 await e.BUCKET.put('lab/snapshots/legacy/forecast/gfs_global.json',JSON.stringify(legacy));
 const login=await m.default.fetch(req('/lab/auth/login',null,{username:'fixture',password:'fixture-pass'}),e),{token}=await login.json();
 assert.equal((await m.default.fetch(req('/lab/data/forecast/gfs_global.json'),e)).status,401);
 assert.deepEqual(await (await m.default.fetch(req('/lab/data/forecast/gfs_global.json',token),e)).json(),legacy);
 assert.equal((await m.default.fetch(req('/lab/admin/snapshot',lab,snapshot()),e)).status,200);
 assert.equal((await m.default.fetch(req('/lab/data/forecast/gfs_global.json',token),e)).status,404);
 assert.equal((await m.default.fetch(req('/lab/data/forecast/gfs_global.json?snapshot=legacy',token),e)).status,200);
 assert.equal((await m.default.fetch(req('/lab/data/forecast/ecmwf_ifs.json',token),e)).status,200);
});
test('deployed gateway bytes/build are unchanged; candidate accepts only complete simplified LAB and preserves Public',async()=>{
 const originalSource=execFileSync('git',['-C','../RMWeather-access','show','0682a10171f825a49b807a19422d1cca2e2090f2:worker/access.js'],{encoding:'utf8'});
 assert.equal(readFileSync('../RMWeather-access/worker/access.js','utf8').replaceAll('\r\n','\n'),originalSource.replaceAll('\r\n','\n'));
 const {candidateWorker}=await import('../../RMWeather-access/worker/lab-simplified-candidate.mjs'),m=await candidateWorker();
 const old=await import('../../RMWeather-access/worker/access.js');
 const e={BUCKET:new Bucket(),AUTH_USERNAME:'fixture',AUTH_PASSWORD_SALT:'salt',AUTH_PASSWORD_HASH:await m.passwordHash('fixture-pass','salt'),AUTH_RATE_PEPPER:'fixture',UPLOAD_TOKEN:pub,LAB_UPLOAD_TOKEN:lab};
 await e.BUCKET.put('current.json',JSON.stringify({id:'public',files:['gfs_global.json']}));await e.BUCKET.put('snapshots/public/gfs_global.json','{"unchanged":true}');
 const body=snapshot();assert.equal((await old.default.fetch(req('/lab/admin/snapshot',lab,body),e)).status,400);
 assert.equal((await m.default.fetch(req('/lab/admin/snapshot',lab,body),e)).status,200);
 const pointer=JSON.stringify(await (await e.BUCKET.get('lab/current.json')).json());
 body.files['forecast/gfs_global.json']=body.files['forecast/ecmwf_ifs.json'];assert.equal((await m.default.fetch(req('/lab/admin/snapshot',lab,body),e)).status,400);
 assert.equal(JSON.stringify(await (await e.BUCKET.get('lab/current.json')).json()),pointer);
 assert.deepEqual(await (await m.default.fetch(req('/public/data/gfs_global.json'),e)).json(),{unchanged:true});
 const login=await m.default.fetch(req('/lab/auth/login',null,{username:'fixture',password:'fixture-pass'}),e);assert.equal(login.status,200);const {token}=await login.json();
 assert.equal((await m.default.fetch(req('/lab/data/manifest.json',token),e)).status,200);
 assert.equal((await m.default.fetch(req('/lab/auth/logout',token,{}),e)).status,200);assert.equal((await m.default.fetch(req('/lab/data/manifest.json',token),e)).status,401);
 const build=readFileSync('../RMWeather-access/scripts/build.mjs','utf8');
 assert.match(build,/process.argv.includes\('--lab-simplified'\)/);assert.match(build,/else copyFileSync\('worker\/access.js'/);
});
test('candidate LAB monthly reservation protects future Public capacity without changing Public admission',async()=>{
 const {candidateWorker}=await import('../../RMWeather-access/worker/lab-simplified-candidate.mjs'),m=await candidateWorker();
 const e={BUCKET:new Bucket(),AUTH_USERNAME:'fixture',AUTH_PASSWORD_SALT:'salt',AUTH_PASSWORD_HASH:'hash',AUTH_RATE_PEPPER:'fixture',UPLOAD_TOKEN:pub,LAB_UPLOAD_TOKEN:lab};
 const saved=Date.now;Date.now=()=>Date.parse('2026-12-24T00:00:00Z');
 try{await e.BUCKET.put('usage/2026-12.json',JSON.stringify({days:{},month_calls:7584*23+440*45,prior_days_reserved:0,since:'2026-12-01'}));
  assert.equal((await m.default.fetch(req('/admin/budget',lab,{calls:440}),e)).status,429);
  assert.equal((await m.default.fetch(req('/admin/budget',pub,{calls:10}),e)).status,200);
 }finally{Date.now=saved;}
});
