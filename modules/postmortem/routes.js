'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');

const OPTIONAL = ['impact', 'rootCause', 'resolution', 'lessons'];
const EDITABLE_STATUSES = ['resolved', 'closed'];

module.exports = (store) => {
  const router = express.Router();

  const findPostmortem = (incidentId) =>
    store.list('postmortems', (p) => p.incidentId === incidentId)[0] || null;

  router.get('/incidents/:id/postmortem', (req, res) => {
    const incident = store.get('incidents', req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    const pm = findPostmortem(incident.id);
    if (!pm) return res.status(404).json({ error: 'Postmortem not found' });
    res.json(pm);
  });

  router.put('/incidents/:id/postmortem', (req, res) => {
    const incident = store.get('incidents', req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof body.summary !== 'string' || !body.summary.trim()) {
      return res.status(400).json({ error: 'summary is required and must be a non-empty string' });
    }
    for (const k of OPTIONAL) {
      if (body[k] !== undefined && body[k] !== null && typeof body[k] !== 'string') {
        return res.status(400).json({ error: `${k} must be a string` });
      }
    }

    if (!EDITABLE_STATUSES.includes(incident.status)) {
      return res
        .status(409)
        .json({ error: `Postmortem requires a resolved or closed incident (status: ${incident.status})` });
    }

    const existing = findPostmortem(incident.id);
    if (existing) {
      const patch = { summary: body.summary };
      for (const k of OPTIONAL) if (typeof body[k] === 'string') patch[k] = body[k];
      return res.status(200).json(store.update('postmortems', existing.id, patch));
    }

    const doc = { incidentId: incident.id, summary: body.summary };
    for (const k of OPTIONAL) doc[k] = typeof body[k] === 'string' ? body[k] : '';
    const created = store.insert('postmortems', doc);
    addEvent(store, {
      incidentId: incident.id,
      type: 'postmortem',
      message: `Postmortem created: ${created.summary}`,
      author: typeof body.author === 'string' && body.author.trim() ? body.author : 'system',
    });
    res.status(201).json(created);
  });

  return router;
};
