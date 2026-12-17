# actions — SPEC
Purpose: follow-up action items tied to an incident.
Router: `module.exports = (store) => express.Router()` mounted at `/api`.

## Shape
`{id, incidentId, title, owner, dueDate, status, createdAt, updatedAt}`; owner default "", dueDate null or `YYYY-MM-DD`/ISO string, status open|done.

## Endpoints
- GET /incidents/:id/actions -> 200 array (oldest first). 404 incident missing.
- POST /incidents/:id/actions `{title*, owner, dueDate}` -> 201 action, status `open`.
  Event `action` on incident (message includes title). 400 blank/missing title; dueDate present but not parseable by `Date.parse`.
  404 incident missing. 409 incident closed.
- PATCH /actions/:id `{title, owner, dueDate, status}` -> 200 updated action.
  400 blank title, bad dueDate, status not open|done. 404 action missing. incidentId/id not patchable (ignored).
  When status changes, adds event `action` (e.g. "Action done: <title>"). Allowed even if incident closed.

## Business rules
- Actions can be created in any non-closed incident status (incl. resolved — follow-ups usually come after resolve).

## Dependencies
store: actions (rw), incidents (r). addEvent.

## Test cases
T1 POST creates action 201 with status open, incidentId, defaults.
T2 POST adds `action` timeline event.
T3 POST validation: missing/blank title, bad dueDate -> 400.
T4 POST/GET on unknown incident -> 404.
T5 GET lists only that incident's actions.
T6 PATCH updates title/owner/dueDate and status done; ignores incidentId.
T7 PATCH validation: bad status, blank title -> 400; unknown action -> 404.
T8 POST on closed incident -> 409; allowed on resolved; PATCH still allowed on closed.
