'use strict';
// Module-agnostic validation helpers. All throw httpError(400) which the central
// JSON error handler (server/app.js) turns into {error}. Check order on writes:
// 404 (load) -> 400 (validate body) -> 409 (state rule).

const MAX = { title: 200, short: 100, long: 5000, doc: 10000 };

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function checkMax(value, field, max) {
  if (max && value.length > max) throw httpError(400, `${field} must be at most ${max} characters`);
  return value;
}

// Required non-blank string, trimmed.
function requireString(value, field, max) {
  if (typeof value !== 'string' || !value.trim()) throw httpError(400, `${field} is required`);
  return checkMax(value.trim(), field, max);
}

// Optional string: undefined/null -> fallback; non-string -> 400; trimmed; max length.
function optionalString(value, field, max, fallback = '') {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw httpError(400, `${field} must be a string`);
  return checkMax(value.trim(), field, max);
}

function requireEnum(value, allowed, field) {
  if (!allowed.includes(value)) throw httpError(400, `${field} must be one of ${allowed.join(', ')}`);
  return value;
}

// Event author: optional string (<=100), blank -> "system".
function authorOf(value) {
  return optionalString(value, 'author', MAX.short) || 'system';
}

// dueDate: undefined -> undefined (leave unchanged); null/"" -> null (clear); else parsable date string.
function parseDueDate(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw httpError(400, 'dueDate must be a valid date');
  }
  return value;
}

module.exports = { MAX, httpError, requireString, optionalString, requireEnum, authorOf, parseDueDate };
