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
  const r = await api('POST', '/incidents', { title: 'DB down', severity: 'SEV2', ...extra });
  assert.equal(r.status, 201);
  return r.body;
}
async function setStatus(id, status, extra = {}) {
  return api('POST', `/incidents/${id}/status`, { status, ...extra });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

describe('incidents', () => {
  it('T1 POST creates incident and created event', async () => {
    const inc = await createIncident({ description: 'd', service: 'api', commander: 'alice' });
    assert.ok(inc.id);
    assert.equal(inc.title, 'DB down');
    assert.equal(inc.severity, 'SEV2');
    assert.equal(inc.status, 'investigating');
    assert.equal(inc.commander, 'alice');
    assert.deepEqual(inc.responders, []);
    assert.equal(inc.resolvedAt, null);
    assert.ok(inc.createdAt && inc.updatedAt);
    const events = srv.store.list('timeline', (e) => e.incidentId === inc.id);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'created');
  });

  it('T2 POST validation -> 400', async () => {
    for (const body of [{ severity: 'SEV1' }, { title: '   ', severity: 'SEV1' }, { title: 'x' }, { title: 'x', severity: 'SEV9' }]) {
      const r = await api('POST', '/incidents', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, 'string');
    }
  });

  it('T3 GET by id and 404', async () => {
    const inc = await createIncident();
    const r = await api('GET', `/incidents/${inc.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.id, inc.id);
    const nf = await api('GET', '/incidents/does-not-exist');
    assert.equal(nf.status, 404);
    assert.ok(nf.body.error);
  });

  it('T4 list newest first + filters', async () => {
    const a = await createIncident({ title: 'A', severity: 'SEV4' });
    await sleep(5);
    const b = await createIncident({ title: 'B', severity: 'SEV1' });
    await setStatus(b.id, 'identified');
    const all = await api('GET', '/incidents');
    assert.equal(all.status, 200);
    const ids = all.body.map((i) => i.id);
    assert.ok(ids.indexOf(b.id) < ids.indexOf(a.id), 'newest first');
    const bySev = await api('GET', '/incidents?severity=SEV4');
    assert.ok(bySev.body.length >= 1);
    assert.ok(bySev.body.every((i) => i.severity === 'SEV4'));
    const bySt = await api('GET', '/incidents?status=identified');
    assert.ok(bySt.body.some((i) => i.id === b.id));
    assert.ok(bySt.body.every((i) => i.status === 'identified'));
    const both = await api('GET', '/incidents?status=identified&severity=SEV4');
    assert.ok(!both.body.some((i) => i.id === b.id));
    assert.equal((await api('GET', '/incidents?status=bogus')).status, 400);
    assert.equal((await api('GET', '/incidents?severity=bogus')).status, 400);
  });

  it('T5 PATCH updates fields, ignores status', async () => {
    const inc = await createIncident();
    const r = await api('PATCH', `/incidents/${inc.id}`, { title: 'New', severity: 'SEV1', service: 'web', status: 'closed' });
    assert.equal(r.status, 200);
    assert.equal(r.body.title, 'New');
    assert.equal(r.body.severity, 'SEV1');
    assert.equal(r.body.service, 'web');
    assert.equal(r.body.status, 'investigating');
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { severity: 'BAD' })).status, 400);
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { title: '' })).status, 400);
    assert.equal((await api('PATCH', '/incidents/nope', { title: 'x' })).status, 404);
  });

  it('T6 status transitions + status_change event', async () => {
    const inc = await createIncident();
    let r = await setStatus(inc.id, 'identified', { note: 'found it', author: 'bob' });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'identified');
    r = await setStatus(inc.id, 'monitoring');
    assert.equal(r.status, 200);
    r = await setStatus(inc.id, 'investigating');
    assert.equal(r.status, 200, 'backwards move allowed');
    assert.equal((await setStatus(inc.id, 'investigating')).status, 409, 'same status');
    assert.equal((await setStatus(inc.id, 'closed')).status, 409, 'closed only from resolved');
    const ev = srv.store.list('timeline', (e) => e.incidentId === inc.id && e.type === 'status_change');
    assert.equal(ev.length, 3);
    assert.ok(ev.some((e) => e.author === 'bob' && e.message.includes('identified')));
  });

  it('T7 resolve/reopen/close rules', async () => {
    const inc = await createIncident();
    let r = await setStatus(inc.id, 'resolved');
    assert.equal(r.status, 200);
    assert.ok(r.body.resolvedAt);
    r = await setStatus(inc.id, 'monitoring');
    assert.equal(r.status, 200);
    assert.equal(r.body.resolvedAt, null);
    await setStatus(inc.id, 'resolved');
    r = await setStatus(inc.id, 'closed');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'closed');
    assert.ok(r.body.resolvedAt);
    assert.equal((await setStatus(inc.id, 'investigating')).status, 409);
    assert.equal((await setStatus(inc.id, 'resolved')).status, 409);
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { title: 'x' })).status, 409);
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: 'z' })).status, 409);
  });

  it('T8 invalid status 400, unknown incident 404', async () => {
    const inc = await createIncident();
    assert.equal((await setStatus(inc.id, 'exploded')).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/status`, {})).status, 400);
    assert.equal((await setStatus('nope', 'identified')).status, 404);
  });

  it('T9 responders', async () => {
    const inc = await createIncident();
    let r = await api('POST', `/incidents/${inc.id}/responders`, { name: 'carol' });
    assert.equal(r.status, 201);
    assert.deepEqual(r.body.responders, [{ name: 'carol', role: 'responder' }]);
    r = await api('POST', `/incidents/${inc.id}/responders`, { name: 'dave', role: 'comms' });
    assert.equal(r.body.responders.length, 2);
    assert.equal(r.body.responders[1].role, 'comms');
    const ev = srv.store.list('timeline', (e) => e.incidentId === inc.id && e.type === 'responder');
    assert.equal(ev.length, 2);
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: ' ' })).status, 400);
    assert.equal((await api('POST', '/incidents/nope/responders', { name: 'x' })).status, 404);
  });

  it('T10 GET /stats', async () => {
    const inc = await createIncident({ severity: 'SEV3' });
    await setStatus(inc.id, 'resolved');
    const r = await api('GET', '/stats');
    assert.equal(r.status, 200);
    const list = (await api('GET', '/incidents')).body;
    const s = r.body;
    assert.equal(s.total, list.length);
    for (const k of ['investigating', 'identified', 'monitoring', 'resolved', 'closed']) {
      assert.equal(s.byStatus[k], list.filter((i) => i.status === k).length, k);
    }
    for (const k of ['SEV1', 'SEV2', 'SEV3', 'SEV4']) {
      assert.equal(s.bySeverity[k], list.filter((i) => i.severity === k).length, k);
    }
    assert.equal(s.active, list.filter((i) => !['resolved', 'closed'].includes(i.status)).length);
    assert.equal(typeof s.mttrMinutes, 'number');
    assert.ok(s.mttrMinutes >= 0);
  });
});
