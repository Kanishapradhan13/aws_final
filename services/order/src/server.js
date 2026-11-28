'use strict';

const { createApp } = require('./app');
const { loadConfig } = require('./config');
const { createDb } = require('./db');
const { createLogger } = require('./logger');
const { name } = require('../package.json');

const config = loadConfig();
const logger = createLogger(name);
const app = createApp({ config, db: createDb(config), logger });

const server = app.listen(config.port, (err) => {
  if (err) {
    logger.error('failed to start', { detail: err.message });
    process.exit(1);
  }
  logger.info('listening', { port: config.port, authMode: config.authMode });
});

// ECS and docker stop send SIGTERM: finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('shutting down', { signal });
    server.close(() => process.exit(0));
  });
}
