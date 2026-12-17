'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');

module.exports = (store) => {
  const router = express.Router();

  function listTimeline(incidentId) {
    // store.list preserves insertion order; stable sort by createdAt keeps ties in insertion order.
    return store
      .list('timeline', (e) => e.incidentId === incidentId)
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (a.e.createdAt < b.e.createdAt ? -1 : a.e.createdAt > b.e.createdAt ? 1 : a.i - b.i))
      .map(({ e }) => e);
  }

  router.get('/incidents/:id/timeline', (req, res) => {
    const incident = store.get('incidents', req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    res.json(listTimeline(incident.id));
  });

  router.post('/incidents/:id/timeline', (req, res) => {
    const incident = store.get('incidents', req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    if (incident.status === 'closed') {
      return res.status(409).json({ error: 'Incident is closed' });
    }
    const body = req.body || {};
    const { message, author } = body;
    if (typeof message !== 'string' || message.trim() === '') {
      return res.status(400).json({ error: 'message is required' });
    }
    if (author !== undefined && author !== null && typeof author !== 'string') {
      return res.status(400).json({ error: 'author must be a string' });
    }
    const authorStr = typeof author === 'string' && author.trim() !== '' ? author.trim() : 'system';
    const event = addEvent(store, {
      incidentId: incident.id,
      type: 'update',
      message: message.trim(),
      author: authorStr,
    });
    res.status(201).json(event);
  });

  return router;
};
