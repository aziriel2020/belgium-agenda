import fs from 'node:fs';
import crypto from 'node:crypto';

const UA = 'SORTIR.BE/18.3 (+https://sortir.be; public-event-indexer)';
const DEFAULT_TIMEOUT = 12000;
const TODAY = new Date();
const EVENT_WORDS = /(?:agenda|event|events|evenement|evenementen|activit|calendar|programme|program|concert|festival|party|soir|expo|show|meetup|ticket|spectacle|manifestation|uitagenda|uit-in|what.?s.?on)/i;
const IGNORE_HREF = /(?:login|signin|account|privacy|terms|cookie|facebook\.com\/sharer|twitter\.com\/intent|mailto:|javascript:|#)/i;

export function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }
export function cleanText(v='') {
  return String(v)
    .replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;|&#160;/gi,' ')
    .replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
    .replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
    .replace(/\s+/g,' ').trim();
}
export function slug(v='') {
  return cleanText(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,90);
}
export function normalizeTitle(v='') {
  return slug(v).replace(/\b(the|le|la|les|de|du|des|een|het|de|a|an)\b/g,'').replace(/-+/g,'-');
}
export function isoDate(v) {
  if (!v) return null;
  if (typeof v === 'number') {
    const d = new Date(v < 1e12 ? v*1000 : v);
    return Number.isNaN(+d) ? null : d.toISOString();
  }
  const s = cleanText(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(+d) ? null : d.toISOString();
}
function first(obj, keys) {
  for (const k of keys) if (obj && obj[k] != null && obj[k] !== '') return obj[k];
  return null;
}
function asArray(v){ return v == null ? [] : Array.isArray(v) ? v : [v]; }

export function provinceFor(city='', address='') {
  const x = `${city} ${address}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const map = [
    ['Bruxelles-Capitale', /brux|ixelles|elsene|etterbeek|schaerbeek|schaarbeek|molenbeek|uccle|ukkel|jette|auderghem|oudergem|ganshoren|koekelberg|evere|forest|vorst|woluwe|saint-gilles|sint-gillis|saint-josse/],
    ['Anvers', /antwerp|antwerpen|mechelen|malines|turnhout|sint-niklaas/],
    ['Flandre-Orientale', /gent|ghent|gand|aalst|alost|lokeren|dendermonde/],
    ['Flandre-Occidentale', /brugge|bruges|kortrijk|courtrai|oostende|ostende|roeselare|roulers/],
    ['Brabant flamand', /leuven|louvain|vilvoorde|halle|diest/],
    ['Limbourg', /hasselt|genk|tongeren|sint-truiden/],
    ['Hainaut', /charleroi|mons|bergen|tournai|doornik|la louviere/],
    ['Liège', /liege|luik|verviers|eupen|malmedy|spa|stavelot/],
    ['Namur', /namur|namen|dinant|ciney/],
    ['Luxembourg', /arlon|aarlen|marche-en-famenne|bastogne|libramont/],
    ['Brabant wallon', /wavre|nivelles|waterloo|ottignies|louvain-la-neuve/],
  ];
  for (const [p,re] of map) if (re.test(x)) return p;
  return 'Province à confirmer';
}

export async function fetchText(url, {timeout=DEFAULT_TIMEOUT, maxBytes=6_000_000, headers={}, retries=1}={}) {
  let lastError;
  for(let attempt=0;attempt<=retries;attempt++){
    const ctrl = new AbortController();
    const timer = setTimeout(()=>ctrl.abort(), timeout);
    try {
      const r = await fetch(url, {
        redirect:'follow', signal:ctrl.signal,
        headers:{
          'user-agent':UA,
          'accept':'text/html,application/xhtml+xml,application/json,application/ld+json,application/xml;q=0.9,*/*;q=0.8',
          'accept-language':'fr-BE,fr;q=0.9,nl-BE;q=0.85,nl;q=0.8,en;q=0.7',
          'cache-control':'no-cache',
          ...headers
        }
      });
      if (!r.ok) {
        const err=Object.assign(new Error(`HTTP ${r.status}`),{status:r.status});
        if(attempt<retries && (r.status===408||r.status===425||r.status===429||r.status>=500)){
          lastError=err; await sleep(350*(attempt+1)); continue;
        }
        throw err;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > maxBytes) throw new Error(`too large ${buf.length}`);
      return {text:buf.toString('utf8'), contentType:r.headers.get('content-type')||'', finalUrl:r.url, status:r.status};
    } catch(err){
      lastError=err;
      if(attempt<retries && (err?.name==='AbortError'||err?.cause||/fetch failed|network|timeout/i.test(err?.message||''))){
        await sleep(350*(attempt+1)); continue;
      }
      throw err;
    } finally { clearTimeout(timer); }
  }
  throw lastError||new Error('fetch failed');
}

function locationFrom(ld) {
  let loc = ld?.location;
  if (Array.isArray(loc)) loc = loc[0];
  if (typeof loc === 'string') return {venue:loc,address:'',city:''};
  const addr = loc?.address || ld?.address || {};
  const address = typeof addr === 'string' ? addr : [addr.streetAddress,addr.postalCode,addr.addressLocality,addr.addressRegion,addr.addressCountry].filter(Boolean).join(', ');
  const city = typeof addr === 'object' ? (addr.addressLocality||'') : '';
  return {venue:cleanText(loc?.name||ld?.venue?.name||''),address:cleanText(address),city:cleanText(city)};
}
function imagesFrom(v) {
  const out=[];
  for (const x of asArray(v)) {
    const u = typeof x==='string' ? x : x?.url || x?.contentUrl;
    if (u && /^https?:/i.test(u) && !out.includes(u)) out.push(u);
  }
  return out.slice(0,8);
}

export function eventFromObject(obj, source, pageUrl) {
  if (!obj || typeof obj !== 'object') return null;
  const type = asArray(obj['@type']||obj.type).join(' ');
  const startRaw = first(obj,['startDate','start','start_time','startTime','date_start','dateStart','startsAt','starts_at','begin','from','date']);
  const endRaw = first(obj,['endDate','end','end_time','endTime','date_end','dateEnd','endsAt','ends_at','until','to']);
  const title = cleanText(first(obj,['name','title','eventName','event_name','label','summary'])||'');
  const start = isoDate(startRaw);
  if (!title || !start) return null;
  if (type && !/event|festival|concert|exhibition|screening|theater|social/i.test(type) && !obj.location && !obj.url) return null;
  const end = isoDate(endRaw);
  const st = new Date(start), en = end ? new Date(end) : null;
  if (Number.isNaN(+st)) return null;
  if ((en ? +en : +st) < Date.now()-36*3600_000) return null;
  const loc = locationFrom(obj);
  const city = cleanText(loc.city || source.city || inferCityFromText(`${loc.address} ${title}`));
  const address = cleanText(loc.address || source.address || (city ? `${city}, Belgique` : 'Belgique'));
  const venue = cleanText(loc.venue || source.venue || '');
  const url = first(obj,['url','eventUrl','event_url','link']) || pageUrl || source.url;
  let finalUrl;
  try { finalUrl = new URL(url,pageUrl||source.url).href; } catch { finalUrl=pageUrl||source.url; }
  const status = String(first(obj,['eventStatus','status'])||'');
  if (/cancel/i.test(status)) return null;
  const dateOnly = typeof startRaw==='string' && /^\d{4}-\d{2}-\d{2}$/.test(startRaw.trim());
  const id = slug(first(obj,['identifier','id','@id']) || `${title}-${start.slice(0,10)}-${city}-${finalUrl}`) || crypto.createHash('sha1').update(`${title}|${start}|${finalUrl}`).digest('hex').slice(0,20);
  return {
    id, title, start, ...(end?{end}:{}), venue, address, city,
    province:provinceFor(city,address), images:imagesFrom(obj.image||obj.images||obj.photo||obj.thumbnail),
    dateOnly, url:finalUrl, sourceName:source.name,
    collectedAt:new Date().toISOString(), sourceId:source.id
  };
}

export function extractJsonLd(html, source, pageUrl) {
  const out=[];
  const re=/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const visit=(v)=>{
    if (!v) return;
    if (Array.isArray(v)) return v.forEach(visit);
    if (typeof v!=='object') return;
    const ev=eventFromObject(v,source,pageUrl); if(ev) out.push(ev);
    if (v['@graph']) visit(v['@graph']);
    if (v.itemListElement) visit(v.itemListElement.map(x=>x?.item||x));
  };
  while((m=re.exec(html))){
    let raw=m[1].trim();
    try { visit(JSON.parse(raw)); } catch {
      try { visit(JSON.parse(raw.replace(/\n/g,' '))); } catch {}
    }
  }
  return out;
}

export function extractHtmlFallback(html, source, pageUrl) {
  const title = cleanText((html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)||[])[1] || (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)||[])[1] || '');
  const start = (html.match(/itemprop=["']startDate["'][^>]+content=["']([^"']+)/i)||[])[1] || (html.match(/<time[^>]+datetime=["']([^"']+)/i)||[])[1];
  const end = (html.match(/itemprop=["']endDate["'][^>]+content=["']([^"']+)/i)||[])[1];
  const image = (html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)/i)||[])[1];
  const obj={name:title,startDate:start,endDate:end,image};
  return eventFromObject(obj,source,pageUrl);
}


const MONTHS={
  january:1,jan:1,janvier:1,januari:1,januar:1,gennaio:1,
  february:2,feb:2,february:2,fevrier:2,février:2,februari:2,februar:2,febbraio:2,
  march:3,mar:3,mars:3,maart:3,marz:3,märz:3,marzo:3,
  april:4,apr:4,avril:4,april:4,aprile:4,
  may:5,mai:5,mei:5,maggio:5,
  june:6,jun:6,juin:6,juni:6,giugno:6,
  july:7,jul:7,juillet:7,juli:7,luglio:7,
  august:8,aug:8,aout:8,août:8,augustus:8,agosto:8,
  september:9,sep:9,sept:9,septembre:9,september:9,settembre:9,
  october:10,oct:10,octobre:10,oktober:10,ottobre:10,
  november:11,nov:11,novembre:11,november:11,
  december:12,dec:12,decembre:12,décembre:12,dezember:12,dicembre:12
};
function localIso(year,month,day,hour=12,minute=0){
  const y=Number(year),m=Number(month),d=Number(day),h=Number(hour),min=Number(minute);
  if(!Number.isInteger(y)||y<2020||y>2100||!Number.isInteger(m)||m<1||m>12||!Number.isInteger(d)||d<1||d>31)return null;
  const pad=n=>String(n).padStart(2,'0');
  // Belgium is UTC+02 during the event season covered by most live pages; using noon for date-only avoids date rollovers.
  return `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00+02:00`;
}
export function parseNaturalDate(text=''){
  const raw=cleanText(text).replace(/[–—]/g,'-');
  let m;
  // 29 août 2026 à 15:00 / 22 August 2026 15:00
  m=raw.match(/\b(\d{1,2})\s+(january|jan|janvier|januari|januar|gennaio|february|feb|fevrier|février|februari|februar|febbraio|march|mar|mars|maart|marz|märz|marzo|april|apr|avril|aprile|may|mai|mei|maggio|june|jun|juin|juni|giugno|july|jul|juillet|juli|luglio|august|aug|aout|août|augustus|agosto|september|sep|sept|septembre|settembre|october|oct|octobre|oktober|ottobre|november|nov|novembre|december|dec|decembre|décembre|dezember|dicembre)\s+(20\d{2})(?:\s*(?:à|at|om|um)?\s*(\d{1,2})[:h.](\d{2}))?/i);
  if(m)return localIso(m[3],MONTHS[m[2].toLowerCase()],m[1],m[4]??12,m[5]??0);
  // Aug 22, 2026 / August 22 2026
  m=raw.match(/\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(20\d{2})(?:\s*(?:at)?\s*(\d{1,2})[:.](\d{2}))?/i);
  if(m)return localIso(m[3],MONTHS[m[1].toLowerCase()],m[2],m[4]??12,m[5]??0);
  // 17/08/2026 or 17-08-2026
  m=raw.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})(?:\s+(\d{1,2})[:h.](\d{2}))?/);
  if(m)return localIso(m[3],m[2],m[1],m[4]??12,m[5]??0);
  return null;
}

export function extractNaturalHtmlFallback(html,source,pageUrl){
  const title=cleanText((html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)||[])[1]||(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)||[])[1]||'').replace(/\s*[|·]\s*(?:tickets?|billets?|resident advisor|xceed).*$/i,'').trim();
  if(!title)return null;
  const body=cleanText(html).slice(0,220000);
  const start=parseNaturalDate(body);
  if(!start)return null;
  const image=(html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)/i)||[])[1];
  const venue=cleanText((body.match(/(?:Venue|Lieu|Locatie|Veranstaltungsort)\s*[:\-]?\s*([^|]{2,100})/i)||[])[1]||source.venue||'');
  const city=source.city||inferCityFromText(body)||'';
  return eventFromObject({name:title,startDate:start,image,location:venue||city,url:pageUrl},source,pageUrl);
}

export function parseSocialHtml(html,source,url){
  const out=[];
  const blocks=[...html.matchAll(/<div[^>]+class=["'][^"']*(?:tgme_widget_message_wrap|tgme_widget_message)[^"']*["'][^>]*>([\s\S]*?)(?=<div[^>]+class=["'][^"']*(?:tgme_widget_message_wrap|tgme_widget_message)[^"']*["']|$)/gi)].map(m=>m[1]);
  const items=blocks.length?blocks:[html];
  for(const block of items.slice(0,80)){
    const text=cleanText(block);
    if(text.length<12)continue;
    const start=parseNaturalDate(text);
    if(!start)continue;
    const lines=text.split(/(?<=[.!?])\s+|\s{2,}/).map(cleanText).filter(Boolean);
    let title=lines.find(x=>x.length>=8&&x.length<=150&&!/^(join|view in telegram|share|views?|http)/i.test(x))||text.slice(0,120);
    title=title.replace(/^[-•📅📍🎉🔥🚨\s]+/u,'').trim();
    if(!title)continue;
    const post=(block.match(/data-post=["']([^"']+)/i)||[])[1];
    const page=post?`https://t.me/${post}`:url;
    const ev=eventFromObject({name:title,startDate:start,url:page,location:source.city||'Bruxelles'},source,page);
    if(ev)out.push(ev);
  }
  return dedupe(out);
}

export function extractLinks(html, baseUrl, source, limit=30) {
  const out=[];
  const pat = source.eventLinkPattern ? new RegExp(source.eventLinkPattern,'i') : null;
  const re=/<a\b([^>]*?)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while((m=re.exec(html)) && out.length<limit*4){
    const href=m[2], attrs=`${m[1]} ${m[3]}`, txt=cleanText(m[4]);
    if (!href || IGNORE_HREF.test(href)) continue;
    let u; try{u=new URL(href,baseUrl);}catch{continue;}
    let b; try{b=new URL(baseUrl);}catch{continue;}
    if (u.hostname!==b.hostname && !source.allowCrossOrigin) continue;
    const required=source.requiredLinkAttribute;
    if (required) { try{ if(!new RegExp(required,'i').test(attrs)) continue; }catch{} }
    const match = pat ? pat.test(u.pathname) : EVENT_WORDS.test(`${u.pathname} ${txt}`);
    if (!match) continue;
    u.hash='';
    const val=u.href;
    if(!out.includes(val)) out.push(val);
  }
  return out.slice(0,limit);
}

export function parseIcs(text,source,url){
  const unfolded=text.replace(/\r?\n[ \t]/g,'');
  const blocks=unfolded.split('BEGIN:VEVENT').slice(1).map(x=>x.split('END:VEVENT')[0]);
  const get=(b,k)=>{const m=b.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`,'mi')); return m?.[1]?.trim()||''};
  const dt=v=>{
    if(!v)return null;
    if(/^\d{8}T\d{6}Z$/.test(v))return isoDate(`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}T${v.slice(9,11)}:${v.slice(11,13)}:${v.slice(13,15)}Z`);
    if(/^\d{8}T\d{6}$/.test(v))return isoDate(`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}T${v.slice(9,11)}:${v.slice(11,13)}:${v.slice(13,15)}+02:00`);
    if(/^\d{8}$/.test(v))return isoDate(`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`);
    return isoDate(v);
  };
  return blocks.map(b=>eventFromObject({
    identifier:get(b,'UID'), name:get(b,'SUMMARY'), startDate:dt(get(b,'DTSTART')), endDate:dt(get(b,'DTEND')),
    location:get(b,'LOCATION'), url:get(b,'URL')||url
  },source,url)).filter(Boolean);
}

function inferCityFromText(t='') {
  const cities=['Bruxelles','Antwerpen','Anvers','Gent','Gand','Brugge','Bruges','Leuven','Louvain','Hasselt','Mechelen','Malines','Kortrijk','Courtrai','Oostende','Ostende','Liège','Liege','Namur','Charleroi','Mons','Tournai','Verviers','Wavre','Arlon','Nivelles','Dinant','Eupen','Genk','Aalst','Dendermonde','Sint-Niklaas','Saint-Nicolas','Turnhout','Torhout','Herselt'];
  const s=t.toLowerCase();
  return cities.find(c=>s.includes(c.toLowerCase()))||'';
}

export function parseJsonApi(data,source,url){
  const out=[]; const seen=new Set();
  const visit=(v,depth=0)=>{
    if(depth>8||v==null)return;
    if(Array.isArray(v)){for(const x of v)visit(x,depth+1);return;}
    if(typeof v!=='object')return;
    const ev=eventFromObject(v,source,url);
    if(ev&&!seen.has(ev.id)){seen.add(ev.id);out.push(ev);}
    for(const [k,x] of Object.entries(v)) if(/events|items|results|data|hits|records|entries|nodes|edges/i.test(k)) visit(x,depth+1);
  }; visit(data); return out;
}

export function dedupe(events){
  const map=new Map();
  for(const e of events){
    if(!e?.title||!e?.start)continue;
    const day=e.start.slice(0,10), key=`${normalizeTitle(e.title)}|${day}|${slug(e.city||e.venue||'belgium')}`;
    const old=map.get(key);
    if(!old){map.set(key,e);continue;}
    const score=x=>(x.images?.length||0)*3+(x.address?2:0)+(x.venue?2:0)+(x.url?1:0)+(x.sourceId?1:0);
    const best=score(e)>score(old)?e:old, other=best===e?old:e;
    best.images=[...new Set([...(best.images||[]),...(other.images||[])])].slice(0,8);
    map.set(key,best);
  }
  return [...map.values()].sort((a,b)=>a.start.localeCompare(b.start)||a.title.localeCompare(b.title));
}

export function loadSources(path='config/sources.generated.json') { return JSON.parse(fs.readFileSync(path,'utf8')); }

export async function collectSource(source,{deep=false}={}){
  const maxBytes=source.maxPageBytes||6_000_000;
  const ret={source,events:[],ok:false,error:null,rateLimited:false,reachable:false,pages:0};
  if(source.access==='protected') return {...ret,error:'protected'};
  try{
    if(source.format==='discord') return {...ret,error:'protected'};
    const pages=[];
    const pageCount=deep?(source.listingPages||1):(source.liveListingPages||1);
    if(source.listingPageTemplate){
      for(let i=1;i<=pageCount;i++)pages.push(source.listingPageTemplate.replace('{page}',i));
    } else if(source.listingPageParam && pageCount>1){
      pages.push(source.url);
      for(let i=1;i<pageCount;i++){
        const u=new URL(source.url); u.searchParams.set(source.listingPageParam,String(i)); pages.push(u.href);
      }
    } else pages.push(source.url);
    let listingEvents=[]; const detailLinks=[];
    for(const page of pages){
      const r=await fetchText(page,{maxBytes,timeout:source.timeoutMs||DEFAULT_TIMEOUT,retries:source.retries??1}); ret.pages++; ret.reachable=true;
      const ct=r.contentType.toLowerCase();
      if(source.format==='ics'||ct.includes('text/calendar')||/BEGIN:VCALENDAR/.test(r.text)) listingEvents.push(...parseIcs(r.text,source,r.finalUrl));
      else if(source.format==='social-html'){
        listingEvents.push(...parseSocialHtml(r.text,source,r.finalUrl));
      } else if(ct.includes('json')||source.format==='api'){
        try{listingEvents.push(...parseJsonApi(JSON.parse(r.text),source,r.finalUrl));}catch{}
      } else if(source.format==='reddit'||ct.includes('rss')||ct.includes('xml')){
        const links=[...r.text.matchAll(/<link>(?:<!\[CDATA\[)?([^<\]]+)/gi)].map(m=>cleanText(m[1])).filter(x=>/^https?:/.test(x));
        detailLinks.push(...links.slice(0,deep?30:12));
      } else {
        listingEvents.push(...extractJsonLd(r.text,source,r.finalUrl));
        let fb=extractHtmlFallback(r.text,source,r.finalUrl); if(!fb)fb=extractNaturalHtmlFallback(r.text,source,r.finalUrl); if(fb)listingEvents.push(fb);
        let lim=source.liveMaxLinks||source.maxLinks||((source.format==='jsonld'||source.format==='visitbrussels')?16:8);
        if(!deep) lim=Math.min(lim,source.liveMaxLinks||16);
        else lim=Math.min(lim,source.access==='public'?4:(source.maxLinks||40));
        // Structured listing pages (Eventbrite/Meetup/Luma etc.) normally expose the events directly.
        // Only open detail pages when the listing did not already yield enough structured events.
        if(source.format!=='jsonld' || listingEvents.length<2) detailLinks.push(...extractLinks(r.text,r.finalUrl,source,lim));
      }
    }
    const uniqueLinks=[...new Set(detailLinks)].slice(0,deep?(source.maxLinks||50):(source.liveMaxLinks||20));
    for(const link of uniqueLinks){
      try{
        const r=await fetchText(link,{maxBytes:Math.min(maxBytes,4_000_000),timeout:source.detailTimeoutMs||source.timeoutMs||DEFAULT_TIMEOUT,retries:source.retries??1}); ret.pages++;
        let evs=extractJsonLd(r.text,source,r.finalUrl);
        if(!evs.length){let fb=extractHtmlFallback(r.text,source,r.finalUrl); if(!fb)fb=extractNaturalHtmlFallback(r.text,source,r.finalUrl); if(fb)evs=[fb];}
        listingEvents.push(...evs);
      }catch{}
    }
    ret.events=dedupe(listingEvents);
    ret.ok=true;
    return ret;
  }catch(err){
    ret.error=err?.message||String(err); ret.rateLimited=err?.status===429; return ret;
  }
}

export async function pool(items, concurrency, fn){
  const out=new Array(items.length); let idx=0;
  async function worker(){while(true){const i=idx++; if(i>=items.length)return; out[i]=await fn(items[i],i);}}
  await Promise.all(Array.from({length:Math.min(concurrency,items.length)},worker)); return out;
}
