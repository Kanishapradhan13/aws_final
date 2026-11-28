'use strict';

const express = require('express');
const { authenticate, requireStaff } = require('./auth');
const { errorHandler, notFoundHandler } = require('./errors');
const { requestLogger } = require('./logger');
const { createMenuStore } = require('./menu');
const { parseMenuItem } = require('./validation');

/** Build the Express app. Dependencies are passed in so tests can fake them. */
function createApp({ config, db, logger }) {
  const app = express();
  const menu = createMenuStore({ db, tables: config.tables });
  const signedIn = authenticate(config);
  // Auth runs before the body is parsed, so callers without access learn nothing else.
  const staff = [signedIn, requireStaff(config)];
  const json = express.json({ limit: '16kb' });

  app.disable('x-powered-by');
  app.use(requestLogger(logger));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/menu', signedIn, async (req, res) => {
    res.json({ items: await menu.list() });
  });

  app.post('/api/menu', staff, json, async (req, res) => {
    res.status(201).json({ item: await menu.create(parseMenuItem(req.body)) });
  });

  app.put('/api/menu/:itemId', staff, json, async (req, res) => {
    res.json({ item: await menu.update(req.params.itemId, parseMenuItem(req.body)) });
  });

  app.delete('/api/menu/:itemId', staff, async (req, res) => {
    await menu.remove(req.params.itemId);
    res.status(204).end();
  });

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };
