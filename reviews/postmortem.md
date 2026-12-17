# Review — modules/postmortem/routes.js

**Verdict: APPROVE**

**Tests:** `node --test modules/postmortem/postmortem.test.js` -> 8 tests, 8 pass, 0 fail.

## Spec / context compliance (verified)
- GET 404 when the incident is missing or has no postmortem; 200 otherwise. OK
- PUT: 404 for an unknown incident, 400 for a summary that is missing, blank or not a string, 409 unless the incident is resolved or closed. OK
- 201 on create with one `postmortem` event; 200 on update with the same id, no new event, and omitted optional fields kept. OK
- Optional fields default to ""; one postmortem per incident (looked up by incidentId); errors returned as `{error}`. OK
- Reopened incident: GET still returns the postmortem and PUT returns 409. OK

## Findings
- modules/postmortem/routes.js:51-57 — low — the postmortem is inserted before the event is written. If `addEvent` throws, the postmortem is saved with no `postmortem` timeline event, and the next PUT takes the update path, so the event is never written. — Validate first, or wrap the write so a failure is surfaced. Acceptable for the MVP (in-memory store, sync calls).
- modules/postmortem/routes.js:56 — low — accepts an undocumented `author` body field. It is not in the SPEC/GLOBAL_CONTEXT API, and it does no harm because it falls back to "system". — Either document it in the SPEC (Tech Lead) or drop it. No action needed for the MVP.

No high or medium issues. Status codes, validation order and the upsert behaviour match the SPEC and GLOBAL_CONTEXT.
