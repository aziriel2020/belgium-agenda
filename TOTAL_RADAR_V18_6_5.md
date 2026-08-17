# SORTIR.BE V18.6.5 — TOTAL RADAR FINAL

## Fixes
- Fixes the false live-interface error gate.
- Validates `/api/live` before revealing the application.
- Normalizes title/date/URL/images/categories before events reach React.
- Keeps the live-only runtime: no event snapshot fallback.
- Preserves the corrected MapLibre/OpenFreeMap map, mobile dock, event drawer and mobile filter behavior.

## Source engine
- Registered: **655**
- Direct: **139**
- Public executable: **418**
- Executable total: **557**
- Protected: **64**
- Watch-only: **34**
- Duplicate IDs: **0**
- Duplicate URLs: **0**

`/source-health.html` audits every executable source in batches and reports productive / empty / error / rate-limited individually.

## Major new/upgraded radars
Xceed Brussels & Belgium, Resident Advisor, Shotgun, Fever, KVS, Kaaitheater,
Korean Cultural Center Brussels, Polish Institute Brussels, Instituto Cervantes,
ESN VUB/EhB, StartLab.Brussels, sustAIn.brussels, BeCentral, BECI Brussels,
CCI France Belgique, B19 Business Club, Commissioner Brussels / Expat Welcome Desk,
plus the current Full Circle Brussels calendar.

## Social radar
- Hashtags: **64**
- Semantic queries: **70**
- Priority social accounts: **22**
- Facebook Groups watch targets: **6**
- Direct public social feeds: **6**

Discovery covers generic events plus nightlife, open-air, rooftop, afterwork, pop-up,
vernissage, secret party, jam/open mic, language exchange, expat, Erasmus, students,
run clubs, makers/vintage/flea markets, cultural institutes, embassies, universities,
EU-policy, startup/AI/networking and Brussels neighbourhood terms in FR/NL/EN.

### X
Set `X_BEARER_TOKEN` in Vercel to enable official X recent-search.

### Instagram / Facebook
Login-gated pages/groups are kept as watch/discovery targets unless supported authenticated access is configured. They are not falsely counted as productive.

### Telegram
Configured public preview feeds are direct public social radars.

## Diagnostics
- `/source-health.html`
- `/social-radar.html`

## QA
- Responsive: **104/104 PASS**
- Map / mobile dock / event drawer: **14/14 PASS**
- Mobile filter scroll: **PASS**
- Source engine regression: **PASS**
- Live runtime regression: **PASS**
- `/api/live` E2E: **PASS**
- Social radar regression: **PASS**
- Vercel build: **PASS**
