# Incident Platform

A small incident management platform. You declare an incident, assign a commander and responders, post status updates to a timeline, track action items, resolve the incident and write a postmortem. A dashboard shows stats.

Built with Node 24 and Express 5 (the only runtime dependency). Data lives in a JSON store, in memory by default, with optional file persistence. The frontend is plain HTML/CSS/JS with no build step.

## Quick start

```bash
npm ci
npm start                          # http://localhost:3000
PORT=4000 DATA_FILE=data/db.json npm start   # custom port + persist to disk
```

Docker:

```bash
docker build -t incident-platform .
docker run -p 3000:3000 -e DATA_FILE=/app/data/db.json incident-platform
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | Start the server (`PORT`, default 3000; `DATA_FILE`, optional) |
| `npm test` | Run the module tests (`node --test`) |
| `npm run health` | Check `GET /api/health` on the running server. Use `node scripts/healthcheck.js --spawn` to start a throwaway instance and check it |
| `npm run scan` | Scan the repo for leaked secrets |
| `npm run check` | Secret scan, then tests |
| `npm run e2e` | Full incident lifecycle smoke test over HTTP (`scripts/e2e-smoke.js`) |
| `npm run bench` | Zero-dep load test: seeds 2000 incidents, reports p50/p95/p99/rps per endpoint. Flags: `-- --n 2000 --c 50 --seed 2000 --file /tmp/b.json` |

## Structure

```
server/app.js          Express app factory: mounts the module routers at /api, serves public/, JSON errors
server/index.js        Entry point (listen, graceful shutdown)
server/lib/store.js    JSON store: list/get/insert/update, optional file persistence
server/lib/events.js   addEvent(): writes timeline entries
server/test-helper.js  startServer() for integration tests
modules/<m>/           incidents, timeline, actions, postmortem: routes.js + SPEC.md + tests
public/                Frontend (static)
scripts/               healthcheck.js, secret-scan.js, e2e-smoke.js, bench.js
```

## Theme

The UI theme is CSS custom properties keyed off `data-theme` on `<html>`: `office` (default, cartoon office look) or `console` (the original dark theme). Switch with `document.documentElement.dataset.theme = 'console'`.

## Security notes

- **No authentication.** This MVP is meant for one trusted team on a private network. Do not expose it to the internet without putting it behind an authenticating reverse proxy (SSO / OAuth2 proxy / VPN).
- Security headers on every response: CSP (`default-src 'self'`, no inline scripts; inline styles allowed), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP, Permissions-Policy.
- JSON bodies are capped at 100kb (413 above that). The Tech Lead's field length limits apply on top.
- Writes (non-GET `/api`) are rate-limited per IP: 120 per minute by default (`RATE_LIMIT_MAX`), then 429 `{error}` with `Retry-After`. Behind a proxy, set `TRUST_PROXY` (e.g. `1`) so the limit applies to the client IP rather than the proxy's.
- 5xx responses always say `Internal Server Error`. The details are logged on the server only.
- The store drops `__proto__` / `constructor` / `prototype` keys at any depth (prototype-pollution guard).
- With `DATA_FILE` set, writes are batched (100ms debounce) into one atomic write (tmp file + rename) and flushed on SIGTERM/SIGINT. A hard kill can lose up to about 100ms of writes. The data file holds plain text, so keep it on a private volume.
- Static assets: `Cache-Control: max-age=300` + ETag. `index.html` is `no-cache`. API responses are `no-store`.

API contract and domain rules: see `GLOBAL_CONTEXT.md`.
