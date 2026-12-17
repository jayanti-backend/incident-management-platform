#!/usr/bin/env node
'use strict';
// Usage: node scripts/healthcheck.js          -> checks http://localhost:${PORT||3000}/api/health
//        node scripts/healthcheck.js --spawn  -> boots the app on a free port, checks, kills it
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function check(url, { retries = 0, delayMs = 200 } = {}) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      const body = await res.json();
      if (res.ok && body.status === 'ok') return body;
      throw new Error(`unhealthy: HTTP ${res.status} ${JSON.stringify(body)}`);
    } catch (err) {
      if (i >= retries) throw err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function main() {
  if (process.argv.includes('--spawn')) {
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
      env: { ...process.env, PORT: String(port), DATA_FILE: '' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    try {
      const body = await check(`http://127.0.0.1:${port}/api/health`, { retries: 40 });
      console.log(`healthy (spawned on :${port})`, JSON.stringify(body));
    } finally {
      child.kill('SIGTERM');
    }
    return;
  }
  const port = process.env.PORT || 3000;
  const body = await check(`http://localhost:${port}/api/health`);
  console.log('healthy', JSON.stringify(body));
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error('UNHEALTHY:', err.message);
    process.exit(1);
  }
);
