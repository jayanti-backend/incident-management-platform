# GLOBAL_CONTEXT — Incident Management Platform
Single source of truth. Read first. ONLY Orchestrator edits; propose changes under "PROPOSED CONTEXT CHANGES".

## Scope
Declare -> acknowledge -> commander/responders -> timeline updates -> actions -> resolve -> postmortem -> close. Dashboard + stats. No auth (run behind auth proxy).

## Stack
Node 24, CommonJS, Express 5 (only dep). JSON store (memory; DATA_FILE persists). Tests `node --test`. Frontend vanilla in `public/`, no build.
Scripts: start, test, e2e, health (`-- --spawn`), scan, check, bench. Env: PORT 3000, DATA_FILE, RATE_LIMIT_MAX 120, TRUST_PROXY.
Per-module test: `node --test modules/<m>/<m>.test.js`.

## Ownership
- Tech Lead: modules/** (incl. _shared/validate.js, the only cross-module import), ARCHITECTURE.md, reviews/code.md, real-life.md
- DevOps: server/**, scripts/**, package.json, Dockerfile, README.md, reviews/security.md, speed.md
- Design Lead: public/**, design.html, reviews/ui.md, ux.md
Never edit others' files.

## Contracts
- Module: `(store) => express.Router()` at /api. Named exports: createApp, createStore, addEvent/EVENT_TYPES, startServer.
- createApp({store, rateLimit?}). Store: list/get/insert/update/counts/flush; returns copies; strips proto keys.
- Errors `{error}`: 400 / 404 / 409 / 413 (>100kb) / 429 (writes >120/min, Retry-After) / 500 generic. Check order 404 -> 400 -> 409.
- Tests: <120 writes per server; bulk-seed via store.insert.
- CSP: no inline scripts/style attrs in public/. System fonts only.

## Domain
SEV1-4. Status investigating -> identified -> monitoring -> resolved -> closed. Any non-closed -> any (not same, not closed); closed only from resolved; closed final.
Incident {id,title,description,severity,service,commander,status,responders[{name,role}],createdAt,updatedAt,resolvedAt,acknowledgedAt}.
Event {id,incidentId,type: created|status_change|update|responder|action|postmortem,message,author,createdAt}.

## API (/api)
- incidents: POST /incidents | GET /incidents?status&severity&q&limit(1-200)&offset (newest first, X-Total-Count) | GET/PATCH /incidents/:id | POST /incidents/:id/status {status,note,author} | POST /incidents/:id/acknowledge {author} (once, else 409) | POST /incidents/:id/responders {name,role} (dup 409) | GET /incidents/:id/summary -> {text} | GET /stats {total,byStatus,bySeverity,active,mttrMinutes,mttaMinutes}
- timeline: GET/POST /incidents/:id/timeline {message,author}
- actions: GET/POST /incidents/:id/actions {title,owner,dueDate} | PATCH /actions/:id {title,owner,dueDate,status open|done}
- postmortem: GET/PUT /incidents/:id/postmortem {summary,impact,rootCause,resolution,lessons} (PUT only resolved|closed; 201 create/200 update)
- health: GET /api/health

## Rules
- Closed: 409 on PATCH incident, responders, timeline, actions POST. Allowed: PATCH action, PUT postmortem, GETs.
- resolvedAt set on resolved, cleared on reopen. Strings trimmed; max lengths title 200, short fields 100, text 5000, postmortem 10000.
- Defaults: role responder, author system, dueDate null. Empty PATCH = no change.
- Events: status "<from> -> <to>"; PATCH severity/commander/title "<Field> <old> -> <new>"; ack "Acknowledged by X"; postmortem event once.
- Order: timeline/actions oldest first.

## Theme (v2)
Original office-cartoon look (sticky notes, doodles, mascot "Pager"). No existing show/brand. `html[data-theme=office|console]`; components use tokens only. localStorage ic.theme, ic.author. Polling dashboard 10s, detail 15s, visible tab only.

## Status
- v1 (16:18-16:31): MVP shipped, all reviews APPROVE. Details in git log + reviews/.
- v2 (16:36-): Tech Lead done (50 tests), DevOps done (security + 24x write speed). Design Lead done (themes, UX fixes). check 50/50, e2e, health green. Open: auth, gzip, drop CSP style unsafe-inline, Docker build unverified, browser visual check.
