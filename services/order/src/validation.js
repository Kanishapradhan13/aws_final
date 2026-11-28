'use strict';

const { HttpError } = require('./errors');

const MAX_LINES = 20;
const MAX_QTY = 20;

/**
 * Validate the body of POST /orders and return [{ itemId, qty }] with repeated
 * items merged. Every other field, including any price, is ignored.
 */
function parseOrderItems(body) {
  const items = body?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) {
    throw new HttpError(400, `items must be a list of 1 to ${MAX_LINES} entries`);
  }
  const quantities = new Map();
  for (const entry of items) {
    const { itemId, qty } = entry ?? {};
    if (typeof itemId !== 'string' || !itemId || itemId.length > 100) {
      throw new HttpError(400, 'each item needs an itemId');
    }
    if (!Number.isInteger(qty) || qty < 1) {
      throw new HttpError(400, 'qty must be a whole number of at least 1');
    }
    const total = (quantities.get(itemId) || 0) + qty;
    if (total > MAX_QTY) throw new HttpError(400, `qty per item cannot exceed ${MAX_QTY}`);
    quantities.set(itemId, total);
  }
  return [...quantities].map(([itemId, qty]) => ({ itemId, qty }));
}

module.exports = { parseOrderItems, MAX_LINES, MAX_QTY };
