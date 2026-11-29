'use strict';

const express = require('express');
const { authenticate, requireStaff } = require('./auth');
const { errorHandler, notFoundHandler } = require('./errors');
const { requestLogger } = require('./logger');
const { createImageStore, parseUploadRequest } = require('./images');
const { createMenuStore } = require('./menu');
const { parseMenuItem } = require('./validation');

/** Build the Express app. Dependencies are passed in so tests can fake them. */
function createApp({ config, db, logger, images = createImageStore(config) }) {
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
    const { itemId } = req.params;
    res.json({ item: await menu.update(itemId, parseMenuItem(req.body, itemId)) });
  });

  app.post('/api/menu/:itemId/image-upload', staff, json, async (req, res) => {
    const { contentType } = parseUploadRequest(req.body);
    const { itemId } = await menu.get(req.params.itemId);
    res.json(await images.createUpload(itemId, contentType));
  });

  app.delete('/api/menu/:itemId', staff, async (req, res) => {
    const { itemId } = req.params;
    await menu.remove(itemId);
    // Best effort: the item is gone either way, so a left over photo is only logged.
    await images.remove(itemId).catch((err) => {
      logger.warn('photo not deleted', { itemId, error: err.name, detail: err.message });
    });
    res.status(204).end();
  });

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };
