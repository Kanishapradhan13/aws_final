'use strict';

const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { ALB_IDLE_TIMEOUT_MS, applyTimeouts, isWritable } = require('../src/runtime');

test('idle connections outlive the load balancer idle timeout', () => {
  const server = applyTimeouts(http.createServer());
  expect(ALB_IDLE_TIMEOUT_MS).toBe(60000);
  expect(server.keepAliveTimeout).toBeGreaterThan(ALB_IDLE_TIMEOUT_MS);
  expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
});

test('reports whether a directory can be written', () => {
  expect(isWritable(os.tmpdir())).toBe(true);
  expect(isWritable(path.join(os.tmpdir(), 'does-not-exist'))).toBe(false);
});
