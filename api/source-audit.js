import {loadRunnableSources} from '../collector/live-runtime.mjs';
import {loadSources} from '../collector/core.mjs';
import {runLiveScan} from '../collector/live-runtime.mjs';

export default async function handler(req,res){
  try{
    const all=loadSources(process.env.SORTIR_SOURCE_CONFIG||'config/sources.generated.json');
    const runnable=loadRunnableSources();
    const offset=Math.max(0,Number.parseInt(String(req.query?.offset??'0'),10)||0);
    const requested=Math.max(1,Number.parseInt(String(req.query?.limit??'40'),10)||40);
    const limit=Math.min(60,requested);
    const batch=runnable.slice(offset,offset+limit);
    if(!batch.length){
      res.setHeader('Cache-Control','private, no-store, max-age=0');
      return res.status(200).json({ok:true,auditedAt:new Date().toISOString(),total:runnable.length,registered:all.length,protected:all.filter(x=>x.access==='protected').length,offset,limit:0,nextOffset:null,sourceHealth:[],summary:{registered:all.length,runnable:runnable.length,scanned:0,reachable:0,productive:0,empty:0,errors:0,rateLimited:0,deduplicatedEvents:0}});
    }
    const scan=await runLiveScan(null,{sources:batch,concurrency:Math.min(20,batch.length),mode:'vercel-source-audit-batch'});
    const stats=scan.attemptStats||scan.payload?.stats||{};
    const sourceHealth=scan.payload?.sourceHealth||[];
    const summary={
      registered:all.length,runnable:runnable.length,scanned:sourceHealth.length,
      reachable:sourceHealth.filter(x=>x.reachable).length,
      productive:sourceHealth.filter(x=>x.productive).length,
      empty:sourceHealth.filter(x=>x.ok&&!x.productive).length,
      errors:sourceHealth.filter(x=>!x.ok&&!x.rateLimited).length,
      rateLimited:sourceHealth.filter(x=>x.rateLimited).length,
      deduplicatedEvents:stats.deduplicatedEvents||0
    };
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    return res.status(200).json({ok:true,accepted:!!scan.accepted,auditedAt:new Date().toISOString(),registered:all.length,protected:all.filter(x=>x.access==='protected').length,total:runnable.length,offset,limit:batch.length,nextOffset:offset+batch.length<runnable.length?offset+batch.length:null,summary,sourceHealth});
  }catch(e){
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    return res.status(500).json({ok:false,error:e?.message||String(e),sourceHealth:[]});
  }
}
