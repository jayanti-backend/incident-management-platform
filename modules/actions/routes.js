'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');

const STATUSES = ['open', 'done'];

function bad(res, msg) {
  return res.status(400).json({ error: msg });
}

function isBlank(v) {
  return typeof v !== 'string' || v.trim() === '';
}

// Returns { ok: true, value } or { ok: false }. undefined -> skip, null/"" -> null.
function parseDueDate(v) {
  if (v === undefined) return { ok: true, skip: true };
  if (v === null || v === '') return { ok: true, value: null };
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return { ok: false };
  return { ok: true, value: v };
}

function optString(v) {
  return v == null ? '' : String(v);
}

module.exports = (store) => {
  const router = express.Router();

  router.get('/incidents/:id/actions', (req, res) => {
    const inc = store.get('incidents', req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found' });
    res.json(store.list('actions', (a) => a.incidentId === inc.id));
  });

  router.post('/incidents/:id/actions', (req, res) => {
    const inc = store.get('incidents', req.params.id);
    if (!inc) return res.status(404).json({ error: 'Incident not found' });
    const body = req.body || {};
    if (isBlank(body.title)) return bad(res, 'title is required');
    const due = parseDueDate(body.dueDate);
    if (!due.ok) return bad(res, 'dueDate must be a valid date');
    if (inc.status === 'closed') return res.status(409).json({ error: 'Incident is closed' });

    const action = store.insert('actions', {
      incidentId: inc.id,
      title: body.title.trim(),
      owner: optString(body.owner),
      dueDate: due.skip ? null : due.value,
      status: 'open',
    });
    addEvent(store, {
      incidentId: inc.id,
      type: 'action',
      message: `Action added: ${action.title}${action.owner ? ` (owner: ${action.owner})` : ''}`,
      author: typeof body.author === 'string' && body.author.trim() ? body.author : 'system',
    });
    res.status(201).json(action);
  });

  router.patch('/actions/:id', (req, res) => {
    const existing = store.get('actions', req.params.id);
    if (!existing) return res.status(404).json({ error: 'Action not found' });
    const body = req.body || {};
    const patch = {};

    if (body.title !== undefined) {
      if (isBlank(body.title)) return bad(res, 'title must be a non-empty string');
      patch.title = body.title.trim();
    }
    if (body.owner !== undefined) patch.owner = optString(body.owner);
    const due = parseDueDate(body.dueDate);
    if (!due.ok) return bad(res, 'dueDate must be a valid date');
    if (!due.skip) patch.dueDate = due.value;
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status)) return bad(res, 'status must be open or done');
      patch.status = body.status;
    }

    const updated = store.update('actions', existing.id, patch);
    if (patch.status && patch.status !== existing.status) {
      addEvent(store, {
        incidentId: existing.incidentId,
        type: 'action',
        message: patch.status === 'done'
          ? `Action done: ${updated.title}`
          : `Action reopened: ${updated.title}`,
        author: typeof body.author === 'string' && body.author.trim() ? body.author : 'system',
      });
    }
    res.json(updated);
  });

  return router;
};
