# Architecture — Incident Management Platform (MVP)

## Module boundaries
- `server/` (DevOps): app factory `createApp({store})`, JSON store, `addEvent`, error handler, health, static `public/`.
- `modules/incidents`: incidents CRUD, status lifecycle, responders, `/stats`. Owns `incidents` collection.
- `modules/timeline`: read timeline, manual `update` events. Reads `timeline`; writes only via `addEvent`.
- `modules/actions`: action items + `/actions/:id`. Owns `actions`.
- `modules/postmortem`: one postmortem per incident (upsert). Owns `postmortems`.
- Modules never import each other. Shared state = store; shared side effect = `addEvent`. Cross-module reads (incident exists / status) go through `store.get('incidents', id)`.

## Request flow
Client (public/ JS) -> Express `/api` -> module router `(store) => Router` -> validate (400) -> load incident (404) -> state rule (409)
-> store mutation -> `addEvent` (if applicable) -> JSON 200/201. Errors: `{error}` via central handler; unknown errors 500.

## Data model (in-memory JSON, optional DATA_FILE persist)
- incidents `{id,title,description,severity,service,commander,status,responders[{name,role}],createdAt,updatedAt,resolvedAt}`
- timeline `{id,incidentId,type,message,author,createdAt,updatedAt}` type: created|status_change|update|responder|action|postmortem
- actions `{id,incidentId,title,owner,dueDate,status(open|done),createdAt,updatedAt}`
- postmortems `{id,incidentId,summary,impact,rootCause,resolution,lessons,createdAt,updatedAt}`

## Lifecycle / rules
investigating <-> identified <-> monitoring <-> resolved -> closed (terminal). closed only from resolved; same-status 409.
Closed = read-only for incident edits, responders, timeline updates, new actions. Postmortem only when resolved|closed.
resolvedAt set on entering resolved, cleared on reopen, kept on close. MTTR = mean(resolvedAt - createdAt) minutes.

## Decisions
- Express 5 only dep; async handler errors propagate natively.
- Validation inline per module (no schema lib); strings trimmed for required checks.
- Store returns copies -> modules must `update()` to persist; no shared mutable objects.
- Tests: black-box HTTP via `startServer()` (fresh store per file), plus direct `store.list` reads for event assertions.
- No auth (single team MVP). Author fields are free text, default "system".
