'use strict';

/** Structured logger: one JSON object per line on stdout. */
function createLogger(service, write = (line) => process.stdout.write(`${line}\n`)) {
  const log = (level) => (message, fields = {}) =>
    write(JSON.stringify({ time: new Date().toISOString(), level, service, message, ...fields }));
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

/** Log one line per request. Headers and bodies are left out so tokens never reach the logs. */
function requestLogger(logger) {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path === '/health') return;
      logger.info('request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Number(process.hrtime.bigint() - started) / 1e6,
        userId: req.user?.sub,
      });
    });
    next();
  };
}

module.exports = { createLogger, requestLogger };
