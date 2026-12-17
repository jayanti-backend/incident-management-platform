'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COLLECTIONS = ['incidents', 'timeline', 'actions', 'postmortems'];

function emptyData() {
  return Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
}

function createStore({ file } = {}) {
  let data = emptyData();

  if (file && fs.existsSync(file)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const c of COLLECTIONS) data[c] = Array.isArray(loaded[c]) ? loaded[c] : [];
    } catch (err) {
      throw new Error(`Failed to load DATA_FILE ${file}: ${err.message}`);
    }
  }

  function persist() {
    if (!file) return;
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }

  function col(name) {
    if (!COLLECTIONS.includes(name)) throw new Error(`Unknown collection: ${name}`);
    return data[name];
  }

  return {
    list(name, pred) {
      const items = col(name);
      return structuredClone(pred ? items.filter(pred) : items);
    },
    get(name, id) {
      const item = col(name).find((x) => x.id === id);
      return item ? structuredClone(item) : null;
    },
    insert(name, obj) {
      const now = new Date().toISOString();
      const item = { ...structuredClone(obj), id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      col(name).push(item);
      persist();
      return structuredClone(item);
    },
    update(name, id, patch) {
      const items = col(name);
      const idx = items.findIndex((x) => x.id === id);
      if (idx === -1) return null;
      const { id: _i, createdAt: _c, ...rest } = structuredClone(patch || {});
      items[idx] = { ...items[idx], ...rest, updatedAt: new Date().toISOString() };
      persist();
      return structuredClone(items[idx]);
    },
    counts() {
      return Object.fromEntries(COLLECTIONS.map((c) => [c, data[c].length]));
    },
  };
}

module.exports = { createStore, COLLECTIONS };
