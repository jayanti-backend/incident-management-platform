# GLOBAL_CONTEXT — Incident Management Platform
Single source of truth. Read before any work. ONLY Orchestrator edits. Propose changes in your final report under "PROPOSED CONTEXT CHANGES".
Start 16:18 IST. Impl deadline 17:03. Submit 17:08.

## MVP scope
Lifecycle: declare incident -> assign commander/responders -> status updates on timeline -> action items -> resolve -> postmortem. Dashboard w/ stats. No auth (single team, MVP).

## Stack (fixed)
- Node 24, CommonJS, Express 5 (only runtime dep). No DB: JSON store (in-memory, optional file persist via DATA_FILE).
- Tests: `node --test` (built-in node:test + assert + global fetch). No extra test deps.
- Frontend: vanilla HTML/CSS/JS in `public/`, served static by Express. No build step.
- Run: `npm start` (PORT default 3000). `npm test` (= node --test "modules/**/*.test.js"). `npm run health`. `npm run scan` (secret leak scan). `npm run bench`. Env: RATE_LIMIT_MAX (120), TRUST_PROXY. `npm run e2e` (full lifecycle smoke, scripts/e2e-smoke.js [DevOps]).

## Layout & ownership
```
server/app.js          createApp({store}) -> express app; mounts each modules/<m>/routes.js at /api; GET /api/health; static public/; JSON error handler   [DevOps]
server/index.js        listen PORT                                    [DevOps]
server/lib/store.js    createStore({file}) store                      [DevOps]
server/lib/events.js   addEvent(store,{incidentId,type,message,author}) [DevOps]
server/test-helper.js  startServer() -> {base, store, close}          [DevOps]
scripts/healthcheck.js, scripts/secret-scan.js                         [DevOps]
modules/<m>/SPEC.md, modules/<m>/<m>.test.js                           [Tech Lead]
modules/<m>/routes.js (+ service.js)                                   [module impl agent]
modules/_shared/validate.js  shared validation (only allowed cross-module import) [Tech Lead]
design.html                                                            [Design Lead]
public/*                                                               [Frontend agent]
public/styles.css = verbatim copy of <style id="design-system"> from design.html; class names per design.html (badge--sevN, pill--<status>, tl-item--<type>, stepper, incident-card).
```
Never edit files you do not own. Need a change elsewhere -> report it.

## Contracts
Module: `module.exports = (store) => express.Router()` mounted at `/api`. Use `express.Router()`; paths below are relative to /api.
Store: `list(col, pred?)`, `get(col,id)`, `insert(col,obj)` (adds id=crypto.randomUUID(), createdAt, updatedAt ISO), `update(col,id,patch)` (null if missing). Returns copies. Collections: incidents, timeline, actions, postmortems. `counts()`, `flush()` (file writes batched 100ms, atomic, flushed on shutdown). update ignores id/createdAt. Strips __proto__/constructor/prototype keys.
Named exports: `{createApp}` server/app, `{createStore}` lib/store, `{addEvent, EVENT_TYPES}` lib/events, `{startServer}` server/test-helper.
Events: timeline type ∈ created|status_change|update|responder|action|postmortem.
Errors: JSON `{error: "msg"}`; 400 validation, 404 missing, 409 invalid state, 413 body>100kb, 429 rate limit (non-GET /api, Retry-After), 500 always generic.
createApp({store, rateLimit?:{max,windowMs}}). Tests: stay <120 writes per server instance; bulk-seed via srv.store.insert.
CSP: no inline style attrs/scripts in public/ (goal: drop 'unsafe-inline'). Success 200 / 201 on create.

### Domain
Severity: SEV1|SEV2|SEV3|SEV4. Status: investigating -> identified -> monitoring -> resolved -> closed.
Transitions: any non-closed status may move to any other except `closed`; `closed` only from `resolved`; nothing leaves `closed` (409). Same status -> 409.
Incident: {id,title,description,severity,service,commander,status,responders:[{name,role}],createdAt,updatedAt,resolvedAt|null,acknowledgedAt|null}

### API
incidents: POST /incidents {title*,severity*,description,service,commander} (status=investigating, event created) | GET /incidents?status&severity (newest first) | GET /incidents/:id | PATCH /incidents/:id {title,description,severity,service,commander} | POST /incidents/:id/status {status*,note,author} (event status_change; sets resolvedAt on resolved) | POST /incidents/:id/responders {name*,role} (event responder) | GET /stats -> {total, byStatus, bySeverity, active, mttrMinutes|null}
timeline: GET /incidents/:id/timeline (oldest first) | POST /incidents/:id/timeline {message*,author} (type update)
actions: GET /incidents/:id/actions | POST /incidents/:id/actions {title*,owner,dueDate} (status open, event action) | PATCH /actions/:id {title,owner,dueDate,status: open|done}
postmortem: GET /incidents/:id/postmortem (404 if none) | PUT /incidents/:id/postmortem {summary*,impact,rootCause,resolution,lessons} upsert; 409 unless incident resolved|closed; event postmortem on first create
health: GET /api/health -> {status:"ok", uptime, counts:{incidents,...}}

### Rules adopted from Tech Lead (tests enforce)
- Closed incident: 409 on PATCH incident, POST responders/timeline/actions. Allowed: PATCH /actions/:id, PUT postmortem, all GETs.
- resolvedAt: set on ->resolved, null on reopen to active, kept on ->closed.
- Validation 400: required string blank/non-string; bad status/severity filter; unparsable dueDate; action status not open|done. Unknown PATCH fields ignored.
- Defaults: role "responder", author "system", optional strings "", dueDate null.
- Responses: POST status 200 incident; POST responders 201 full incident; POST timeline 201 event; PUT postmortem 201 create / 200 update (summary still required, omitted fields kept); 409 on PUT if incident reopened.
- status_change message "<from> -> <to>" (+ note). action event message contains title; action status change also emits action event.
- Stats: byStatus/bySeverity all keys w/ 0; active = not resolved|closed; mttrMinutes mean(resolvedAt-createdAt) 1 decimal, null if none.
- Order: timeline oldest first (ties by insertion), actions oldest first, incidents newest first.
- Per-module test: `node --test modules/<m>/<m>.test.js` (dir form breaks on Node 24).
- Optional `author` in bodies (default system) used for emitted events. Non-string optional field -> 400. dueDate null/"" clears.
- Check order on writes: 404 -> 400 -> 409 (all modules). All strings trimmed. Non-string author -> 400. PATCH w/o recognised fields returns record unchanged.
- Postmortem event: written by any PUT if missing, never twice.
- PATCH incident emits `update` event per changed severity/commander/title ("<Field> <old> -> <new>", empty = unassigned).
- Event shape {id,incidentId,type,message,author,createdAt,updatedAt}.

## Status log
- [16:18] Context created. Folders made. Phase 1: Tech Lead / DevOps / Design Lead in parallel.
- [16:21] Tech Lead done: 4 SPEC.md + 34 tests + ARCHITECTURE.md. Repo + collaborator set. Phase 2: 4 module impl agents launched.
- [16:22] DevOps done: core, scripts (health --spawn, scan), Docker, README. Scan + health green.
- [16:22] incidents 10/10, actions 8/8, postmortem 8/8 green. Reviews launched.
- [16:23] Reviews: incidents/actions/postmortem APPROVE (low findings only). design.html done. Frontend agent launched.
- [16:25] timeline 8/8. Full suite 34/34. Timeline review + E2E smoke agent launched.
- [16:26] Timeline review APPROVE (2 low; author fix in progress). E2E 12/12 green. Frontend built; review launched.
- [16:28] Timeline author fix applied (34/34). Frontend review APPROVE (4 low, fixing). check+e2e+health green. Browser UI check blocked (Chrome can't reach local host); verified static serve via curl + e2e.
- [16:29] Frontend fixes applied (syntax ok). check 34/34, e2e green. Final integration review launched.
- [16:31] Final integration review APPROVE (reviews/final.md). README e2e documented. Open: Docker build unverified (no docker), visual UI check, session exports (user /export).

## v2 — Review + refactor + theme (started 16:36)
Goal: real-world usability, 5 reviews (security, code, UI, UX, speed), refactor, fun reusable "office cartoon" theme.
Theme rule: ORIGINAL cartoon office look (doodle borders, sticky notes, coffee mugs, paper textures, hand-drawn feel, original mascot "Pager the office plant"/similar). NO characters, names, quotes, logos or look of any existing TV show/comic. Theme must be swappable: all theme in CSS custom properties + `data-theme` attr on <html> (`office` default, `console` = old dark theme).
Ownership v2: Tech Lead -> modules/**, ARCHITECTURE.md, reviews/code.md, reviews/real-life.md. DevOps -> server/**, scripts/**, package.json, Dockerfile, README.md, reviews/security.md, reviews/speed.md. Design Lead -> public/**, design.html, reviews/ui.md, reviews/ux.md.
### v2 API additions (Tech Lead implements, frontend may use)
- GET /incidents?limit(1-200)&offset(>=0), invalid -> 400; no limit = all; header X-Total-Count = total matches.
- GET /incidents?q=text (case-insensitive match title/service/description/commander) combinable w/ status, severity.
- Max lengths -> 400: title 200, service/commander/name/role/owner/author 100, description/message/note 5000, postmortem fields 10000.
- POST /incidents/:id/responders duplicate name (case-insens.) -> 409.
- GET /incidents/:id/summary -> {text} plain-text stakeholder update (title, sev, status, duration, commander, responders, last 3 updates, open actions) for copy-paste.
- Incident gains `acknowledgedAt` (null); POST /incidents/:id/acknowledge {author} -> 200, sets once (409 if already), emits status_change-like event type `update` msg "Acknowledged by X". Stats add `mttaMinutes`.
### v2 server (DevOps)
- Security headers (CSP self-only, nosniff, frame-deny, referrer no-referrer), json body limit 100kb, simple in-memory rate limit on /api writes (e.g. 120/min/IP, 429 JSON), no stack leaks. Static caching headers + compression only if zero-dep.
- [16:42] v2 launched: 3 primary agents review+fix in parallel (strict v2 ownership).
- [16:45] Tech Lead v2 done: shared validate.js, v2 API, 47/47 tests, e2e green. Follow-up: audit events on PATCH.
- [16:46] Audit events on PATCH done, 48/48.
- [16:47] DevOps v2 done: headers/CSP, 100kb, rate limit, generic 500, store perf (POST w/ file 24x), bench. Open: auth (proxy), pagination, gzip.
- [16:49] Pagination + single-pass stats, 50/50.
