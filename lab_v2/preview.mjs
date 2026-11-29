// Workstation-only view of the existing LAB. Does not publish or download forecasts.
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
if(!process.argv.includes('--fixture-auth'))throw Error('Explicit disposable preview authentication required');
if(process.env.GITHUB_ACTIONS)throw Error('No preview server in hosted workflows');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),origin='http://127.0.0.1:8766';
const finalConfig=JSON.parse(await readFile(resolve(root,'lab_v2/operational_config.json'),'utf8'));
if(finalConfig.forecast_hours!==120||finalConfig.enabled||finalConfig.cloud_execution_enabled||finalConfig.scheduled_updates_enabled||finalConfig.public_integration_enabled)throw Error('Disabled final configuration required');
const {default:old,passwordHash}=await import(pathToFileURL(resolve(root,'../RMWeather-access/worker/access.js')));
const {default:v2}=await import(pathToFileURL(resolve(root,'../RMWeather-access/worker/lab-v2.js')));
class Bucket{
 constructor(){this.objects=new Map();this.sequence=0;}
 async get(key){const o=this.objects.get(key);if(!o)return null;const bytes=o.bytes.slice();return {etag:o.etag,httpMetadata:o.httpMetadata,body:new Response(bytes).body,text:async()=>new TextDecoder().decode(bytes),json:async()=>JSON.parse(new TextDecoder().decode(bytes)),arrayBuffer:async()=>bytes.buffer};}
 async put(key,value,options={}){const old=this.objects.get(key),c=options.onlyIf;if(c?.etagMatches&&c.etagMatches!==old?.etag||c?.etagDoesNotMatch==='*'&&old)return null;const etag=String(++this.sequence);this.objects.set(key,{etag,bytes:typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value),httpMetadata:options.httpMetadata});return {etag};}
 async delete(key){for(const k of Array.isArray(key)?key:[key])this.objects.delete(k);}
 async list({prefix}){return {objects:[...this.objects.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}
}
const env={BUCKET:new Bucket(),AUTH_USERNAME:'lab-test',AUTH_PASSWORD_SALT:'preview-only-salt',AUTH_PASSWORD_HASH:await passwordHash('preview-only-pass','preview-only-salt'),AUTH_RATE_PEPPER:'preview-only',UPLOAD_TOKEN:'a'.repeat(64),LAB_UPLOAD_TOKEN:'b'.repeat(64),ALLOWED_ORIGIN:origin};
const ve={LAB_V2_BUCKET:new Bucket(),LAB_V2_ENABLED:'true',LAB_V2_ZERO_COST_VERIFIED:'true',ECMWF_GRIB2_ENABLED:'true',NOAA_GFS_GRIB2_ENABLED:'true',PUBLIC_INTEGRATION_ENABLED:'false',LAB_SCHEDULE_ENABLED:'false',WEATHERNEXT3_ENABLED:'false',LAB_V2_UPLOAD_TOKEN:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),ALLOWED_ORIGIN:origin,AUTH_GATEWAY:{fetch:request=>old.fetch(request,env)}};
const control=resolve(root,'data/lab-cache/v2/preview-control.json');await writeFile(control,JSON.stringify({enabled:true}));
async function internal(worker,environment,path,body,token){return worker.fetch(new Request(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)}),environment);}
const folder=resolve(root,'data/lab-cache'),manifest=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8')),files={};
for(const name of ['manifest.json','health.json','settings.json',...manifest.datasets.map(d=>d.file)]){
 const bytes=await readFile(resolve(folder,name));files[name]={data:bytes.toString('base64'),sha256:Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')};
}
if(!(await internal(old,env,'/lab/admin/snapshot',{files},env.LAB_UPLOAD_TOKEN)).ok)throw Error('Existing LAB cache seed rejected');
for(const model of ['gfs_global','ecmwf_ifs']){
 const dataset=JSON.parse(await readFile(resolve(folder,'v2/local-poc',model+'.json'),'utf8'));
 const permit=await internal(v2,ve,'/lab-v2/admin/reserve',{model_id:model},ve.LAB_V2_UPLOAD_TOKEN);if(!permit.ok)throw Error('V2 seed budget rejected');
 const result=await internal(v2,ve,'/lab-v2/admin/snapshot',{reservation:(await permit.json()).reservation,dataset},ve.LAB_V2_UPLOAD_TOKEN);if(!result.ok)throw Error('V2 cache seed rejected');
}
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin),path=decodeURIComponent(url.pathname);
  if(path.startsWith('/lab-v2/')&&!path.startsWith('/lab-v2/static/')){
   ve.LAB_V2_ENABLED=JSON.parse(await readFile(control,'utf8')).enabled?'true':'false';
  }
  if(path.startsWith('/lab/')||path.startsWith('/lab-v2/')&&!path.startsWith('/lab-v2/static/')){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const request=new Request(url,{method:req.method,headers:{...req.headers,'cf-connecting-ip':'192.0.2.55'},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
   const r=await (path.startsWith('/lab-v2/')?v2.fetch(request,ve):old.fetch(request,env));res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;
  }
  if(path.split('/').some(p=>['lab','lab-cache','lab-fallback','development','development-fallback'].includes(p)))throw Error('Private cache');
  let relative=path==='/'?'index.html':path.slice(1);
  if(relative.startsWith('lab-v2/static/')){const key=relative.slice('lab-v2/static/'.length);if(!['data.js','access.js','ui.js','ui.css'].includes(key))throw Error('Private module');relative='lab_v2/'+key;}
  else if(relative.startsWith('lab_v2/'))throw Error('Private module');
  const filename=resolve(root,relative);if(!filename.startsWith(root+sep))throw Error('Outside preview');
  let bytes=await readFile(filename);
  if(relative==='index.html')bytes=Buffer.from(bytes.toString().replace('</head>','<link rel="stylesheet" href="/lab-v2/static/ui.css"><script defer src="/lab-v2/static/data.js"></script><script defer src="/lab-v2/static/access.js"></script><script defer src="/lab-v2/static/ui.js"></script></head>'));
  if(relative==='assets/lab-access.js')bytes=Buffer.from(bytes.toString().replaceAll('https://rmweather-development-access.rachane-16.chatgpt.site',origin).replace('return Object.freeze({login,logout,current,clear,',`return Object.freeze({login,logout,current,clear,async v2Request(path,options){if(!current()||!path.startsWith('/lab-v2/'))throw Error('LAB session required');return fetch(base+path,{...options,headers:{Authorization:'Bearer '+token}});},`));
  if(relative==='assets/lab.js')bytes=Buffer.from(bytes.toString().replace(/\}\)\(\);\s*$/,`window.addEventListener('rmweather-v2-ready',()=>installV2Lab({session:access,host:dashboard,getParentMap:()=>labMap,request:(path,options)=>access.v2Request(path,options),finalConfig:${JSON.stringify(finalConfig)}}),{once:true});\n})();`));
  res.writeHead(200,{'Content-Type':types[extname(filename)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');}
});
server.listen(8766,'127.0.0.1',()=>console.log('Local authenticated LAB V2 preview ready: '+origin));
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
