# Security review (v2) — DevOps
Scope: server/**, scripts/**, Dockerfile, public/ (read only), modules/ (read only). `npm audit`: **0 vulnerabilities** (express 5 is the only dependency). Verdict: **APPROVE after fixes** (fixed = changed in this pass; open = needs an owner).

| # | Finding `file:line — severity — problem — fix` | State |
|---|---|---|
| 1 | server/app.js (whole app) — HIGH — no auth: anyone who can reach the port can declare, close or rewrite incidents — run only on a private network behind an authenticating reverse proxy (oauth2-proxy/SSO/VPN). Next step: shared-token or OIDC middleware on non-GET /api | open (documented in README) |
| 2 | server/app.js:11 (pre-fix) — MED — no security headers or CSP; clickjacking and MIME sniffing possible — added `securityHeaders` with CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'`, nosniff, XFO DENY, Referrer-Policy no-referrer, COOP/CORP, Permissions-Policy (app.js:8-34) | fixed |
| 3 | public/app.js:411,414 — LOW — `style="margin-top:12px"` attributes set via setAttribute mean CSP needs `style-src 'unsafe-inline'` — move them into CSS classes, then drop `'unsafe-inline'` in server/app.js:12 | open (Design Lead) |
| 4 | server/app.js:11 (pre-fix) — MED — 1mb JSON limit made memory DoS easy — now `express.json({limit:'100kb'})` with a clear 413 message (app.js:71,102) | fixed |
| 5 | server/app.js (pre-fix) — MED — no rate limit; a loop could grow the store without bound and fill RAM/disk — zero-dep fixed-window limiter on non-GET /api, 120/min/IP, 429 `{error}` + Retry-After, map cleared every window (app.js:36-56). Verified: 125 POSTs gave 118×201 + 7×429 (the other 2 requests in the window were earlier tests) | fixed |
| 6 | server/lib/store.js — MED — store growth still has no cap, only throttling (120 writes/min/IP × many IPs) — add max items per collection or a retention policy; add pagination (`?limit&offset`) on GET /incidents | open (Tech Lead + DevOps) |
| 7 | server/app.js:37 (pre-fix) — MED — 5xx messages leaked when NODE_ENV≠production (the default for `npm start`) — 500 message is now always "Internal Server Error"; details go to console.error (app.js:106-109). Non-numeric/out-of-range status values clamp to 500 | fixed |
| 8 | server/lib/store.js:48,57 (pre-fix) — MED — prototype pollution: patch/obj keys were spread straight into stored objects; a module that passes a raw body could persist `__proto__`/`constructor` — `clone()` drops `__proto__`/`constructor`/`prototype` at every depth on insert/update/load (store.js:7,15-29). Verified `({}).polluted === undefined` | fixed |
| 9 | modules/* — INFO — modules whitelist fields and do not spread `req.body`. Good defence in depth | ok |
| 10 | public/app.js:1,32 — INFO — XSS: every user string goes through textContent/createTextNode, no innerHTML. Verified by grep | ok |
| 11 | modules/incidents/service.js:71-72 — INFO — `q` search uses `String.includes`, not RegExp, so no ReDoS; length capped (MAX.title) | ok |
| 12 | server/app.js:79 (pre-fix) — LOW — /api 404 echoed the full originalUrl, query string included — now echoes `req.path` truncated to 200 chars (JSON + nosniff, so no XSS) | fixed |
| 13 | server/app.js:83 — INFO — path traversal: express.static (send) normalizes paths and refuses `..`; dotfiles are ignored by default. DATA_FILE comes from the operator env, never from user input | ok |
| 14 | server/lib/store.js:57 — LOW — tmp file name could collide across processes; rename stays atomic — tmp is now `${file}.${pid}.tmp`. The data file is plaintext PII (names), so keep it on a private volume (`VOLUME /app/data`) | fixed |
| 15 | server/app.js:63 — LOW — behind a proxy every client shares one IP for the limiter — opt in with the `TRUST_PROXY` env (documented) | fixed |
| 16 | Dockerfile:5 — LOW — install scripts ran during `npm ci` — added `--ignore-scripts` and `VOLUME /app/data`. Image already runs as non-root `node`, has a HEALTHCHECK and omits dev deps. Next: pin the base image by digest, run with `--read-only --cap-drop ALL` | fixed / open |
| 17 | scripts/secret-scan.js — INFO — secrets: none in the repo, `.env*` dockerignored, scan runs in `npm run check` | ok |
| 18 | server/app.js — LOW — no CSRF token. Today JSON-only bodies plus no cookies mean low risk. Once auth arrives (cookie-based), require `content-type: application/json` / SameSite=strict | open |
| 19 | (no HSTS) — INFO — add `Strict-Transport-Security` at the TLS-terminating proxy, not in the app (plain http in dev) | open |
