'use strict';
const path = require('node:path');
const express = require('express');

const MODULES = ['incidents', 'timeline', 'actions', 'postmortem'];
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // 'unsafe-inline' for styles only: public/app.js sets style="" attributes on a few elements.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
}

// Zero-dep fixed-window limiter, per IP, for non-GET /api requests.
function rateLimiter({ max = Number(process.env.RATE_LIMIT_MAX) || 120, windowMs = 60_000 } = {}) {
  const hits = new Map();
  let windowStart = Date.now();
  return function limit(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const now = Date.now();
    if (now - windowStart >= windowMs) {
      hits.clear(); // bounded memory: map never outlives one window
      windowStart = now;
    }
    const key = req.ip || 'unknown';
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - n)));
    if (n > max) {
      res.set('Retry-After', String(Math.ceil((windowStart + windowMs - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests, slow down' });
    }
    next();
  };
}

function createApp({ store, rateLimit } = {}) {
  if (!store) throw new Error('createApp requires a store');
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);

  app.use(securityHeaders);
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', rateLimiter(rateLimit));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime(), counts: store.counts() });
  });

  for (const m of MODULES) {
    app.use('/api', require(path.join('..', 'modules', m, 'routes'))(store));
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Not found: ${req.method} ${req.path.slice(0, 200)}` });
  });

  app.use(
    express.static(PUBLIC_DIR, {
      etag: true,
      maxAge: '5m',
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = Number(err.status || err.statusCode) || 500;
    let message = err.message || 'Error';
    if (err.type === 'entity.parse.failed') {
      status = 400;
      message = 'Malformed JSON body';
    } else if (err.type === 'entity.too.large') {
      message = 'Request body too large (max 100kb)';
    }
    if (status < 400 || status > 599) status = 500;
    if (status >= 500) {
      console.error(`[${req.method} ${req.originalUrl}]`, err);
      message = 'Internal Server Error'; // never leak internals to clients
    }
    res.status(status).json({ error: message });
  });

  return app;
}

module.exports = { createApp };
