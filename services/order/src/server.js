'use strict';

const os = require('node:os');
const { createApp } = require('./app');
const { loadConfig } = require('./config');
const { createDb } = require('./db');
const { createLogger } = require('./logger');
const { applyTimeouts, isWritable } = require('./runtime');
const { name } = require('../package.json');

const config = loadConfig();
const logger = createLogger(name);
const app = createApp({ config, db: createDb(config), logger });

const server = app.listen(config.port, (err) => {
  if (err) {
    logger.error('failed to start', { detail: err.message });
    process.exit(1);
  }
  logger.info('listening', {
    port: config.port,
    authMode: config.authMode,
    keepAliveTimeoutMs: server.keepAliveTimeout,
    headersTimeoutMs: server.headersTimeout,
    // In ECS the root filesystem is read only and only /tmp can be written.
    tmpWritable: isWritable(os.tmpdir()),
    homeWritable: isWritable(os.homedir()),
  });
});
applyTimeouts(server);

// ECS and docker stop send SIGTERM: finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('shutting down', { signal });
    server.close(() => process.exit(0));
  });
}
