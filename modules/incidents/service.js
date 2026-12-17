'use strict';
const { addEvent } = require('../../server/lib/events');

const SEVERITIES = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const STATUSES = ['investigating', 'identified', 'monitoring', 'resolved', 'closed'];
const INACTIVE = ['resolved', 'closed'];
const EDITABLE = ['title', 'description', 'severity', 'service', 'commander'];

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// --- validation helpers ---
function requireString(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw httpError(400, `${field} is required`);
  return value.trim();
}

function optionalString(value, field, fallback = '') {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw httpError(400, `${field} must be a string`);
  return value;
}

function requireEnum(value, allowed, field) {
  if (!allowed.includes(value)) throw httpError(400, `${field} must be one of ${allowed.join(', ')}`);
  return value;
}

function validateTransition(from, to) {
  if (from === to) throw httpError(409, `Incident already ${to}`);
  if (from === 'closed') throw httpError(409, 'Closed incidents cannot change status');
  if (to === 'closed' && from !== 'resolved') throw httpError(409, 'Only resolved incidents can be closed');
}

function nextResolvedAt(incident, to) {
  if (to === 'resolved') return new Date().toISOString();
  if (to === 'closed') return incident.resolvedAt;
  return null;
}

// --- service ---
function createIncidentService(store) {
  function getOr404(id) {
    const incident = store.get('incidents', id);
    if (!incident) throw httpError(404, 'Incident not found');
    return incident;
  }

  function getOpen(id) {
    const incident = getOr404(id);
    if (incident.status === 'closed') throw httpError(409, 'Incident is closed');
    return incident;
  }

  function create(body = {}) {
    const incident = store.insert('incidents', {
      title: requireString(body.title, 'title'),
      severity: requireEnum(body.severity, SEVERITIES, 'severity'),
      description: optionalString(body.description, 'description'),
      service: optionalString(body.service, 'service'),
      commander: optionalString(body.commander, 'commander'),
      status: 'investigating',
      responders: [],
      resolvedAt: null,
    });
    addEvent(store, { incidentId: incident.id, type: 'created', message: `Incident declared: ${incident.title}` });
    return incident;
  }

  function list(query = {}) {
    const { status, severity } = query;
    if (status !== undefined) requireEnum(status, STATUSES, 'status');
    if (severity !== undefined) requireEnum(severity, SEVERITIES, 'severity');
    const items = store.list('incidents', (i) =>
      (status === undefined || i.status === status) && (severity === undefined || i.severity === severity));
    return items
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt) || b.idx - a.idx)
      .map(({ item }) => item);
  }

  function update(id, body = {}) {
    getOpen(id);
    const patch = {};
    for (const field of EDITABLE) {
      if (body[field] === undefined) continue;
      if (field === 'title') patch.title = requireString(body.title, 'title');
      else if (field === 'severity') patch.severity = requireEnum(body.severity, SEVERITIES, 'severity');
      else patch[field] = optionalString(body[field], field);
    }
    return store.update('incidents', id, patch);
  }

  function changeStatus(id, body = {}) {
    const to = requireEnum(body.status, STATUSES, 'status');
    const note = optionalString(body.note, 'note');
    const author = optionalString(body.author, 'author', 'system') || 'system';
    const incident = getOr404(id);
    validateTransition(incident.status, to);
    const updated = store.update('incidents', id, { status: to, resolvedAt: nextResolvedAt(incident, to) });
    const message = `${incident.status} -> ${to}${note.trim() ? `: ${note.trim()}` : ''}`;
    addEvent(store, { incidentId: id, type: 'status_change', message, author });
    return updated;
  }

  function addResponder(id, body = {}) {
    const name = requireString(body.name, 'name');
    const role = optionalString(body.role, 'role').trim() || 'responder';
    const incident = getOpen(id);
    const updated = store.update('incidents', id, { responders: [...incident.responders, { name, role }] });
    addEvent(store, { incidentId: id, type: 'responder', message: `${name} joined as ${role}` });
    return updated;
  }

  function stats() {
    const incidents = store.list('incidents');
    const countBy = (keys, field) =>
      Object.fromEntries(keys.map((k) => [k, incidents.filter((i) => i[field] === k).length]));
    const resolved = incidents.filter((i) => i.resolvedAt);
    const mttr = resolved.length
      ? Math.round(resolved.reduce((sum, i) => sum + (Date.parse(i.resolvedAt) - Date.parse(i.createdAt)), 0)
          / resolved.length / 60000 * 10) / 10
      : null;
    return {
      total: incidents.length,
      byStatus: countBy(STATUSES, 'status'),
      bySeverity: countBy(SEVERITIES, 'severity'),
      active: incidents.filter((i) => !INACTIVE.includes(i.status)).length,
      mttrMinutes: mttr,
    };
  }

  return { create, list, get: getOr404, update, changeStatus, addResponder, stats };
}

module.exports = { createIncidentService, SEVERITIES, STATUSES };
