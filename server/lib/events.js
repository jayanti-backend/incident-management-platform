'use strict';

const EVENT_TYPES = ['created', 'status_change', 'update', 'responder', 'action', 'postmortem'];

function addEvent(store, { incidentId, type, message, author } = {}) {
  return store.insert('timeline', {
    incidentId,
    type,
    message: message == null ? '' : String(message),
    author: author || 'system',
  });
}

module.exports = { addEvent, EVENT_TYPES };
