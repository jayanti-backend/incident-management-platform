# Review — modules/actions/routes.js

Verdict: APPROVE

Tests: `node --test modules/actions/actions.test.js` — 8/8 pass, 0 fail (~336ms)

## Spec/context conformance
- All 3 endpoints match SPEC + GLOBAL_CONTEXT: status codes (200/201/400/404/409), `{error}` JSON, defaults (owner "", dueDate null, status open), closed incident gives 409 on POST but PATCH is allowed, unknown/id/incidentId fields ignored, `action` events on create and on status change (message includes title).
- Order is oldest first, from store insertion order.

## Findings
- modules/actions/routes.js:23-24,48,71 — low — `optString` coerces non-string `owner` (e.g. `{}` becomes `"[object Object]"`, `123` becomes `"123"`), so junk gets stored silently. Other optional strings have the same gap; context only requires 400 for required strings. Fix: return 400 when `owner` is present and not a string (or null), or drop non-strings to `""`.
- modules/actions/routes.js:61-80 — low — A PATCH with no recognised fields (e.g. `{}` or only unknown keys) still calls `store.update`, which bumps `updatedAt` even though nothing changed. Fix: if `Object.keys(patch).length === 0`, return `existing` without updating.

No high or medium issues. Validation order (404, then 400, then 409) is consistent and reasonable.
