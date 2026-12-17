# Review — modules/incidents

**Verdict: APPROVE**

**Tests:** `node --test modules/incidents/incidents.test.js` — 10/10 pass, 0 fail (~0.4s).

## Findings
None blocking. No high/med/low issues found against SPEC.md + GLOBAL_CONTEXT.md.

## Verified
- Contract: `module.exports = (store) => express.Router()`, paths relative to /api; sync throws with `err.status` reach app.js JSON error handler (Express 5).
- Status codes: 201 on POST /incidents and POST responders (full incident); 200 on POST status; 400/404/409 as specified.
- Transitions (service.js:30-34): same status 409, leaving closed 409, closed only from resolved; all other moves allowed.
- resolvedAt (service.js:36-40): set on ->resolved, kept on ->closed, null on reopen.
- Closed guard (`getOpen`) on PATCH and responders; status endpoint correctly uses `getOr404`.
- Validation: required strings trimmed/non-string rejected; enum filters 400 (incl. repeated query params -> array -> 400); unknown PATCH fields ignored via EDITABLE whitelist; missing body handled by `body = {}` defaults.
- Events: `created`, `status_change` ("<from> -> <to>" + note, author default "system"), `responder`.
- Stats: all status/severity keys present with 0, active excludes resolved|closed, mttr mean in minutes to 1 decimal, null when none.
- List order newest first with stable tie-break by insertion.
