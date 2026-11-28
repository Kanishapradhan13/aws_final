'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** The load balancer closes an idle connection after this long (infra/alb.yaml). */
const ALB_IDLE_TIMEOUT_MS = 60_000;

/**
 * Keep idle connections open for longer than the load balancer does. Node's
 * default is 5 seconds, so it could close a connection just as the load balancer
 * reused it, which the caller saw as a 502. The headers timeout must be longer
 * than the keep alive timeout.
 */
function applyTimeouts(server) {
  server.keepAliveTimeout = ALB_IDLE_TIMEOUT_MS + 5_000;
  server.headersTimeout = ALB_IDLE_TIMEOUT_MS + 6_000;
  return server;
}

/** True when a file can be created in the directory. Used for a start up log line. */
function isWritable(directory) {
  const probe = path.join(directory, `.write-probe-${process.pid}`);
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

module.exports = { ALB_IDLE_TIMEOUT_MS, applyTimeouts, isWritable };
