'use strict';

const CODES = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  500: 'internal_error',
};

/** An error that maps directly to an HTTP response. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendError(res, status, message) {
  res.status(status).json({ error: { code: CODES[status] || 'error', message } });
}

function notFoundHandler(req, res) {
  sendError(res, 404, 'Route not found');
}

/** Turn thrown errors into JSON. Unexpected errors are logged and hidden from the caller. */
function errorHandler(logger) {
  // Express recognises an error handler by its four arguments.
  return (err, req, res, _next) => {
    if (err instanceof HttpError) return sendError(res, err.status, err.message);
    // Errors raised by the JSON body parser carry a 4xx status.
    if (err.status === 413) return sendError(res, 413, 'Request body is too large');
    if (err.status >= 400 && err.status < 500) return sendError(res, 400, 'Invalid request body');
    logger.error('unhandled error', { error: err.name, detail: err.message, stack: err.stack });
    return sendError(res, 500, 'Something went wrong');
  };
}

module.exports = { HttpError, notFoundHandler, errorHandler };
