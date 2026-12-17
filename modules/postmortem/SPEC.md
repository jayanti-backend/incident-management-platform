# postmortem — SPEC
Purpose: one postmortem document per incident, written after resolution.
Router: `module.exports = (store) => express.Router()` mounted at `/api`.

## Shape (collection `postmortems`)
`{id, incidentId, summary, impact, rootCause, resolution, lessons, createdAt, updatedAt}`; optional fields default "".

## Endpoints
- GET /incidents/:id/postmortem -> 200 postmortem | 404 if incident missing or no postmortem yet.
- PUT /incidents/:id/postmortem `{summary*, impact, rootCause, resolution, lessons}` -> upsert.
  201 on first create (event `postmortem`), 200 on update (no new event; same id kept).
  On update, omitted optional fields keep previous values; summary always required.
  400 summary missing/blank/not string. 404 incident missing. 409 unless incident status is resolved or closed.

## Business rules
- At most one postmortem per incident (keyed by incidentId).
- Allowed (create + edit) on resolved and closed incidents.
- If incident is reopened after a postmortem exists, GET still returns it; PUT -> 409 until resolved again.

## Dependencies
store: postmortems (rw), incidents (r). addEvent.

## Test cases
T1 GET before any postmortem -> 404.
T2 PUT on active (investigating/monitoring) incident -> 409.
T3 PUT on resolved -> 201 with fields, incidentId; GET returns it.
T4 PUT again -> 200, same id, fields updated, untouched optional fields preserved.
T5 Exactly one `postmortem` timeline event after create + update.
T6 Validation: missing/blank summary -> 400 (on resolved incident).
T7 Unknown incident -> 404 for GET and PUT.
T8 PUT allowed on closed incident; reopened incident -> 409.
