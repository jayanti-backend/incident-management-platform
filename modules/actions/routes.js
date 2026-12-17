'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');
const { MAX, httpError, requireString, optionalString, requireEnum, authorOf, parseDueDate } = require('../_shared/validate');

const STATUSES = ['open', 'done'];

module.exports = (store) => {
  const router = express.Router();

  function getOr404(col, id, label) {
    const doc = store.get(col, id);
    if (!doc) throw httpError(404, `${label} not found`);
    return doc;
  }

  router.get('/incidents/:id/actions', (req, res) => {
    const inc = getOr404('incidents', req.params.id, 'Incident');
    res.json(store.list('actions', (a) => a.incidentId === inc.id));
  });

  // Order: 404 -> 400 -> 409
  router.post('/incidents/:id/actions', (req, res) => {
    const inc = getOr404('incidents', req.params.id, 'Incident');
    const body = req.body || {};
    const title = requireString(body.title, 'title', MAX.title);
    const owner = optionalString(body.owner, 'owner', MAX.short);
    const dueDate = parseDueDate(body.dueDate) ?? null;
    const author = authorOf(body.author);
    if (inc.status === 'closed') throw httpError(409, 'Incident is closed');

    const action = store.insert('actions', { incidentId: inc.id, title, owner, dueDate, status: 'open' });
    addEvent(store, {
      incidentId: inc.id,
      type: 'action',
      message: `Action added: ${title}${owner ? ` (owner: ${owner})` : ''}`,
      author,
    });
    res.status(201).json(action);
  });

  router.patch('/actions/:id', (req, res) => {
    const existing = getOr404('actions', req.params.id, 'Action');
    const body = req.body || {};
    const patch = {};
    if (body.title !== undefined) patch.title = requireString(body.title, 'title', MAX.title);
    if (body.owner !== undefined) patch.owner = optionalString(body.owner, 'owner', MAX.short);
    const dueDate = parseDueDate(body.dueDate);
    if (dueDate !== undefined) patch.dueDate = dueDate;
    if (body.status !== undefined) patch.status = requireEnum(body.status, STATUSES, 'status');
    const author = authorOf(body.author);

    if (!Object.keys(patch).length) return res.json(existing); // no-op: don't bump updatedAt
    const updated = store.update('actions', existing.id, patch);
    if (patch.status && patch.status !== existing.status) {
      addEvent(store, {
        incidentId: existing.incidentId,
        type: 'action',
        message: `${patch.status === 'done' ? 'Action done' : 'Action reopened'}: ${updated.title}`,
        author,
      });
    }
    res.json(updated);
  });

  return router;
};
