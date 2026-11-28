'use strict';

const { HttpError } = require('./errors');

const MAX_NAME = 80;
const MAX_PRICE = 10000;

/**
 * Validate a menu item body. name and priceNu are required. available and
 * photoKey are optional and returned only when sent. Other fields are ignored.
 */
function parseMenuItem(body) {
  const { name, priceNu, available, photoKey } = body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME) {
    throw new HttpError(400, `name is required, up to ${MAX_NAME} characters`);
  }
  // Prices are whole ngultrum.
  if (!Number.isInteger(priceNu) || priceNu < 1 || priceNu > MAX_PRICE) {
    throw new HttpError(400, `priceNu must be a whole number from 1 to ${MAX_PRICE}`);
  }
  if (available !== undefined && typeof available !== 'boolean') {
    throw new HttpError(400, 'available must be true or false');
  }
  if (photoKey !== undefined && (typeof photoKey !== 'string' || !photoKey || photoKey.length > 200)) {
    throw new HttpError(400, 'photoKey must be a non-empty string');
  }
  return {
    name: name.trim(),
    priceNu,
    ...(available !== undefined && { available }),
    ...(photoKey !== undefined && { photoKey }),
  };
}

module.exports = { parseMenuItem, MAX_NAME, MAX_PRICE };
