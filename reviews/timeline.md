# Review — modules/timeline/routes.js

Verdict: APPROVE

Tests: `node --test modules/timeline/timeline.test.js` — 8/8 pass, 0 fail (~325ms)

## Spec/context conformance
- GET: 404 when the incident is missing; events sorted oldest first (createdAt ascending, insertion index breaks ties, so the sort is stable). Isolated per incident.
- POST: 404, 409 when closed, 400 for missing/blank/non-string message, 201 returns the event with type `update`, author defaults to "system". Writes through `addEvent` (no direct insert). No edit/delete endpoints (append-only). Updates on resolved incidents are allowed.
- No service.js. Code is small and clear.

## Findings
- modules/timeline/routes.js:34 — low — A non-string `author` (e.g. `123`, `{}`) is quietly replaced by "system". GLOBAL_CONTEXT says "Non-string optional field -> 400". Fix: if `author !== undefined && author !== null && typeof author !== 'string'`, return 400 `{error:'author must be a string'}`.
- modules/timeline/routes.js:26-33 — low — The closed check (409) runs before body validation (400). Actions checks in the order 404 -> 400 -> 409, so the same bad request gets a different status here. Fix: move the message validation above the closed check for consistency. Tests pass either way.

No high or medium issues.
