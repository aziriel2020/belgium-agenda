import {collectSource,dedupe,loadSources,pool,slug} from './core.mjs';

const CONFIG = process.env.SORTIR_SOURCE_CONFIG || 'config/sources.generated.json';

export function loadDirectSources(path=CONFIG){
  return loadSources(path).filter(s=>s.access==='direct');
}

export function loadRunnableSources(path=CONFIG){
  return loadSources(path).filter(s=>(s.access==='direct'||s.access==='public') && s.format!=='discord' && s.format!=='watch-only');
}

function sourcePriority(s){
  let score=0;
  if(s.access==='direct') score+=1000;
  if(s.sourceTier==='official') score+=500;
  if(s.kind==='official') score+=350;
  if(s.kind==='venue') score+=220;
  if(s.kind==='culture') score+=160;
  if(s.kind==='ticketing') score+=120;
  if(s.city) score+=20;
  if(s.format==='api'||s.format==='ics') score+=80;
  return score;
}

function cleanString(v=''){ return typeof v==='string'?v.trim():String(v??'').trim(); }
function validHttp(v){ try{ const u=new URL(v); return /^https?:$/.test(u.protocol)?u.href:null; }catch{return null;} }

export function sanitizeEvent(e, sourceById=new Map()){
  if(!e||typeof e!=='object') return null;
  const title=cleanString(e.title);
  const startMs=Date.parse(e.start);
  if(!title||!Number.isFinite(startMs)) return null;
  const source=sourceById.get(e.sourceId)||null;
  const start=new Date(startMs).toISOString();
  const endMs=e.end?Date.parse(e.end):NaN;
  const end=Number.isFinite(endMs)&&endMs>=startMs?new Date(endMs).toISOString():undefined;
  const url=validHttp(e.url)||validHttp(source?.url)||null;
  if(!url) return null;
  const images=[...new Set((Array.isArray(e.images)?e.images:[e.image]).map(validHttp).filter(Boolean))].slice(0,8);
  const categories=Array.isArray(e.categories)?e.categories.map(cleanString).filter(Boolean).slice(0,8):[];
  const longitude=Number(e.longitude), latitude=Number(e.latitude);
  const out={
    id:cleanString(e.id)||slug(`${title}-${start}-${url}`),
    title,
    start,
    venue:cleanString(e.venue),
    address:cleanString(e.address),
    city:cleanString(e.city),
    province:cleanString(e.province)||'Province à confirmer',
    images,
    dateOnly:!!e.dateOnly,
    url,
    sourceName:cleanString(e.sourceName)||cleanString(source?.name)||'Source publique',
    sourceId:cleanString(e.sourceId)||cleanString(source?.id),
    confidence:Number.isFinite(Number(e.confidence))?Math.max(0,Math.min(1,Number(e.confidence))):0.82,
    categories
  };
  if(end) out.end=end;
  if(cleanString(e.description)) out.description=cleanString(e.description);
  if(e.free===true||e.free===false) out.free=e.free;
  if(cleanString(e.price)) out.price=cleanString(e.price);
  if(Number.isFinite(longitude)&&longitude>=-180&&longitude<=180) out.longitude=longitude;
  if(Number.isFinite(latitude)&&latitude>=-90&&latitude<=90) out.latitude=latitude;
  return out;
}

async function scanSources(sources,concurrency){
  return pool(sources,concurrency,async source=>{
    const started=Date.now();
    try{
      const r=await collectSource(source,{deep:false});
      return {...r,durationMs:Date.now()-started};
    }catch(error){
      return {source,events:[],ok:false,reachable:false,pages:0,rateLimited:false,error:error?.message||String(error),durationMs:Date.now()-started};
    }
  });
}

function healthRow(r){
  return {
    id:r.source?.id||'', name:r.source?.name||'', url:r.source?.url||'',
    access:r.source?.access||'', kind:r.source?.kind||'', format:r.source?.format||'',
    reachable:!!r.reachable, ok:!!r.ok, productive:(r.events||[]).length>0,
    events:(r.events||[]).length, pages:r.pages||0, rateLimited:!!r.rateLimited,
    error:r.error||null, durationMs:r.durationMs||0
  };
}

export async function runLiveScan(_previousIgnored,{sources=null,concurrency=22,mode='vercel-live',full=false,supplementalLimit=90}={}){
  const started=Date.now();
  const registry=loadSources(CONFIG);
  const direct=registry.filter(s=>s.access==='direct');
  const publicSources=registry.filter(s=>s.access==='public').sort((a,b)=>sourcePriority(b)-sourcePriority(a));
  let selected;
  if(sources) selected=sources;
  else if(full) selected=[...direct,...publicSources];
  else selected=[...direct,...publicSources.slice(0,supplementalLimit)];

  // Deduplicate exact URL/id duplicates before hitting external sites.
  const seen=new Set();
  selected=selected.filter(s=>{const k=String(s.url||s.id).replace(/#.*$/,'').replace(/\/$/,''); if(seen.has(k))return false; seen.add(k); return true;});
  const results=await scanSources(selected,concurrency);
  const sourceById=new Map(registry.map(s=>[s.id,s]));
  const raw=results.flatMap(r=>r.events||[]);
  const sanitized=raw.map(e=>sanitizeEvent(e,sourceById)).filter(Boolean);
  const events=dedupe(sanitized).filter(e=>Number.isFinite(Date.parse(e.start)));

  const successful=results.filter(r=>r.ok);
  const productive=successful.filter(r=>(r.events||[]).length>0);
  // Classify by the source actually scanned, not only by the registry loaded at module start.
  // This keeps audits/custom source batches and runtime tests truthful.
  const productiveDirect=productive.filter(r=>r.source?.access==='direct');
  const productiveSupplemental=productive.filter(r=>r.source?.access!=='direct');
  const attemptedAt=new Date().toISOString();
  const minProductive=Math.max(4,Math.min(selected.length,Math.ceil(Math.min(direct.length,selected.length)*0.04)));
  const accepted=events.length>=8&&productive.length>=minProductive;
  const stats={
    registeredSources:registry.length,
    automaticSources:direct.length,
    scannedSources:selected.length,
    reachableSources:results.filter(r=>r.reachable).length,
    productiveSources:productiveDirect.length,
    productiveSupplementalSources:productiveSupplemental.length,
    totalProductiveSources:productive.length,
    emptySources:successful.length-productive.length,
    errorSources:results.filter(r=>!r.ok&&!r.rateLimited).length,
    rateLimitedSources:results.filter(r=>r.rateLimited).length,
    successfulSources:successful.length,
    rawEvents:raw.length,
    validEvents:sanitized.length,
    invalidEventsDropped:Math.max(0,raw.length-sanitized.length),
    deduplicatedEvents:events.length,
    duplicateEventsRemoved:Math.max(0,sanitized.length-events.length),
    publicSources:registry.filter(s=>s.access==='public').length,
    protectedSources:registry.filter(s=>s.access==='protected').length,
    watchSources:registry.filter(s=>s.access==='watch').length,
    durationMs:Date.now()-started,
    collectorMode:mode,
    collectorVersion:'18.6.0-source-engine',
    collectorAttemptedAt:attemptedAt,
    scanAccepted:accepted,
    minProductiveRequired:minProductive,
    fresh:accepted,
    ageMs:accepted?0:null,
    dataOrigin:accepted?'vercel-live-source-engine':'live-scan-failed',
    fullScan:!!full
  };
  return {
    accepted,
    payload:{generatedAt:accepted?attemptedAt:null,events:accepted?events:[],stats,sourceHealth:results.map(healthRow)},
    attemptStats:stats,
    results
  };
}
