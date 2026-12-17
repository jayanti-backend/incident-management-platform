'use strict';
const express = require('express');
const { createIncidentService } = require('./service');

module.exports = (store) => {
  const router = express.Router();
  const svc = createIncidentService(store);

  router.get('/stats', (req, res) => res.json(svc.stats()));

  router.post('/incidents', (req, res) => res.status(201).json(svc.create(req.body)));
  router.get('/incidents', (req, res) => {
    const { items, total } = svc.list(req.query);
    res.set('X-Total-Count', String(total)).json(items);
  });
  router.get('/incidents/:id', (req, res) => res.json(svc.get(req.params.id)));
  router.patch('/incidents/:id', (req, res) => res.json(svc.update(req.params.id, req.body)));
  router.post('/incidents/:id/status', (req, res) => res.json(svc.changeStatus(req.params.id, req.body)));
  router.post('/incidents/:id/responders', (req, res) =>
    res.status(201).json(svc.addResponder(req.params.id, req.body)));
  router.post('/incidents/:id/acknowledge', (req, res) => res.json(svc.acknowledge(req.params.id, req.body)));
  router.get('/incidents/:id/summary', (req, res) => res.json(svc.summary(req.params.id)));

  return router;
};
