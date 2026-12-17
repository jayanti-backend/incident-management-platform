'use strict';
// End-to-end smoke test: full incident lifecycle over HTTP.
const assert = require('node:assert/strict');
const { startServer } = require('../server/test-helper');

async function main() {
  const srv = await startServer();
  const { base } = srv;
  const root = base.replace(/\/api$/, '');
  const ok = (msg) => console.log(`\u2713 ${msg}`);

  async function req(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, body: json };
  }

  try {
    let r = await req('GET', '/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'ok');
    ok('health ok');

    r = await req('POST', '/incidents', {
      title: 'Checkout API down', severity: 'SEV1', service: 'checkout',
      commander: 'alice', description: 'All checkout requests 500',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.status, 'investigating');
    assert.equal(r.body.severity, 'SEV1');
    const id = r.body.id;
    assert.ok(id);
    ok('declared SEV1 incident');

    r = await req('POST', `/incidents/${id}/responders`, { name: 'bob', role: 'sre' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    r = await req('POST', `/incidents/${id}/responders`, { name: 'carol' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.responders.length, 2);
    assert.equal(r.body.responders[1].role, 'responder');
    ok('added 2 responders');

    r = await req('POST', `/incidents/${id}/timeline`, { message: 'Rolling back deploy', author: 'alice' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.type, 'update');
    ok('posted update');

    for (const status of ['identified', 'monitoring', 'resolved']) {
      r = await req('POST', `/incidents/${id}/status`, { status, author: 'alice' });
      assert.equal(r.status, 200, `${status}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.status, status);
    }
    assert.ok(r.body.resolvedAt, 'resolvedAt set');
    ok('status investigating -> identified -> monitoring -> resolved');

    r = await req('POST', `/incidents/${id}/actions`, { title: 'Add canary deploys', owner: 'bob' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.status, 'open');
    const actionId = r.body.id;
    r = await req('PATCH', `/actions/${actionId}`, { status: 'done' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, 'done');
    ok('added action item and marked done');

    r = await req('PUT', `/incidents/${id}/postmortem`, {
      summary: 'Bad deploy', impact: '30 min checkout outage', rootCause: 'Null config',
      resolution: 'Rollback', lessons: 'Canary deploys',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    ok('postmortem created (201)');

    r = await req('POST', `/incidents/${id}/status`, { status: 'closed' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, 'closed');
    assert.ok(r.body.resolvedAt, 'resolvedAt kept on close');
    ok('incident closed');

    r = await req('GET', `/incidents/${id}/timeline`);
    assert.equal(r.status, 200);
    const types = r.body.map((e) => e.type);
    const expected = ['created', 'responder', 'update', 'status_change', 'action', 'postmortem'];
    const firstIdx = expected.map((t) => types.indexOf(t));
    for (let i = 0; i < expected.length; i++) {
      assert.ok(firstIdx[i] >= 0, `timeline missing type ${expected[i]} (got ${types.join(',')})`);
      if (i > 0) assert.ok(firstIdx[i] > firstIdx[i - 1], `type ${expected[i]} out of order (got ${types.join(',')})`);
    }
    ok(`timeline contains ${expected.join(',')} in order (${types.length} events)`);

    r = await req('GET', '/stats');
    assert.equal(r.status, 200);
    assert.equal(r.body.active, 0);
    assert.notEqual(r.body.mttrMinutes, null);
    assert.equal(r.body.byStatus.closed, 1);
    ok(`stats: active 0, mttrMinutes ${r.body.mttrMinutes}, byStatus.closed 1`);

    r = await req('POST', `/incidents/${id}/timeline`, { message: 'late note' });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    ok('closed incident rejects timeline post (409)');

    const res = await fetch(root + '/');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    const html = await res.text();
    assert.match(html, /<html/i);
    ok('GET / serves HTML');

    console.log('\nE2E smoke: all steps passed');
  } finally {
    await srv.close();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`\u2717 E2E smoke failed: ${err && err.message ? err.message : err}`);
    process.exit(1);
  },
);
