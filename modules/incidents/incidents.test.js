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

  // ---- v2 ----
  it('T11 GET ?q= case-insensitive search, combinable with filters', async () => {
    const a = await createIncident({ title: 'Payments Gateway timeout', severity: 'SEV1' });
    const b = await createIncident({ title: 'x', service: 'PAYMENTS-api', severity: 'SEV3' });
    const c = await createIncident({ title: 'y', commander: 'Zed', description: 'none' });
    let r = await api('GET', '/incidents?q=payments');
    assert.equal(r.status, 200);
    const ids = r.body.map((i) => i.id);
    assert.ok(ids.includes(a.id) && ids.includes(b.id) && !ids.includes(c.id));
    r = await api('GET', '/incidents?q=zed');
    assert.deepEqual(r.body.map((i) => i.id), [c.id]);
    r = await api('GET', '/incidents?q=PAYMENTS&severity=SEV3');
    assert.deepEqual(r.body.map((i) => i.id), [b.id]);
    assert.equal((await api('GET', '/incidents?q=nomatch-xyz')).body.length, 0);
  });

  it('T12 max lengths -> 400; non-string optional -> 400', async () => {
    const long = (n) => 'a'.repeat(n);
    assert.equal((await api('POST', '/incidents', { title: long(200), severity: 'SEV1' })).status, 201);
    for (const extra of [{ title: long(201) }, { service: long(101) }, { commander: long(101) },
      { description: long(5001) }, { service: 5 }]) {
      const r = await api('POST', '/incidents', { title: 't', severity: 'SEV1', ...extra });
      assert.equal(r.status, 400, Object.keys(extra)[0]);
    }
    const inc = await createIncident();
    assert.equal((await setStatus(inc.id, 'identified', { note: long(5001) })).status, 400);
    assert.equal((await setStatus(inc.id, 'identified', { author: long(101) })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: long(101) })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: 'n', role: long(101) })).status, 400);
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { commander: long(101) })).status, 400);
  });

  it('T13 duplicate responder (case-insensitive) -> 409', async () => {
    const inc = await createIncident();
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: 'Gina' })).status, 201);
    const r = await api('POST', `/incidents/${inc.id}/responders`, { name: ' gina ', role: 'comms' });
    assert.equal(r.status, 409);
    assert.equal((await api('GET', `/incidents/${inc.id}`)).body.responders.length, 1);
  });

  it('T14 acknowledge sets acknowledgedAt once, emits update event, mttaMinutes', async () => {
    const inc = await createIncident();
    assert.equal(inc.acknowledgedAt, null);
    let r = await api('POST', `/incidents/${inc.id}/acknowledge`, { author: 'priya' });
    assert.equal(r.status, 200);
    assert.ok(r.body.acknowledgedAt);
    const ev = srv.store.list('timeline', (e) => e.incidentId === inc.id && e.type === 'update');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].message, 'Acknowledged by priya');
    assert.equal(ev[0].author, 'priya');
    assert.equal((await api('POST', `/incidents/${inc.id}/acknowledge`, {})).status, 409);
    assert.equal((await api('POST', '/incidents/nope/acknowledge', {})).status, 404);
    assert.equal((await api('POST', `/incidents/${inc.id}/acknowledge`, { author: 7 })).status, 400, '400 before 409');
    const other = await createIncident();
    r = await api('POST', `/incidents/${other.id}/acknowledge`);
    assert.equal(r.status, 200);
    assert.equal(srv.store.list('timeline', (e) => e.incidentId === other.id && e.type === 'update')[0].message,
      'Acknowledged by system');
    const s = (await api('GET', '/stats')).body;
    assert.equal(typeof s.mttaMinutes, 'number');
    assert.ok(s.mttaMinutes >= 0);
  });

  it('T15 GET /incidents/:id/summary plain text', async () => {
    const inc = await createIncident({ title: 'Checkout down', severity: 'SEV1', commander: 'alice', service: 'checkout' });
    await api('POST', `/incidents/${inc.id}/responders`, { name: 'bob', role: 'sre' });
    for (const m of ['u1', 'u2', 'u3', 'u4']) await api('POST', `/incidents/${inc.id}/timeline`, { message: m });
    await api('POST', `/incidents/${inc.id}/actions`, { title: 'Rollback', owner: 'bob' });
    const done = (await api('POST', `/incidents/${inc.id}/actions`, { title: 'Finished thing' })).body;
    await api('PATCH', `/actions/${done.id}`, { status: 'done' });
    const r = await api('GET', `/incidents/${inc.id}/summary`);
    assert.equal(r.status, 200);
    const t = r.body.text;
    assert.equal(typeof t, 'string');
    for (const s of ['Checkout down', 'SEV1', 'investigating', 'Duration:', 'alice', 'bob (sre)', 'u2', 'u3', 'u4', 'Rollback']) {
      assert.ok(t.includes(s), `missing ${s}`);
    }
    assert.ok(!t.includes('u1'), 'only last 3 updates');
    assert.ok(!t.includes('Finished thing'), 'only open actions');
    assert.equal((await api('GET', '/incidents/nope/summary')).status, 404);
  });

  it('T16 check order 404 -> 400 -> 409; no-op PATCH keeps updatedAt', async () => {
    assert.equal((await setStatus('nope', 'bogus')).status, 404);
    assert.equal((await api('POST', '/incidents/nope/responders', {})).status, 404);
    const inc = await createIncident();
    await setStatus(inc.id, 'resolved');
    await setStatus(inc.id, 'closed');
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { title: '' })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/responders`, { name: '' })).status, 400);
    assert.equal((await api('POST', `/incidents/${inc.id}/acknowledge`, {})).status, 409);
    const open = await createIncident();
    await sleep(5);
    const r = await api('PATCH', `/incidents/${open.id}`, { bogus: 1 });
    assert.equal(r.status, 200);
    assert.equal(r.body.updatedAt, open.updatedAt);
  });

  it('T17 PATCH emits update event per changed severity/commander/title; none if unchanged', async () => {
    const inc = await createIncident({ title: 'Old', severity: 'SEV3', commander: 'Asha', service: 'api' });
    const updates = () => srv.store.list('timeline', (e) => e.incidentId === inc.id && e.type === 'update');
    let r = await api('PATCH', `/incidents/${inc.id}`, { severity: 'SEV1', commander: 'Ben', title: 'New', author: 'asha' });
    assert.equal(r.status, 200);
    assert.deepEqual(updates().map((e) => e.message), ['Severity SEV3 -> SEV1', 'Commander Asha -> Ben', 'Title Old -> New']);
    assert.ok(updates().every((e) => e.author === 'asha'));
    r = await api('PATCH', `/incidents/${inc.id}`, { severity: 'SEV1', commander: 'Ben', title: 'New', service: 'web' });
    assert.equal(r.status, 200);
    assert.equal(r.body.service, 'web');
    assert.equal(updates().length, 3, 'unchanged values / non-audited fields emit nothing');
    await api('PATCH', `/incidents/${inc.id}`, { commander: '' });
    const last = updates().at(-1);
    assert.equal(last.message, 'Commander Ben -> unassigned');
    assert.equal(last.author, 'system');
    assert.equal((await api('PATCH', `/incidents/${inc.id}`, { severity: 'SEV2', author: 9 })).status, 400);
    assert.equal(updates().length, 4);
  });

  it('T18 GET ?limit&offset pagination + X-Total-Count', async () => {
    // Seed via store (no HTTP writes -> stays under the per-server write rate limit).
    const tag = 'pagetag';
    for (let n = 0; n < 5; n++) {
      srv.store.insert('incidents', { title: `${tag} ${n}`, severity: 'SEV4', description: '', service: '', commander: '',
        status: 'investigating', responders: [], resolvedAt: null, acknowledgedAt: null });
      await sleep(2);
    }
    const get = async (qs) => {
      const res = await fetch(`${srv.base}/incidents?q=${tag}${qs}`);
      return { status: res.status, total: res.headers.get('x-total-count'), body: await res.json() };
    };
    let r = await get('');
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 5, 'no limit -> all');
    assert.equal(r.total, '5');
    r = await get('&limit=2');
    assert.deepEqual(r.body.map((i) => i.title), [`${tag} 4`, `${tag} 3`]);
    assert.equal(r.total, '5');
    r = await get('&limit=2&offset=3');
    assert.deepEqual(r.body.map((i) => i.title), [`${tag} 1`, `${tag} 0`]);
    r = await get('&offset=4');
    assert.deepEqual(r.body.map((i) => i.title), [`${tag} 0`]);
    assert.equal((await get('&offset=99')).body.length, 0);
    for (const bad of ['&limit=0', '&limit=201', '&limit=abc', '&limit=1.5', '&offset=-1', '&offset=x', '&limit=1&limit=2']) {
      assert.equal((await get(bad)).status, 400, bad);
    }
    assert.equal((await get('&limit=200')).status, 200);
    const all = await fetch(`${srv.base}/incidents`);
    assert.equal(all.headers.get('x-total-count'), String((await all.json()).length));
  });

  it('T19 stats single pass: counts and means correct on seeded data', async () => {
    const before = (await api('GET', '/stats')).body;
    // store.insert stamps createdAt=now, so place resolve/ack times in the future relative to it.
    const t0 = new Date().toISOString();
    srv.store.insert('incidents', { title: 's', severity: 'SEV2', status: 'resolved', responders: [],
      resolvedAt: new Date(Date.parse(t0) + 30 * 60000).toISOString(),
      acknowledgedAt: new Date(Date.parse(t0) + 6 * 60000).toISOString() });
    const s = (await api('GET', '/stats')).body;
    assert.equal(s.total, before.total + 1);
    assert.equal(s.byStatus.resolved, before.byStatus.resolved + 1);
    assert.equal(s.bySeverity.SEV2, before.bySeverity.SEV2 + 1);
    assert.equal(s.active, before.active);
    assert.ok(s.mttrMinutes > before.mttrMinutes, 'seeded 30-min resolve raises MTTR');
    assert.ok(s.mttaMinutes > before.mttaMinutes, 'seeded 6-min ack raises MTTA');
  });
});
