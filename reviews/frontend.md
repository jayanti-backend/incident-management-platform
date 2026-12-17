# Frontend review — public/index.html, public/app.js

**Verdict: APPROVE** (low findings only)

Checks passed:
- `node --check public/app.js` OK.
- API paths, methods and bodies match GLOBAL_CONTEXT: POST/GET /incidents (with status/severity query), GET /incidents/:id, POST /status {status,note,author}, POST /responders {name,role}, GET /stats, GET/POST /timeline {message,author}, GET/POST /actions {title,owner,dueDate}, PATCH /actions/:id {status}, GET/PUT /postmortem (404 handled as empty). IDs are encodeURIComponent'd.
- XSS: no innerHTML anywhere. All API and user text goes through textContent or text nodes. href values are fixed `#/...` plus an encoded id.
- Status buttons: the current status is hidden, there are no buttons when closed, and Close only shows from resolved (app.js:362-367).
- Postmortem lock: the form is disabled and the lock note shown while active. It unlocks on resolved or closed, and there is a submit-time guard too (app.js:303, 343-352). When closed, the composer, responder and action forms are disabled, but action checkboxes still work (PATCH /actions is allowed on closed incidents).
- DOM references: every `$()` id exists in index.html. Every static and dynamic class (badge--sevN, pill--<status>, tl-item--<type>, stat--*, stepper__step--*, toast--*, is-*) exists in styles.css. styles.css is a verbatim copy of design.html's design-system block.
- Error handling: api() turns `{error}` into a toast showing the status code. Stale route responses are dropped using routeToken. The dashboard poll stops when the route changes.

Findings:
- public/app.js:293-295 — low — If PATCH succeeds but the following refreshAll() rejects, the rejection goes past the error handler. The result is an unhandled promise rejection with no toast. — Append `.catch(fail('Could not refresh'))` before the final `.then`.
- public/app.js:389 — low — When a status change fails (e.g. 409 because another tab already moved it), the header stays stale and keeps showing invalid buttons. — Call `refreshAll()` in the catch after the toast.
- public/app.js:442-443 — low — `new Date('YYYY-MM-DD')` parses as UTC midnight. West of UTC, the due date shows one day early and items are flagged overdue a day early. (Not visible in IST.) — Parse as a local date: `new Date(y, m-1, d)`.
- public/app.js:476 — low — The postmortem loads only once per detail view. If another user saves it after this view opened, the form shows blank or stale content, and saving overwrites their fields with empty strings. — Reload the postmortem when the status changes to resolved/closed, or send only the fields that aren't blank.
