import {runLiveScan} from '../collector/live-runtime.mjs';

export default async function handler(req,res){
  try{
    const force=String(req.query?.refresh||'0')!=='0';
    const full=String(req.query?.full||'0')==='1';
    const bootstrap=String(req.query?.bootstrap||'0')==='1';
    // UX refresh must not launch the entire 500+ source registry inside one request.
    // Full registry audit remains available explicitly with ?full=1.
    const supplementalLimit=full?9999:(bootstrap?40:(force?120:60));
    const scan=await runLiveScan(null,{
      concurrency:full?40:(force?30:22),
      supplementalLimit,
      full,
      mode:full?'vercel-full-audit':force?'manual-live-refresh':'vercel-live'
    });
    if(!scan.accepted){
      const st=scan.attemptStats||scan.payload?.stats||{};
      res.setHeader('Cache-Control','private, no-store, max-age=0');
      res.setHeader('X-Sortir-Data-Fresh','0');
      return res.status(503).json({
        error:'Live collection failed or returned insufficient valid coverage',
        generatedAt:null,
        events:[],
        stats:{...st,fresh:false,dataOrigin:'live-scan-failed'},
        sourceHealth:scan.payload?.sourceHealth||[]
      });
    }
    const payload=scan.payload;
    if(force||full)res.setHeader('Cache-Control','private, no-store, max-age=0');
    else res.setHeader('Cache-Control','public, s-maxage=840, stale-while-revalidate=60');
    res.setHeader('X-Sortir-Data-Fresh','1');
    res.setHeader('X-Sortir-Data-Origin','vercel-live-source-engine');
    return res.status(200).json(payload);
  }catch(e){
    console.error('[SORTIR live] fatal:',e);
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    return res.status(500).json({error:e?.message||String(e),generatedAt:null,events:[],stats:{fresh:false,dataOrigin:'live-scan-error'},sourceHealth:[]});
  }
}
