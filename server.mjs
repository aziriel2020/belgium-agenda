import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runLiveScan} from './collector/live-runtime.mjs';
import {loadSources} from './collector/core.mjs';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const PUBLIC=path.join(__dirname,'public');
const PORT=Number(process.env.PORT||4173);
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'};
function json(res,code,value){const body=Buffer.from(JSON.stringify(value));res.writeHead(code,{'content-type':'application/json; charset=utf-8','content-length':body.length,'cache-control':'no-store'});res.end(body);}
function sendFile(res,file){if(!fs.existsSync(file)||!fs.statSync(file).isFile())return false;const ext=path.extname(file).toLowerCase(),body=fs.readFileSync(file);res.writeHead(200,{'content-type':MIME[ext]||'application/octet-stream','content-length':body.length,'cache-control':'no-store'});res.end(body);return true;}
function safePublicPath(urlPath){const clean=decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/,''),p=path.normalize(path.join(PUBLIC,clean||'index.html'));return p.startsWith(PUBLIC)?p:null;}
const server=http.createServer(async(req,res)=>{const u=new URL(req.url,`http://${req.headers.host||'localhost'}`);
if(u.pathname==='/api/live'||u.pathname==='/api/events'){
  const force=u.searchParams.get('refresh')==='1', full=u.searchParams.get('full')==='1';
  const scan=await runLiveScan(null,{concurrency:full?30:(force?20:12),full,supplementalLimit:full?9999:(force?120:60),mode:full?'local-full-audit':force?'local-refresh':'local-live'});
  return scan.accepted?json(res,200,scan.payload):json(res,503,{error:'Live collection failed',generatedAt:null,events:[],stats:scan.attemptStats,sourceHealth:scan.payload?.sourceHealth||[]});
}
if(u.pathname==='/api/sources'){
  const sources=loadSources(path.join(__dirname,'config/sources.generated.json'));
  const counts={registered:sources.length,direct:sources.filter(s=>s.access==='direct').length,public:sources.filter(s=>s.access==='public').length,protected:sources.filter(s=>s.access==='protected').length};
  return json(res,200,{counts,sources});
}
if(u.pathname==='/api/source-audit'){
  const sources=loadSources(path.join(__dirname,'config/sources.generated.json')).filter(s=>(s.access==='direct'||s.access==='public')&&s.format!=='watch-only'&&s.format!=='discord');
  const offset=Math.max(0,Number(u.searchParams.get('offset')||0)||0),limit=Math.min(60,Math.max(1,Number(u.searchParams.get('limit')||40)||40)),batch=sources.slice(offset,offset+limit);
  const scan=await runLiveScan(null,{sources:batch,concurrency:Math.min(20,batch.length||1),mode:'local-source-audit-batch'});
  return json(res,200,{ok:true,auditedAt:new Date().toISOString(),total:sources.length,registered:loadSources(path.join(__dirname,'config/sources.generated.json')).length,offset,limit:batch.length,nextOffset:offset+batch.length<sources.length?offset+batch.length:null,sourceHealth:scan.payload?.sourceHealth||[]});
}
if(u.pathname==='/api/social-radar'){
  const registry=JSON.parse(fs.readFileSync(path.join(__dirname,'config/social-radars.json'),'utf8'));
  return json(res,200,{ok:true,generatedAt:new Date().toISOString(),counts:{hashtags:registry.hashtags.length,queries:registry.queries.length,accounts:registry.accounts.length,groups:registry.groups.length,directSocial:registry.directSocial.length},adapters:{x:{configured:!!process.env.X_BEARER_TOKEN},meta:{configured:!!process.env.META_ACCESS_TOKEN}},registry,xPosts:[]});
}
const p=safePublicPath(u.pathname);if(p&&sendFile(res,p))return;sendFile(res,path.join(PUBLIC,'index.html'))||res.writeHead(404).end('Not found');});
server.listen(PORT,'127.0.0.1',()=>console.log(`SORTIR.BE live-only server: http://127.0.0.1:${PORT}`));
