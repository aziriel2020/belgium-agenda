import http from 'node:http';
import assert from 'node:assert/strict';
import {runLiveScan,sanitizeEvent} from '../collector/live-runtime.mjs';
import {collectSource,parseNaturalDate,parseSocialHtml} from '../collector/core.mjs';

const now=Date.now()+24*3600_000;
const server=http.createServer((req,res)=>{
  const idx=Number((req.url.match(/s(\d+)/)||[])[1]||1);
  if(req.url==='/broken'){res.writeHead(500);res.end('no');return;}
  if(req.url==='/empty'){res.writeHead(200,{'content-type':'text/html'});res.end('<html><body>nothing</body></html>');return;}
  const events=Array.from({length:3},(_,j)=>({
    '@type':'Event', name:`Test ${idx}-${j}`, startDate:new Date(now+(idx+j)*3600_000).toISOString(),
    url:`http://127.0.0.1:${server.address().port}/e/${idx}/${j}`,
    location:{name:`Venue ${idx}`,address:{addressLocality:'Bruxelles',streetAddress:`Rue ${idx}`}}
  }));
  if(idx===4) events.push({'@type':'Event',name:'BAD DATE',startDate:'not-a-date',url:'https://example.com/bad'});
  res.writeHead(200,{'content-type':'text/html'});
  res.end(`<script type="application/ld+json">${JSON.stringify(events)}</script>`);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
try{
  const sources=[1,2,3,4].map(i=>({id:`test-${i}`,name:`Test ${i}`,url:`${base}/s${i}`,format:'jsonld',access:'direct',city:'Bruxelles',timeoutMs:2000,retries:0}));
  const scan=await runLiveScan(null,{sources,concurrency:4,mode:'qa'});
  assert.equal(scan.accepted,true);
  assert.equal(scan.payload.events.length,12);
  assert.equal(scan.payload.stats.totalProductiveSources,4);
  assert.equal(scan.payload.sourceHealth.length,4);
  assert.ok(scan.payload.events.every(e=>Number.isFinite(Date.parse(e.start))));
  assert.ok(scan.payload.events.every(e=>Array.isArray(e.images)&&Array.isArray(e.categories)));
  assert.equal(sanitizeEvent({title:'x',start:'bad',url:'https://example.com'}),null);
  assert.ok(parseNaturalDate('29 août 2026 à 15:00')?.startsWith('2026-08-29T15:00'));
  assert.ok(parseNaturalDate('Aug 22, 2026 15:00')?.startsWith('2026-08-22T15:00'));
  const telegramHtml=`<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="belgiumeventsandnews/123"><div>Brussels Secret Open Air</div><div>29 août 2026 à 18:30 · Bruxelles</div></div></div>`;
  const social=parseSocialHtml(telegramHtml,{id:'tg',name:'Telegram test',url:'https://t.me/s/test',city:'Bruxelles'},'https://t.me/s/test');
  assert.equal(social.length,1);
  assert.equal(social[0].title.includes('Brussels'),true);

  console.log('SOURCE ENGINE QA PASS', {events:scan.payload.events.length,productive:scan.payload.stats.totalProductiveSources});
} finally {server.close();}
