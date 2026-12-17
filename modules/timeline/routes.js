'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');
const { MAX, httpError, requireString, authorOf } = require('../_shared/validate');

module.exports = (store) => {
  const router = express.Router();

  function getOr404(id) {
    const incident = store.get('incidents', id);
    if (!incident) throw httpError(404, 'Incident not found');
    return incident;
  }

  function listTimeline(incidentId) {
    // store.list preserves insertion order; stable sort by createdAt keeps ties in insertion order.
    return store
      .list('timeline', (e) => e.incidentId === incidentId)
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (a.e.createdAt < b.e.createdAt ? -1 : a.e.createdAt > b.e.createdAt ? 1 : a.i - b.i))
      .map(({ e }) => e);
  }

  router.get('/incidents/:id/timeline', (req, res) => {
    res.json(listTimeline(getOr404(req.params.id).id));
  });

  // Order: 404 -> 400 -> 409
  router.post('/incidents/:id/timeline', (req, res) => {
    const incident = getOr404(req.params.id);
    const body = req.body || {};
    const message = requireString(body.message, 'message', MAX.long);
    const author = authorOf(body.author);
    if (incident.status === 'closed') throw httpError(409, 'Incident is closed');
    const event = addEvent(store, { incidentId: incident.id, type: 'update', message, author });
    res.status(201).json(event);
  });

  return router;
};
