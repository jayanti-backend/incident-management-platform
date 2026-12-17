# timeline — SPEC
Purpose: chronological event log per incident (system events + manual updates).
Router: `module.exports = (store) => express.Router()` mounted at `/api`.

## Event shape
`{id, incidentId, type, message, author, createdAt, updatedAt}`; type ∈ created|status_change|update|responder|action|postmortem; author default "system".
All events are written via `addEvent(store,{incidentId,type,message,author})` (server/lib/events.js) — other modules never insert into `timeline` directly.

## Endpoints
- GET /incidents/:id/timeline -> 200 array of events for incident, oldest first (createdAt asc, insertion order on ties). 404 incident missing.
- POST /incidents/:id/timeline `{message*, author}` -> 201 created event, type `update`, author default "system".
  400 message missing/blank/not string. 404 incident missing. 409 if incident is closed.

## Business rules
- Events are append-only (no edit/delete endpoints).
- Manual updates allowed in any non-closed status (incl. resolved).

## Dependencies
store: timeline (r), incidents (r, existence/status check). addEvent.

## Test cases
T1 New incident timeline contains exactly one `created` event.
T2 POST update -> 201, type update, message/author echoed, incidentId set.
T3 author defaults to "system" when omitted.
T4 Validation: missing/blank message -> 400 {error}.
T5 Unknown incident -> 404 for GET and POST.
T6 Timeline is oldest-first and includes events from other modules (status_change, responder, action).
T7 POST on closed incident -> 409; GET still works.
T8 Timelines are isolated per incident.
