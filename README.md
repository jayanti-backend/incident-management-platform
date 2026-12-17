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

## Structure

```
server/app.js          Express app factory: mounts the module routers at /api, serves public/, JSON errors
server/index.js        Entry point (listen, graceful shutdown)
server/lib/store.js    JSON store: list/get/insert/update, optional file persistence
server/lib/events.js   addEvent(): writes timeline entries
server/test-helper.js  startServer() for integration tests
modules/<m>/           incidents, timeline, actions, postmortem: routes.js + SPEC.md + tests
public/                Frontend (static)
scripts/               healthcheck.js, secret-scan.js
```

API contract and domain rules: see `GLOBAL_CONTEXT.md`.
