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
  const r = await api('POST', '/incidents', { title: 'Queue backlog', severity: 'SEV2', ...extra });
  assert.equal(r.status, 201);
  return r.body;
}
async function createAction(incId, body = { title: 'Add alerting' }) {
  return api('POST', `/incidents/${incId}/actions`, body);
}

before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

describe('actions', () => {
  it('T1 POST creates open action', async () => {
    const inc = await createIncident();
    const r = await createAction(inc.id, { title: 'Add alerting', owner: 'gina', dueDate: '2027-01-15' });
    assert.equal(r.status, 201);
    assert.ok(r.body.id);
    assert.equal(r.body.incidentId, inc.id);
    assert.equal(r.body.title, 'Add alerting');
    assert.equal(r.body.owner, 'gina');
    assert.equal(r.body.dueDate, '2027-01-15');
    assert.equal(r.body.status, 'open');
  });

  it('T2 POST adds action timeline event', async () => {
    const inc = await createIncident();
    await createAction(inc.id, { title: 'Write runbook' });
    const tl = await api('GET', `/incidents/${inc.id}/timeline`);
    const ev = tl.body.filter((e) => e.type === 'action');
    assert.equal(ev.length, 1);
    assert.ok(ev[0].message.includes('Write runbook'));
  });

  it('T3 POST validation 400', async () => {
    const inc = await createIncident();
    for (const body of [{}, { title: '  ' }, { title: 'x', dueDate: 'not-a-date' }]) {
      const r = await createAction(inc.id, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, 'string');
    }
  });

  it('T4 unknown incident 404', async () => {
    assert.equal((await createAction('nope')).status, 404);
    assert.equal((await api('GET', '/incidents/nope/actions')).status, 404);
  });

  it('T5 GET lists only that incident actions', async () => {
    const a = await createIncident();
    const b = await createIncident();
    await createAction(a.id, { title: 'A1' });
    await createAction(a.id, { title: 'A2' });
    await createAction(b.id, { title: 'B1' });
    const r = await api('GET', `/incidents/${a.id}/actions`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((x) => x.title), ['A1', 'A2']);
    assert.ok(r.body.every((x) => x.incidentId === a.id));
  });

  it('T6 PATCH updates fields and status', async () => {
    const inc = await createIncident();
    const other = await createIncident();
    const act = (await createAction(inc.id)).body;
    const r = await api('PATCH', `/actions/${act.id}`, {
      title: 'Add paging', owner: 'hank', dueDate: '2027-02-01', status: 'done', incidentId: other.id,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.title, 'Add paging');
    assert.equal(r.body.owner, 'hank');
    assert.equal(r.body.dueDate, '2027-02-01');
    assert.equal(r.body.status, 'done');
    assert.equal(r.body.incidentId, inc.id);
    const back = await api('PATCH', `/actions/${act.id}`, { status: 'open' });
    assert.equal(back.body.status, 'open');
  });

  it('T7 PATCH validation and 404', async () => {
    const inc = await createIncident();
    const act = (await createAction(inc.id)).body;
    assert.equal((await api('PATCH', `/actions/${act.id}`, { status: 'wip' })).status, 400);
    assert.equal((await api('PATCH', `/actions/${act.id}`, { title: '' })).status, 400);
    assert.equal((await api('PATCH', `/actions/${act.id}`, { dueDate: 'garbage' })).status, 400);
    assert.equal((await api('PATCH', '/actions/nope', { status: 'done' })).status, 404);
  });

  it('T8 closed incident rules', async () => {
    const inc = await createIncident();
    const early = (await createAction(inc.id, { title: 'early' })).body;
    await api('POST', `/incidents/${inc.id}/status`, { status: 'resolved' });
    assert.equal((await createAction(inc.id, { title: 'after resolve' })).status, 201);
    await api('POST', `/incidents/${inc.id}/status`, { status: 'closed' });
    const r = await createAction(inc.id, { title: 'too late' });
    assert.equal(r.status, 409);
    assert.equal((await api('PATCH', `/actions/${early.id}`, { status: 'done' })).status, 200);
  });

  // ---- v2 ----
  it('T9 owner must be a string; max lengths', async () => {
    const inc = await createIncident();
    for (const owner of [{}, 123, ['a']]) {
      assert.equal((await createAction(inc.id, { title: 't', owner })).status, 400, JSON.stringify(owner));
    }
    assert.equal((await createAction(inc.id, { title: 't', owner: null })).body.owner, '');
    assert.equal((await createAction(inc.id, { title: 'a'.repeat(201) })).status, 400);
    assert.equal((await createAction(inc.id, { title: 't', owner: 'a'.repeat(101) })).status, 400);
    assert.equal((await createAction(inc.id, { title: 't', author: 5 })).status, 400);
    const act = (await createAction(inc.id, { title: 't' })).body;
    assert.equal((await api('PATCH', `/actions/${act.id}`, { owner: 42 })).status, 400);
    assert.equal((await api('PATCH', `/actions/${act.id}`, { title: 'a'.repeat(201) })).status, 400);
  });

  it('T10 no-op PATCH does not bump updatedAt', async () => {
    const inc = await createIncident();
    const act = (await createAction(inc.id)).body;
    await new Promise((r) => setTimeout(r, 5));
    const r = await api('PATCH', `/actions/${act.id}`, { bogus: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.updatedAt, act.updatedAt);
  });

  it('T11 check order: closed incident + bad body -> 400', async () => {
    const inc = await createIncident();
    await api('POST', `/incidents/${inc.id}/status`, { status: 'resolved' });
    await api('POST', `/incidents/${inc.id}/status`, { status: 'closed' });
    assert.equal((await createAction(inc.id, { title: '' })).status, 400);
    assert.equal((await createAction('nope', { title: '' })).status, 404);
  });
});
