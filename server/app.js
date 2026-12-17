'use strict';
const path = require('node:path');
const express = require('express');

const MODULES = ['incidents', 'timeline', 'actions', 'postmortem'];

function createApp({ store }) {
  if (!store) throw new Error('createApp requires a store');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime(), counts: store.counts() });
  });

  for (const m of MODULES) {
    app.use('/api', require(path.join('..', 'modules', m, 'routes'))(store));
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
  });

  app.use(express.static(path.join(__dirname, '..', 'public')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message || 'Internal Server Error';
    if (err.type === 'entity.parse.failed') {
      status = 400;
      message = 'Malformed JSON body';
    }
    if (status >= 500) {
      console.error(err);
      if (process.env.NODE_ENV === 'production') message = 'Internal Server Error';
    }
    res.status(status).json({ error: message });
  });

  return app;
}

module.exports = { createApp };
