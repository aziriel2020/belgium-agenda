# SORTIR.BE V18.6.1 — SOURCE ENGINE

## Registry

- Registered sources: 628
- Direct/core sources: 114
- Public supplemental sources: 469
- Protected/auth-only sources: 45
- Runnable without authentication: 583

## Runtime behavior

- Normal live load: all direct sources + 60 high-priority public sources.
- Refresh now: all direct sources + 120 high-priority public sources.
- Full source audit: every runnable non-protected source via `/api/source-audit`.
- Diagnostics UI: `/source-health.html`.
- Every event is sanitized before React sees it; invalid dates/titles/URLs are dropped.
- Every source receives a health row: reachable, ok, productive, events, pages, rateLimit, error, duration.
- No event snapshot fallback.

## New / upgraded discovery

Added or upgraded official/public calendars for Aalst, Dendermonde, Sint-Niklaas, Turnhout/UiTPAS Kempen, Torhout, Herselt, UHasselt, Mars Mons and Arsonic.

Important: an external website cannot be guaranteed available 24/7. The system therefore does not silently call a source “working”: runtime health reports the real state of each scan. Protected sources are explicitly classified as protected, not failed.
