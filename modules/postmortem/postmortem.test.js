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
  const r = await api('POST', '/incidents', { title: 'Outage', severity: 'SEV1', ...extra });
  assert.equal(r.status, 201);
  return r.body;
}
async function resolvedIncident() {
  const inc = await createIncident();
  const r = await api('POST', `/incidents/${inc.id}/status`, { status: 'resolved' });
  assert.equal(r.status, 200);
  return r.body;
}
const PM = {
  summary: 'Primary DB failed over',
  impact: '20 min of 5xx',
  rootCause: 'Disk full',
  resolution: 'Expanded volume',
  lessons: 'Alert on disk usage',
};
const put = (id, body) => api('PUT', `/incidents/${id}/postmortem`, body);

before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

describe('postmortem', () => {
  it('T1 GET before create -> 404', async () => {
    const inc = await createIncident();
    const r = await api('GET', `/incidents/${inc.id}/postmortem`);
    assert.equal(r.status, 404);
    assert.ok(r.body.error);
  });

  it('T2 PUT on active incident -> 409', async () => {
    const inc = await createIncident();
    assert.equal((await put(inc.id, PM)).status, 409);
    await api('POST', `/incidents/${inc.id}/status`, { status: 'monitoring' });
    const r = await put(inc.id, PM);
    assert.equal(r.status, 409);
    assert.ok(r.body.error);
  });

  it('T3 PUT on resolved creates (201) and GET returns', async () => {
    const inc = await resolvedIncident();
    const r = await put(inc.id, PM);
    assert.equal(r.status, 201);
    assert.ok(r.body.id);
    assert.equal(r.body.incidentId, inc.id);
    for (const k of Object.keys(PM)) assert.equal(r.body[k], PM[k], k);
    const g = await api('GET', `/incidents/${inc.id}/postmortem`);
    assert.equal(g.status, 200);
    assert.equal(g.body.id, r.body.id);
    assert.equal(g.body.summary, PM.summary);
  });

  it('T4 PUT again updates (200), keeps id and omitted fields', async () => {
    const inc = await resolvedIncident();
    const first = (await put(inc.id, PM)).body;
    const r = await put(inc.id, { summary: 'Updated summary', lessons: 'More tests' });
    assert.equal(r.status, 200);
    assert.equal(r.body.id, first.id);
    assert.equal(r.body.summary, 'Updated summary');
    assert.equal(r.body.lessons, 'More tests');
    assert.equal(r.body.rootCause, PM.rootCause);
    assert.equal(srv.store.list('postmortems', (p) => p.incidentId === inc.id).length, 1);
  });

  it('T5 exactly one postmortem event', async () => {
    const inc = await resolvedIncident();
    await put(inc.id, PM);
    await put(inc.id, { ...PM, summary: 'v2' });
    const tl = await api('GET', `/incidents/${inc.id}/timeline`);
    assert.equal(tl.body.filter((e) => e.type === 'postmortem').length, 1);
  });

  it('T6 validation 400', async () => {
    const inc = await resolvedIncident();
    for (const body of [{}, { summary: '' }, { summary: '   ', impact: 'x' }, { summary: 5 }]) {
      const r = await put(inc.id, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, 'string');
    }
  });

  it('T7 unknown incident 404', async () => {
    assert.equal((await api('GET', '/incidents/nope/postmortem')).status, 404);
    assert.equal((await put('nope', PM)).status, 404);
  });

  it('T8 closed allowed, reopened 409', async () => {
    const inc = await resolvedIncident();
    await api('POST', `/incidents/${inc.id}/status`, { status: 'closed' });
    assert.equal((await put(inc.id, PM)).status, 201);
    assert.equal((await put(inc.id, { summary: 'edit on closed' })).status, 200);

    const other = await resolvedIncident();
    await put(other.id, PM);
    await api('POST', `/incidents/${other.id}/status`, { status: 'identified' });
    assert.equal((await put(other.id, { summary: 'x' })).status, 409);
    assert.equal((await api('GET', `/incidents/${other.id}/postmortem`)).status, 200);
  });

  // ---- v2 ----
  it('T9 max length 10000 on postmortem fields; non-string author 400', async () => {
    const inc = await resolvedIncident();
    assert.equal((await put(inc.id, { summary: 'a'.repeat(10001) })).status, 400);
    assert.equal((await put(inc.id, { summary: 's', lessons: 'a'.repeat(10001) })).status, 400);
    assert.equal((await put(inc.id, { summary: 's', author: 1 })).status, 400);
    assert.equal((await put(inc.id, { summary: 'a'.repeat(10000) })).status, 201);
  });

  it('T10 missing postmortem event is emitted on next PUT (self-healing), never duplicated', async () => {
    const inc = await resolvedIncident();
    srv.store.insert('postmortems', { incidentId: inc.id, summary: 'orphan', impact: '', rootCause: '', resolution: '', lessons: '' });
    const pmEvents = () => srv.store.list('timeline', (e) => e.incidentId === inc.id && e.type === 'postmortem');
    assert.equal(pmEvents().length, 0);
    assert.equal((await put(inc.id, { summary: 'healed', author: 'ann' })).status, 200);
    assert.equal(pmEvents().length, 1);
    assert.equal(pmEvents()[0].author, 'ann');
    await put(inc.id, { summary: 'again' });
    assert.equal(pmEvents().length, 1);
  });

  it('T11 check order: unresolved incident + bad body -> 400', async () => {
    const r = await api('POST', '/incidents', { title: 'open', severity: 'SEV4' });
    assert.equal((await put(r.body.id, {})).status, 400);
    assert.equal((await put('nope', {})).status, 404);
  });
});
