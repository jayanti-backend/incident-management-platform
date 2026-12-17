'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COLLECTIONS = ['incidents', 'timeline', 'actions', 'postmortems'];
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function emptyData() {
  return Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
}

// Deep copy for JSON-shaped data. Much cheaper than structuredClone for plain objects,
// and drops prototype-pollution keys (__proto__/constructor/prototype) at every level.
function clone(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = clone(v[i]);
    return out;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return structuredClone(v);
  const out = {};
  for (const k of Object.keys(v)) {
    if (!FORBIDDEN_KEYS.has(k)) out[k] = clone(v[k]);
  }
  return out;
}

/**
 * createStore({ file, persistDelayMs })
 * - In-memory collections; every read/write returns copies.
 * - With `file`, writes are debounced (default 100ms) into one atomic write (tmp + rename).
 *   Call flush() to write synchronously (index.js does this on shutdown).
 */
function createStore({ file, persistDelayMs = 100 } = {}) {
  let data = emptyData();
  let timer = null;
  let dirty = false;

  if (file && fs.existsSync(file)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const c of COLLECTIONS) data[c] = Array.isArray(loaded[c]) ? clone(loaded[c]) : [];
    } catch (err) {
      throw new Error(`Failed to load DATA_FILE ${file}: ${err.message}`);
    }
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!file || !dirty) return;
    dirty = false;
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }

  function schedulePersist() {
    if (!file) return;
    dirty = true;
    if (persistDelayMs <= 0) return flush();
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        flush();
      } catch (err) {
        dirty = true;
        console.error('store persist failed:', err.message);
      }
    }, persistDelayMs);
    timer.unref?.();
  }

  function col(name) {
    if (!COLLECTIONS.includes(name)) throw new Error(`Unknown collection: ${name}`);
    return data[name];
  }

  return {
    list(name, pred) {
      const items = col(name);
      if (!pred) return clone(items);
      const out = [];
      for (const item of items) if (pred(item)) out.push(clone(item));
      return out;
    },
    get(name, id) {
      const item = col(name).find((x) => x.id === id);
      return item ? clone(item) : null;
    },
    insert(name, obj) {
      const now = new Date().toISOString();
      const item = { ...clone(obj || {}), id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      col(name).push(item);
      schedulePersist();
      return clone(item);
    },
    update(name, id, patch) {
      const items = col(name);
      const idx = items.findIndex((x) => x.id === id);
      if (idx === -1) return null;
      const { id: _i, createdAt: _c, ...rest } = clone(patch || {});
      items[idx] = { ...items[idx], ...rest, updatedAt: new Date().toISOString() };
      schedulePersist();
      return clone(items[idx]);
    },
    counts() {
      return Object.fromEntries(COLLECTIONS.map((c) => [c, data[c].length]));
    },
    flush,
  };
}

module.exports = { createStore, COLLECTIONS };
