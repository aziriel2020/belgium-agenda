import fs from 'node:fs';

const read=()=>JSON.parse(fs.readFileSync('config/social-radars.json','utf8'));

async function scanX(reg){
  const token=process.env.X_BEARER_TOKEN;
  if(!token)return {configured:false,posts:[],error:null};
  const tags=reg.hashtags||[];
  const groups=[];
  for(let i=0;i<tags.length;i+=8)groups.push(tags.slice(i,i+8));
  const posts=[]; const errors=[];
  for(const group of groups.slice(0,5)){
    const query=`(${group.join(' OR ')}) -is:retweet`;
    const u=new URL('https://api.x.com/2/tweets/search/recent');
    u.searchParams.set('query',query);
    u.searchParams.set('max_results','25');
    u.searchParams.set('tweet.fields','created_at,lang,public_metrics,entities,author_id');
    try{
      const r=await fetch(u,{headers:{authorization:`Bearer ${token}`,'user-agent':'SORTIR.BE/18.6-social-radar'},signal:AbortSignal.timeout(12000)});
      const d=await r.json();
      if(!r.ok){errors.push(d?.detail||d?.title||`HTTP ${r.status}`);continue}
      for(const x of d.data||[])posts.push({id:x.id,text:x.text,createdAt:x.created_at||null,lang:x.lang||null,metrics:x.public_metrics||null,url:`https://x.com/i/web/status/${x.id}`});
    }catch(e){errors.push(e?.message||String(e))}
  }
  const uniq=[...new Map(posts.map(x=>[x.id,x])).values()];
  return {configured:true,posts:uniq,error:errors.length?errors.join(' | '):null};
}

export default async function handler(req,res){
  try{
    const registry=read();
    const doScan=String(req.query?.scan||'0')==='1';
    const x=doScan?await scanX(registry):{configured:!!process.env.X_BEARER_TOKEN,posts:[],error:null};
    const adapters={
      x:{configured:!!process.env.X_BEARER_TOKEN,mode:'official-api',hits:x.posts.length,error:x.error},
      meta:{configured:!!process.env.META_ACCESS_TOKEN,mode:'credential-hook',note:'Instagram/Facebook watch targets stay excluded from productive-source counts unless an authenticated adapter is configured.'}
    };
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    return res.status(200).json({ok:true,generatedAt:new Date().toISOString(),counts:{hashtags:registry.hashtags?.length||0,queries:registry.queries?.length||0,accounts:registry.accounts?.length||0,groups:registry.groups?.length||0,directSocial:registry.directSocial?.length||0},adapters,registry,xPosts:x.posts});
  }catch(e){return res.status(500).json({ok:false,error:e?.message||String(e)})}
}
