'use strict';

const express = require('express');
const { authenticate, requireStaff } = require('./auth');
const { errorHandler, notFoundHandler } = require('./errors');
const { requestLogger } = require('./logger');
const { createOrderStore } = require('./orders');
const { parseOrderItems } = require('./validation');

/** Build the Express app. Dependencies are passed in so tests can fake them. */
function createApp({ config, db, logger, now }) {
  const app = express();
  const orders = createOrderStore({ db, tables: config.tables, now });
  const signedIn = authenticate(config);
  // Auth runs before the body is parsed, so callers without access learn nothing else.
  const staff = [signedIn, requireStaff(config)];
  const json = express.json({ limit: '16kb' });

  app.disable('x-powered-by');
  app.use(requestLogger(logger));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.post('/api/orders', signedIn, json, async (req, res) => {
    const order = await orders.create(req.user, parseOrderItems(req.body));
    res.status(201).json({ orderId: order.orderId, pickupCode: order.pickupCode });
  });

  app.get('/api/orders/mine', signedIn, async (req, res) => {
    res.json({ orders: await orders.listForStudent(req.user.sub) });
  });

  app.get('/api/orders', staff, async (req, res) => {
    res.json({ orders: await orders.listToday() });
  });

  app.patch('/api/orders/:orderId/status', staff, json, async (req, res) => {
    res.json({ order: await orders.updateStatus(req.params.orderId, req.body?.status) });
  });

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };
