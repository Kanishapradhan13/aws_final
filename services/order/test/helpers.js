'use strict';

const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

const silentLogger = { info() {}, warn() {}, error() {} };

const MENU = {
  'ema-datshi': { itemId: 'ema-datshi', name: 'Ema Datshi', priceNu: 80, available: true },
  suja: { itemId: 'suja', name: 'Suja', priceNu: 25, available: true },
  'sold-out': { itemId: 'sold-out', name: 'Phaksha Paa', priceNu: 120, available: false },
};

/**
 * A mocked DynamoDB document client. It records every command and answers by
 * command type. `openOrders` is what the open order query returns.
 */
function fakeDb({ openOrders = [], counter = 47, overrides = {} } = {}) {
  const calls = [];
  const handlers = {
    GetCommand: (input) => ({ Item: MENU[input.Key.itemId] }),
    QueryCommand: () => ({ Items: openOrders }),
    UpdateCommand: () => ({ Attributes: { count: counter } }),
    PutCommand: () => ({}),
    ...overrides,
  };
  return {
    calls,
    send: jest.fn(async (command) => {
      const type = command.constructor.name;
      calls.push({ type, input: command.input });
      return handlers[type](command.input);
    }),
    /** Calls of one type, optionally limited to one table. */
    of(type, table) {
      return calls.filter((c) => c.type === type && (!table || c.input.TableName === table));
    },
  };
}

function buildApp({ db = fakeDb(), env = { AUTH_MODE: 'local' }, now } = {}) {
  return createApp({ config: loadConfig(env), db, logger: silentLogger, now });
}

const student = { 'x-test-user': 'student-1', 'x-test-email': 's1@cst.edu.bt' };
const staff = { 'x-test-user': 'staff-1', 'x-test-groups': 'staff' };

/** An unsigned token with the given claims, as the service sees it after API Gateway. */
function token(claims) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

module.exports = { fakeDb, buildApp, student, staff, token, silentLogger };
