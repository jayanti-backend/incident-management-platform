# incidents — SPEC
Purpose: declare/manage incidents, status lifecycle, responders, dashboard stats.
Router: `module.exports = (store) => express.Router()` mounted at `/api`.

## Endpoints
- POST /incidents `{title*, severity*, description, service, commander}` -> 201 incident.
  status=investigating, responders=[], resolvedAt=null; optional strings default "". Event `created`.
  400: title missing/blank (after trim) or not string; severity not in SEV1..SEV4.
- GET /incidents?status&severity -> 200 array, newest first (createdAt desc). 400 if filter value not a valid enum.
- GET /incidents/:id -> 200 incident | 404.
- PATCH /incidents/:id `{title, description, severity, service, commander}` -> 200 updated incident.
  Unknown fields (status, id, responders...) ignored. 400 blank title / bad severity. 404 missing. 409 if incident closed.
- POST /incidents/:id/status `{status*, note, author}` -> 200 updated incident.
  400 status not in enum. 404 missing. 409 same status, leaving `closed`, or `closed` from non-resolved.
  Sets resolvedAt=now when moving to resolved; resets resolvedAt=null when leaving resolved to an active status.
  Event `status_change`, message contains `"<from> -> <to>"` plus note if given; author default "system".
- POST /incidents/:id/responders `{name*, role}` -> 201 updated incident (role default "responder").
  400 blank name. 404 missing. 409 if closed. Event `responder`.
- GET /stats -> 200 `{total, byStatus, bySeverity, active, mttrMinutes}`.
  byStatus has all 5 status keys (0 default); bySeverity all 4 keys. active = status not in resolved|closed.
  mttrMinutes = mean (resolvedAt - createdAt) in minutes over incidents having resolvedAt, rounded to 1 decimal; null if none.

## Business rules
Transitions: any non-closed -> any other except closed; closed only from resolved; nothing leaves closed.

## Dependencies
store collections: incidents (rw), timeline (via addEvent). `addEvent(store,{incidentId,type,message,author})` from server/lib/events.js.

## Test cases
T1 POST creates incident (201, status investigating, responders [], resolvedAt null, id) and adds `created` timeline event.
T2 POST validation: missing title, blank title, bad severity -> 400 with {error}.
T3 GET /incidents/:id returns incident; unknown id -> 404.
T4 GET /incidents newest first; filters by status and severity; invalid filter -> 400.
T5 PATCH updates fields, ignores status; bad severity 400; unknown 404.
T6 Status transitions: valid moves 200 + status_change event; same status 409; closed from non-resolved 409.
T7 resolved sets resolvedAt; reopen clears it; resolved->closed ok; leaving closed 409; PATCH/responders on closed 409.
T8 Invalid status value 400; status on unknown incident 404.
T9 Responders: add 201 with default role + responder event; blank name 400; unknown incident 404.
T10 GET /stats shape and values consistent with incidents list; mttrMinutes number after resolve.
