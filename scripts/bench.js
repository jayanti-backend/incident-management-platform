#!/usr/bin/env node
'use strict';
// Zero-dep micro load test. Boots the app in-process on a free port, seeds the store,
// then fires N requests at concurrency C per scenario and reports p50/p95/p99/rps.
// Usage: node scripts/bench.js [--n 2000] [--c 50] [--seed 2000] [--file path]
const { createStore } = require('../server/lib/store');
const { createApp } = require('../server/app');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : def;
}
const N = arg('n', 2000);
const C = arg('c', 50);
const SEED = arg('seed', 2000);
const fi = process.argv.indexOf('--file');
const FILE = fi > -1 ? process.argv[fi + 1] : undefined; // e.g. --file /tmp/bench.json to include persistence cost
const SEVS = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];

function pct(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function run(name, makeReq) {
  const lat = [];
  let next = 0;
  let errors = 0;
  const start = performance.now();
  async function worker() {
    while (next < N) {
      const i = next++;
      const { url, init } = makeReq(i);
      const t = performance.now();
      try {
        const res = await fetch(url, init);
        await res.arrayBuffer();
        if (res.status >= 400) errors++;
      } catch {
        errors++;
      }
      lat.push(performance.now() - t);
    }
  }
  await Promise.all(Array.from({ length: C }, worker));
  const secs = (performance.now() - start) / 1000;
  lat.sort((a, b) => a - b);
  const row = {
    scenario: name,
    p50: +pct(lat, 50).toFixed(2),
    p95: +pct(lat, 95).toFixed(2),
    p99: +pct(lat, 99).toFixed(2),
    rps: Math.round(N / secs),
    errors,
  };
  return row;
}

async function main() {
  const store = createStore({ file: FILE });
  const app = createApp({ store, rateLimit: { max: Infinity } });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  // Seed directly through the HTTP API so timeline events exist too.
  for (let i = 0; i < SEED; i++) {
    await fetch(`${base}/incidents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: `Seed incident ${i}`, severity: SEVS[i % 4], service: `svc-${i % 20}`, commander: 'bench' }),
    });
  }
  const anyId = store.list('incidents')[0].id;

  console.log(`bench: N=${N} C=${C} seeded=${SEED} incidents persist=${FILE ? 'file' : 'memory'} (node ${process.version})`);
  const rows = [];
  rows.push(await run('GET /api/incidents', () => ({ url: `${base}/incidents` })));
  rows.push(await run('GET /api/incidents?severity=SEV1', () => ({ url: `${base}/incidents?severity=SEV1` })));
  rows.push(await run('GET /api/stats', () => ({ url: `${base}/stats` })));
  rows.push(await run('GET /api/incidents/:id/timeline', () => ({ url: `${base}/incidents/${anyId}/timeline` })));
  rows.push(await run('POST /api/incidents', (i) => ({
    url: `${base}/incidents`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: `Bench ${i}`, severity: SEVS[i % 4] }),
    },
  })));
  console.table(rows);
  server.closeAllConnections?.();
  server.close();
  if (store.flush) store.flush();
  if (store.close) store.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
