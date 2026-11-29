'use strict';

const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');

const silentLogger = { info() {}, warn() {}, error() {} };

/** A mocked DynamoDB document client that records commands and answers by type. */
function fakeDb(overrides = {}) {
  const calls = [];
  const handlers = {
    ScanCommand: () => ({ Items: [] }),
    GetCommand: (input) => ({ Item: { itemId: input.Key.itemId, name: 'Suja', priceNu: 20 } }),
    PutCommand: () => ({}),
    UpdateCommand: (input) => ({ Attributes: { itemId: input.Key.itemId } }),
    DeleteCommand: () => ({}),
    ...overrides,
  };
  return {
    calls,
    send: jest.fn(async (command) => {
      const type = command.constructor.name;
      calls.push({ type, input: command.input });
      return handlers[type](command.input);
    }),
  };
}

function buildApp({ db = fakeDb(), env = { AUTH_MODE: 'local' }, images, logger = silentLogger } = {}) {
  return createApp({ config: loadConfig(env), db, logger, images });
}

const student = { 'x-test-user': 'student-1' };
const staff = { 'x-test-user': 'staff-1', 'x-test-groups': 'staff' };

/** An unsigned token with the given claims, as the service sees it after API Gateway. */
function token(claims) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

module.exports = { fakeDb, buildApp, student, staff, token };
