// Same repository/LAB/auth, loopback-only fixture preview. No cloud registration.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {candidateWorker} from '../../RMWeather-access/worker/lab-simplified-candidate.mjs';
if(!process.argv.includes('--fixture-auth')||process.env.GITHUB_ACTIONS)throw Error('Local fixture preview only');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),origin='http://127.0.0.1:8767';
const {default:worker,passwordHash}=await candidateWorker();
class Bucket{
 constructor(){this.objects=new Map();this.seq=0;}
 async get(key){const o=this.objects.get(key);if(!o)return null;const b=o.bytes.slice();return {etag:o.etag,body:new Response(b).body,json:async()=>JSON.parse(new TextDecoder().decode(b)),text:async()=>new TextDecoder().decode(b),arrayBuffer:async()=>b.buffer};}
 async put(key,value,options={}){const old=this.objects.get(key),c=options.onlyIf;if(c?.etagMatches&&c.etagMatches!==old?.etag||c?.etagDoesNotMatch==='*'&&old)return null;const etag=String(++this.seq);this.objects.set(key,{etag,bytes:typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value)});return {etag};}
 async delete(key){for(const k of Array.isArray(key)?key:[key])this.objects.delete(k);}
 async list({prefix}){return {objects:[...this.objects.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false};}
}
const env={BUCKET:new Bucket(),AUTH_USERNAME:'lab-test',AUTH_PASSWORD_SALT:'local-fixture-salt',AUTH_PASSWORD_HASH:await passwordHash('preview-only-pass','local-fixture-salt'),AUTH_RATE_PEPPER:'fixture-only',UPLOAD_TOKEN:'p'.repeat(64),LAB_UPLOAD_TOKEN:'l'.repeat(64),ALLOWED_ORIGIN:origin};
const files={};for(const name of ['manifest.json','health.json','settings.json','forecast/ecmwf_ifs.json']){const b=await readFile(resolve(root,'data/lab-cache/simplified/preview-fixture',name));files[name]={data:b.toString('base64'),sha256:Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex')};}
const seed=await worker.fetch(new Request(origin+'/lab/admin/snapshot',{method:'POST',headers:{Authorization:'Bearer '+env.LAB_UPLOAD_TOKEN,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({files})}),env);if(!seed.ok)throw Error('Fixture snapshot rejected: '+seed.status);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf'};
const csp="default-src 'self' data: blob:; script-src 'self' https://unpkg.com 'unsafe-inline' 'unsafe-eval'; style-src 'self' https://unpkg.com 'unsafe-inline'; connect-src 'self' data: blob:; img-src 'self' data: blob:; font-src 'self'; worker-src blob:; frame-src 'none'";
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,origin),path=decodeURIComponent(u.pathname);
 if(path.startsWith('/lab/')){const parts=[];for await(const part of req)parts.push(part);const r=await worker.fetch(new Request(u,{method:req.method,headers:{...req.headers,'cf-connecting-ip':'192.0.2.55'},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(parts)})}),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;}
 if(path==='/offline-base.json'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({version:8,sources:{},layers:[{id:'offline-background',type:'background',paint:{'background-color':'#dce7e3'}}]}));return;}
 if(path!=='/data/config/model-rain-palettes.json'&&path.split('/').some(p=>['.git','data','lab_v2','lab-cache','lab-fallback','development'].includes(p)))throw Error('Private path');
 const relative=path==='/'?'index.html':path.slice(1),filename=resolve(root,relative);if(!filename.startsWith(root+sep))throw Error('Outside root');let body=await readFile(filename);
 if(relative==='assets/lab-access.js')body=Buffer.from(body.toString().replaceAll('https://rmweather-development-access.rachane-16.chatgpt.site',origin));
 if(relative==='assets/app.js')body=Buffer.from(body.toString().replaceAll('https://tiles.openfreemap.org/styles/positron',origin+'/offline-base.json'));
 if(relative==='assets/pwa.js')body=Buffer.from('// No PWA registration or cache in local fixture preview');
 if(relative==='index.html')body=Buffer.from(body.toString().replace('<body>','<body><div style="position:fixed;bottom:0;left:0;z-index:99999;background:#fff4cc;font-size:11px;padding:2px 8px">SYNTHETIC FIXTURE · Offline map background · ไม่มีข้อมูลพยากรณ์จริง / external data blocked</div>'));
 res.writeHead(200,{'Content-Type':types[extname(filename)]||'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':csp});res.end(body);
 }catch{res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found');}});
server.listen(8767,'127.0.0.1',()=>console.log('Simplified LAB fixture preview: '+origin));
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
