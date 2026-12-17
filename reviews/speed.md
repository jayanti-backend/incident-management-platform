# Speed review (v2) — DevOps
Tool: `npm run bench` (scripts/bench.js, zero-dep: fetch + promise pool, in-process server, store pre-seeded with 2000 incidents + 2000 timeline events). Node 24.13, laptop. The client shares the server's event loop, so compare numbers relatively. Variance is about ±25% between runs.

## Before → after (latency in ms)
In-memory, N=1000, C=50:
| Endpoint | p50 before | p50 after | p95 before | p95 after | rps before | rps after |
|---|---|---|---|---|---|---|
| GET /api/incidents (2000 rows) | 395 | 297 | 1230 | 948 | 95 | 123 (+30%) |
| GET /api/incidents?severity=SEV1 | 155 | 93 | 279 | 116 | 273 | 481 (+76%) |
| GET /api/stats | 241 | 102 | 346 | 138 | 197 | 459 (+133%) |
| GET /incidents/:id/timeline | 21 | 17 | 29 | 20 | 2277 | 2400-2880 (noise) |
| POST /api/incidents | 22 | 22 | 31 | 31 | 2198 | 1644-2175 (noise) |

With `DATA_FILE` (`--file`), N=300, C=20:
| Endpoint | p50 before | p50 after | p95 before | p95 after | rps before | rps after |
|---|---|---|---|---|---|---|
| POST /api/incidents | 250 | 9.8 | 288 | 17.7 | 79 | 1886 (**24x**) |
| GET /api/stats | 102 | 45 | 126 | 59 | 193 | 426 |

## Findings `file:line — severity — problem — fix`
1. server/lib/store.js:40 (pre-fix) — HIGH — `list()` ran structuredClone over the whole collection before filtering, and structuredClone is slow for plain JSON — filter first, then clone only the matches with a hand-rolled JSON clone (store.js:15-29,87-92). **Fixed**: stats 2.3x, filtered list 1.8x.
2. server/lib/store.js:24-30 (pre-fix) — HIGH — every insert/update did a sync pretty-printed `writeFileSync` of the whole DB, and one POST does 2 writes (incident + event): O(db) blocking I/O per request — 100ms debounced batch, compact JSON, atomic tmp+rename, `flush()` on SIGTERM/SIGINT/beforeExit (store.js:51-80, index.js). **Fixed**: 24x POST throughput. Trade-off: a crash can lose about 100ms of writes.
3. modules/incidents/service.js (stats) — MED — `stats()` clones every incident just to count them — count without copying (iterate `store.list` with a predicate that tallies and returns false), or keep counters inside the store. Owner: Tech Lead.
4. GET /api/incidents — MED — returns every incident (~600KB at 2000 rows); JSON.stringify plus transfer dominate at p95 ~1s — add pagination (`?limit=50&offset`) and/or a slim list projection. Add zero-dep gzip via `node:zlib` for responses over 1KB. Owners: Tech Lead (API), DevOps (gzip).
5. modules/timeline/routes.js:10-14, modules/actions — LOW-MED — every per-incident read scans the whole timeline/actions collection (O(total events)). Cheap now after fix 1, but it grows linearly — add a `Map<incidentId, items[]>` index in the store (e.g. `store.listBy(col, 'incidentId', id)`). Proposed contract addition.
6. public/app.js:202 — MED — the dashboard re-fetches the full list every 10s per open tab (N tabs × 600KB/10s) — poll only while the tab is visible (`document.visibilityState`), back off to 30s, or send `If-None-Match`/ETag. Owner: Design Lead/frontend.
7. server/app.js (pre-fix) — LOW — static assets had no cache policy — now `max-age=300` + ETag for assets, `no-cache` for index.html (revalidates, gets a 304), `no-store` for /api (app.js:66-69,82-90). **Fixed**.
8. server/lib/store.js:get — LOW — `find` by id is O(n) — add an id→index Map once collections pass 10k rows.
9. Event loop — INFO — everything is synchronous CPU work, so one process saturates around 1 core. For more, scale vertically or move to SQLite. Fine for one team.
