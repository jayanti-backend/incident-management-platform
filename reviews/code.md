# Code Review — modules/** (v2, Tech Lead)

Verdict: APPROVE with refactor (applied in v2). Pre-refactor state: 34/34 tests, no high issues.

## Headline
Four modules each re-invent validation (3 different styles: throw-based service, `bad(res)` helpers, inline `if`s),
leading to drift in check order, non-string handling and author defaulting. Fix = one shared helper + one order.

## Findings (`file:line — severity — problem — fix`)
- modules/actions/routes.js:7-25, timeline/routes.js:31-37, postmortem/routes.js:27-34, incidents/service.js:9-28 — med — validation helpers duplicated 4x with different semantics (`isBlank`, `optString`, `requireString`, inline typeof). — Extract `modules/_shared/validate.js` (requireString, optionalString, httpError, parseDueDate, authorOf).
- modules/incidents/service.js:96-99,108-110 — med — `changeStatus`/`addResponder` validate body (400) BEFORE loading the incident (404): unknown id + bad body returns 400. — Load incident first.
- modules/incidents/service.js:84 + timeline/routes.js:26-33 — med — closed check (409) runs before body validation (400); actions does 400 before 409. Same bad request, different status per module. — Standardise 404 -> 400 -> 409.
- modules/actions/routes.js:23-24,71 — low — `optString` coerces `owner` (`{}` -> "[object Object]", 123 -> "123"). — 400 on non-string via optionalString.
- modules/actions/routes.js:56,88 + postmortem/routes.js:56 — low — author defaulting copy-pasted, not trimmed, non-string silently -> "system" (timeline 400s). — `authorOf()` helper, 400 on non-string everywhere.
- modules/actions/routes.js:80 — low — PATCH with no recognised fields calls `store.update`, bumping `updatedAt`. — Return `existing` when patch is empty (same for incidents PATCH).
- modules/postmortem/routes.js:51-57 — low — insert then addEvent; if event write fails, later PUTs take update path and the event is never written. — On every PUT, emit the `postmortem` event if none exists yet for the incident (self-healing).
- modules/incidents/service.js:61-62 — low — optional strings are not trimmed (`" api "` stored as is) while required ones are. — optionalString trims.
- modules/*/routes.js — low — no max lengths: unbounded description/message strings (memory/DoS with in-memory store). — max length in helper, per v2 table.
- modules/actions/routes.js:15-21 — low — `parseDueDate` returns a 3-shape object (`ok/skip/value`); awkward to test. — Throwing helper returning `undefined` (skip) | `null` | string.
- modules/incidents/service.js:42-135 — info — service split (pure-ish functions + thin routes) is the most testable pattern; other modules inline in route handlers. Acceptable at this size; adopt service.js if a module grows.
- naming — info — 404 messages consistent ("Incident not found"); 409 messages vary ("Incident is closed" vs "Closed incidents cannot change status"). Fine; clients should key on status code.

## Testability
- Tests are black-box HTTP — good for contract, but no unit tests of helpers. Added `_shared` behaviour is covered indirectly via each module's 400 tests.
- `addEvent` is imported directly (no injection) -> failure paths (postmortem ordering) can't be simulated without monkey-patching the store.
