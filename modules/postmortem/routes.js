'use strict';
const express = require('express');
const { addEvent } = require('../../server/lib/events');
const { MAX, httpError, requireString, optionalString, authorOf } = require('../_shared/validate');

const OPTIONAL = ['impact', 'rootCause', 'resolution', 'lessons'];
const EDITABLE_STATUSES = ['resolved', 'closed'];

module.exports = (store) => {
  const router = express.Router();

  const findPostmortem = (incidentId) =>
    store.list('postmortems', (p) => p.incidentId === incidentId)[0] || null;
  const hasPostmortemEvent = (incidentId) =>
    store.list('timeline', (e) => e.incidentId === incidentId && e.type === 'postmortem').length > 0;

  function getOr404(id) {
    const incident = store.get('incidents', id);
    if (!incident) throw httpError(404, 'Incident not found');
    return incident;
  }

  router.get('/incidents/:id/postmortem', (req, res) => {
    const pm = findPostmortem(getOr404(req.params.id).id);
    if (!pm) throw httpError(404, 'Postmortem not found');
    res.json(pm);
  });

  // Order: 404 -> 400 -> 409
  router.put('/incidents/:id/postmortem', (req, res) => {
    const incident = getOr404(req.params.id);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const fields = { summary: requireString(body.summary, 'summary', MAX.doc) };
    for (const k of OPTIONAL) {
      if (body[k] != null) fields[k] = optionalString(body[k], k, MAX.doc); // omitted/null -> keep existing
    }
    const author = authorOf(body.author);
    if (!EDITABLE_STATUSES.includes(incident.status)) {
      throw httpError(409, `Postmortem requires a resolved or closed incident (status: ${incident.status})`);
    }

    const existing = findPostmortem(incident.id);
    const saved = existing
      ? store.update('postmortems', existing.id, fields)
      : store.insert('postmortems', { incidentId: incident.id, impact: '', rootCause: '', resolution: '', lessons: '', ...fields });
    // Self-healing: emit the one `postmortem` event if it is missing (e.g. a prior write failed after insert).
    if (!hasPostmortemEvent(incident.id)) {
      addEvent(store, { incidentId: incident.id, type: 'postmortem', message: `Postmortem created: ${saved.summary}`, author });
    }
    res.status(existing ? 200 : 201).json(saved);
  });

  return router;
};
