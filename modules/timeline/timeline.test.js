'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../../server/test-helper');

let srv;
async function api(method, path, body) {
  const res = await fetch(srv.base + path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function createIncident(extra = {}) {
  const r = await api('POST', '/incidents', { title: 'Latency', severity: 'SEV3', ...extra });
  assert.equal(r.status, 201);
  return r.body;
}

before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

describe('timeline', () => {
  it('T1 new incident has one created event', async () => {
    const inc = await createIncident();
    const r = await api('GET', `/incidents/${inc.id}/timeline`);
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 1);
    assert.equal(r.body[0].type, 'created');
    assert.equal(r.body[0].incidentId, inc.id);
  });

  it('T2 POST update creates event', async () => {
    const inc = await createIncident();
    const r = await api('POST', `/incidents/${inc.id}/timeline`, { message: 'Rolled back deploy', author: 'eve' });
    assert.equal(r.status, 201);
    assert.ok(r.body.id);
    assert.equal(r.body.type, 'update');
    assert.equal(r.body.message, 'Rolled back deploy');
    assert.equal(r.body.author, 'eve');
    assert.equal(r.body.incidentId, inc.id);
    assert.ok(r.body.createdAt);
  });

  it('T3 author defaults to system', async () => {
    const inc = await createIncident();
    const r = await api('POST', `/incidents/${inc.id}/timeline`, { message: 'note' });
    assert.equal(r.status, 201);
    assert.equal(r.body.author, 'system');
  });

  it('T4 validation 400', async () => {
    const inc = await createIncident();
    for (const body of [{}, { message: '' }, { message: '   ' }, { message: 42 }]) {
      const r = await api('POST', `/incidents/${inc.id}/timeline`, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, 'string');
    }
  });

  it('T5 unknown incident 404', async () => {
    assert.equal((await api('GET', '/incidents/nope/timeline')).status, 404);
    assert.equal((await api('POST', '/incidents/nope/timeline', { message: 'x' })).status, 404);
  });

  it('T6 oldest first, includes cross-module events', async () => {
    const inc = await createIncident();
    await api('POST', `/incidents/${inc.id}/status`, { status: 'identified', note: 'cause found' });
    await api('POST', `/incidents/${inc.id}/responders`, { name: 'frank' });
    await api('POST', `/incidents/${inc.id}/actions`, { title: 'Add alert' });
    await api('POST', `/incidents/${inc.id}/timeline`, { message: 'all good' });
    const r = await api('GET', `/incidents/${inc.id}/timeline`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((e) => e.type), ['created', 'status_change', 'responder', 'action', 'update']);
    for (let i = 1; i < r.body.length; i++) {
      assert.ok(r.body[i - 1].createdAt <= r.body[i].createdAt);
    }
  });

  it('T7 closed incident rejects updates', async () => {
    const inc = await createIncident();
    await api('POST', `/incidents/${inc.id}/status`, { status: 'resolved' });
    const ok = await api('POST', `/incidents/${inc.id}/timeline`, { message: 'post-resolve note' });
    assert.equal(ok.status, 201, 'allowed while resolved');
    await api('POST', `/incidents/${inc.id}/status`, { status: 'closed' });
    const r = await api('POST', `/incidents/${inc.id}/timeline`, { message: 'late' });
    assert.equal(r.status, 409);
    assert.equal((await api('GET', `/incidents/${inc.id}/timeline`)).status, 200);
  });

  it('T8 timelines isolated per incident', async () => {
    const a = await createIncident();
    const b = await createIncident();
    await api('POST', `/incidents/${a.id}/timeline`, { message: 'only A' });
    const rb = await api('GET', `/incidents/${b.id}/timeline`);
    assert.ok(rb.body.every((e) => e.incidentId === b.id));
    assert.ok(!rb.body.some((e) => e.message === 'only A'));
  });

  // ---- v2 ----
  it('T9 max length, non-string author, check order 400 before 409', async () => {
    const inc = await createIncident();
    assert.equal((await api('POST', `/incidents/${inc.id}/timeline`, { message: 'a'.repeat(5000) })).status, 201);
    assert.equal((await api('POST', `/incidents/${inc.id}/timeline`, { message: 'a'.repeat(5001) })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/timeline`, { message: 'x', author: 'a'.repeat(101) })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/timeline`, { message: 'x', author: 123 })).status, 400);
    const r = await api('POST', `/incidents/${inc.id}/timeline`, { message: '  padded  ', author: '  eve ' });
    assert.equal(r.body.message, 'padded');
    assert.equal(r.body.author, 'eve');
    await api('POST', `/incidents/${inc.id}/status`, { status: 'resolved' });
    await api('POST', `/incidents/${inc.id}/status`, { status: 'closed' });
    assert.equal((await api('POST', `/incidents/${inc.id}/timeline`, {})).status, 400, 'closed + bad body -> 400');
    assert.equal((await api('POST', '/incidents/nope/timeline', {})).status, 404);
  });
});
