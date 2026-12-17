'use strict';
const { addEvent } = require('../../server/lib/events');
const { MAX, httpError, requireString, optionalString, requireEnum, authorOf } = require('../_shared/validate');

const SEVERITIES = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const STATUSES = ['investigating', 'identified', 'monitoring', 'resolved', 'closed'];
const INACTIVE = ['resolved', 'closed'];
const FIELD_MAX = { description: MAX.long, service: MAX.short, commander: MAX.short };
// PATCH fields that emit an `update` timeline event when changed (handoff/escalation audit trail).
const AUDITED = [['severity', 'Severity'], ['commander', 'Commander'], ['title', 'Title']];
const SEARCH_FIELDS = ['title', 'service', 'description', 'commander'];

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

function assertOpen(incident) {
  if (incident.status === 'closed') throw httpError(409, 'Incident is closed');
}

// Mean minutes between createdAt and `field` over incidents that have it; 1 decimal; null if none.
function meanMinutes(incidents, field) {
  const xs = incidents.filter((i) => i[field]);
  if (!xs.length) return null;
  const total = xs.reduce((sum, i) => sum + (Date.parse(i[field]) - Date.parse(i.createdAt)), 0);
  return Math.round(total / xs.length / 60000 * 10) / 10;
}

function formatDuration(ms) {
  const mins = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}

// --- service --- check order on writes: 404 -> 400 -> 409
function createIncidentService(store) {
  function getOr404(id) {
    const incident = store.get('incidents', id);
    if (!incident) throw httpError(404, 'Incident not found');
    return incident;
  }

  function create(body = {}) {
    const incident = store.insert('incidents', {
      title: requireString(body.title, 'title', MAX.title),
      severity: requireEnum(body.severity, SEVERITIES, 'severity'),
      description: optionalString(body.description, 'description', MAX.long),
      service: optionalString(body.service, 'service', MAX.short),
      commander: optionalString(body.commander, 'commander', MAX.short),
      status: 'investigating',
      responders: [],
      resolvedAt: null,
      acknowledgedAt: null,
    });
    addEvent(store, { incidentId: incident.id, type: 'created', message: `Incident declared: ${incident.title}` });
    return incident;
  }

  function list(query = {}) {
    const { status, severity, q } = query;
    if (status !== undefined) requireEnum(status, STATUSES, 'status');
    if (severity !== undefined) requireEnum(severity, SEVERITIES, 'severity');
    const needle = optionalString(q, 'q', MAX.title).toLowerCase();
    const matchesQ = (i) => !needle || SEARCH_FIELDS.some((f) => String(i[f] || '').toLowerCase().includes(needle));
    const items = store.list('incidents', (i) =>
      (status === undefined || i.status === status)
      && (severity === undefined || i.severity === severity)
      && matchesQ(i));
    return items
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt) || b.idx - a.idx)
      .map(({ item }) => item);
  }

  function update(id, body = {}) {
    const incident = getOr404(id);
    const patch = {};
    if (body.title !== undefined) patch.title = requireString(body.title, 'title', MAX.title);
    if (body.severity !== undefined) patch.severity = requireEnum(body.severity, SEVERITIES, 'severity');
    for (const [field, max] of Object.entries(FIELD_MAX)) {
      if (body[field] !== undefined) patch[field] = optionalString(body[field], field, max);
    }
    const author = authorOf(body.author);
    assertOpen(incident);
    for (const k of Object.keys(patch)) if (patch[k] === incident[k]) delete patch[k];
    if (!Object.keys(patch).length) return incident; // no-op: don't bump updatedAt
    const updated = store.update('incidents', id, patch);
    for (const [field, label] of AUDITED) {
      if (field in patch) {
        const show = (v) => v || 'unassigned';
        addEvent(store, { incidentId: id, type: 'update', message: `${label} ${show(incident[field])} -> ${show(patch[field])}`, author });
      }
    }
    return updated;
  }

  function changeStatus(id, body = {}) {
    const incident = getOr404(id);
    const to = requireEnum(body.status, STATUSES, 'status');
    const note = optionalString(body.note, 'note', MAX.long);
    const author = authorOf(body.author);
    validateTransition(incident.status, to);
    const updated = store.update('incidents', id, { status: to, resolvedAt: nextResolvedAt(incident, to) });
    const message = `${incident.status} -> ${to}${note ? `: ${note}` : ''}`;
    addEvent(store, { incidentId: id, type: 'status_change', message, author });
    return updated;
  }

  function addResponder(id, body = {}) {
    const incident = getOr404(id);
    const name = requireString(body.name, 'name', MAX.short);
    const role = optionalString(body.role, 'role', MAX.short) || 'responder';
    const author = authorOf(body.author);
    assertOpen(incident);
    if (incident.responders.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      throw httpError(409, `Responder ${name} already added`);
    }
    const updated = store.update('incidents', id, { responders: [...incident.responders, { name, role }] });
    addEvent(store, { incidentId: id, type: 'responder', message: `${name} joined as ${role}`, author });
    return updated;
  }

  function acknowledge(id, body = {}) {
    const incident = getOr404(id);
    const author = authorOf(body.author);
    assertOpen(incident);
    if (incident.acknowledgedAt) throw httpError(409, 'Incident already acknowledged');
    const updated = store.update('incidents', id, { acknowledgedAt: new Date().toISOString() });
    addEvent(store, { incidentId: id, type: 'update', message: `Acknowledged by ${author}`, author });
    return updated;
  }

  function summary(id, now = Date.now()) {
    const inc = getOr404(id);
    const end = inc.resolvedAt ? Date.parse(inc.resolvedAt) : now;
    const updates = store.list('timeline', (e) => e.incidentId === id && e.type === 'update').slice(-3);
    const open = store.list('actions', (a) => a.incidentId === id && a.status === 'open');
    const lines = [
      `[${inc.severity}] ${inc.title}`,
      `Status: ${inc.status}${inc.service ? ` | Service: ${inc.service}` : ''}`,
      `Duration: ${formatDuration(end - Date.parse(inc.createdAt))}${inc.resolvedAt ? ' (resolved)' : ' (ongoing)'}`,
      `Commander: ${inc.commander || 'unassigned'}`,
      `Responders: ${inc.responders.length ? inc.responders.map((r) => `${r.name} (${r.role})`).join(', ') : 'none'}`,
      '',
      'Latest updates:',
      ...(updates.length ? updates.map((e) => `- ${e.createdAt} ${e.author}: ${e.message}`) : ['- none']),
      '',
      'Open actions:',
      ...(open.length ? open.map((a) => `- ${a.title}${a.owner ? ` (owner: ${a.owner})` : ''}${a.dueDate ? ` due ${a.dueDate}` : ''}`) : ['- none']),
    ];
    return { text: lines.join('\n') };
  }

  function stats() {
    const incidents = store.list('incidents');
    const countBy = (keys, field) =>
      Object.fromEntries(keys.map((k) => [k, incidents.filter((i) => i[field] === k).length]));
    return {
      total: incidents.length,
      byStatus: countBy(STATUSES, 'status'),
      bySeverity: countBy(SEVERITIES, 'severity'),
      active: incidents.filter((i) => !INACTIVE.includes(i.status)).length,
      mttrMinutes: meanMinutes(incidents, 'resolvedAt'),
      mttaMinutes: meanMinutes(incidents, 'acknowledgedAt'),
    };
  }

  return { create, list, get: getOr404, update, changeStatus, addResponder, acknowledge, summary, stats };
}

module.exports = { createIncidentService, SEVERITIES, STATUSES };
