import {loadSources} from '../collector/core.mjs';
export default async function handler(req,res){
  try{
    const sources=loadSources(process.env.SORTIR_SOURCE_CONFIG||'config/sources.generated.json');
    const counts={
      registered:sources.length,
      direct:sources.filter(s=>s.access==='direct').length,
      public:sources.filter(s=>s.access==='public').length,
      protected:sources.filter(s=>s.access==='protected').length,
      watch:sources.filter(s=>s.access==='watch').length,
      runnable:sources.filter(s=>s.access!=='protected'&&s.format!=='discord').length,
      socialWatch:sources.filter(s=>s.kind==='social'&&s.access==='protected').length
    };
    res.setHeader('Cache-Control','public, s-maxage=1800, stale-while-revalidate=300');
    return res.status(200).json({counts,sources:sources.map(({id,name,kind,url,format,access,city,sourceTier,healthPolicy,verifiedDiscoveryAt})=>({id,name,kind,url,format,access,city:city||null,sourceTier:sourceTier||null,healthPolicy:healthPolicy||null,verifiedDiscoveryAt:verifiedDiscoveryAt||null}))});
  }catch(e){return res.status(500).json({error:e?.message||String(e)});}
}
