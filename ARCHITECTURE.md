# Architecture — Incident Management Platform (MVP)

## Module boundaries
- `server/` (DevOps): app factory `createApp({store})`, JSON store, `addEvent`, error handler, health, static `public/`.
- `modules/_shared/validate.js` (v2): module-agnostic helpers `httpError`, `requireString`, `optionalString` (trim, max length, 400 on non-string), `requireEnum`, `authorOf`, `parseDueDate`, `MAX`. Leaf utility, imports nothing; not a module (no routes).
- `modules/incidents`: incidents CRUD, status lifecycle, responders, acknowledge, `?q=` search, `/summary`, `/stats`. Owns `incidents` collection.
- `modules/timeline`: read timeline, manual `update` events. Reads `timeline`; writes only via `addEvent`.
- `modules/actions`: action items + `/actions/:id`. Owns `actions`.
- `modules/postmortem`: one postmortem per incident (upsert). Owns `postmortems`.
- Modules never import each other (only the leaf `_shared/validate.js`). Shared state = store; shared side effect = `addEvent`. Cross-module reads (incident exists / status) go through `store.get('incidents', id)`.

## Request flow
Client (public/ JS) -> Express `/api` -> module router `(store) => Router` -> load incident (404) -> validate body (400) -> state rule (409)   [v2: same order in all modules]
-> store mutation -> `addEvent` (if applicable) -> JSON 200/201. Errors: `{error}` via central handler; unknown errors 500.

## Data model (in-memory JSON, optional DATA_FILE persist)
- incidents `{id,title,description,severity,service,commander,status,responders[{name,role}],createdAt,updatedAt,resolvedAt,acknowledgedAt}`
- timeline `{id,incidentId,type,message,author,createdAt,updatedAt}` type: created|status_change|update|responder|action|postmortem
- actions `{id,incidentId,title,owner,dueDate,status(open|done),createdAt,updatedAt}`
- postmortems `{id,incidentId,summary,impact,rootCause,resolution,lessons,createdAt,updatedAt}`

## Lifecycle / rules
investigating <-> identified <-> monitoring <-> resolved -> closed (terminal). closed only from resolved; same-status 409.
Closed = read-only for incident edits, responders, timeline updates, new actions. Postmortem only when resolved|closed.
resolvedAt set on entering resolved, cleared on reopen, kept on close. MTTR = mean(resolvedAt - createdAt) minutes. Acknowledge allowed once, any non-closed status.

## Decisions
- Express 5 only dep; async handler errors propagate natively.
- Validation via `modules/_shared/validate.js` (no schema lib); all strings trimmed; max lengths title 200, short fields 100, text 5000, postmortem 10000. Helpers throw `httpError`; Express 5 forwards to the central handler.
- No-op PATCH (no recognised or no changed fields) returns the doc unchanged (updatedAt not bumped). Incident PATCH emits one `update` event per changed severity/commander/title ("Severity SEV3 -> SEV1"; empty commander shown as "unassigned"; author from body, default system).
- Postmortem event is self-healing: emitted on any PUT if missing, never duplicated.
- Acknowledge is one-shot (409 on repeat), emits `update` event; `mttaMinutes` = mean(acknowledgedAt - createdAt).
- Summary text is built server-side (incidents module reads `timeline`/`actions` read-only via store).
- Store returns copies -> modules must `update()` to persist; no shared mutable objects.
- Tests: black-box HTTP via `startServer()` (fresh store per file), plus direct `store.list` reads for event assertions.
- No auth (single team MVP). Author fields are free text, default "system".
- GET /incidents: optional `limit` (1-200) / `offset` (>=0), applied after filter+sort; absent limit = all (backward compatible); `X-Total-Count` = total matches before paging. Invalid -> 400.
- `stats()` is a single pass over one `store.list('incidents')` copy.
- Tests seed bulk data via `srv.store.insert` to stay under the per-server write rate limit (120/min); HTTP writes per test file currently max 89 (incidents).
