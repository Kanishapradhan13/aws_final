'use strict';

const { HttpError } = require('./errors');

/**
 * Cognito puts `cognito:groups` in the token as an array. A comma or space
 * separated string, optionally in brackets, is accepted too.
 */
function parseGroups(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== 'string') return [];
  return value.replace(/^\[|\]$/g, '').split(/[\s,]+/).filter(Boolean);
}

/**
 * Decode a JWT payload WITHOUT verifying the signature. This is only safe
 * because API Gateway has already verified the token before the request
 * reaches the service.
 */
function decodePayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Malformed token');
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'Malformed token');
  }
}

function userFromToken(req) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  if (!match) throw new HttpError(401, 'Missing bearer token');
  const claims = decodePayload(match[1]);
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
    throw new HttpError(401, 'Token has no subject');
  }
  return { sub: claims.sub, email: claims.email, groups: parseGroups(claims['cognito:groups']) };
}

/** Local development only: take the identity from plain headers. */
function userFromTestHeaders(req) {
  const sub = req.get('x-test-user');
  if (!sub) throw new HttpError(401, 'Missing x-test-user header');
  return { sub, email: req.get('x-test-email'), groups: parseGroups(req.get('x-test-groups')) };
}

/** Middleware that sets req.user or fails with 401. */
function authenticate({ authMode }) {
  const readUser = authMode === 'local' ? userFromTestHeaders : userFromToken;
  return (req, res, next) => {
    req.user = readUser(req);
    next();
  };
}

/** Middleware that allows only members of the staff group. */
function requireStaff({ staffGroup }) {
  return (req, res, next) => {
    if (!req.user.groups.includes(staffGroup)) throw new HttpError(403, 'Staff only');
    next();
  };
}

module.exports = { authenticate, requireStaff, parseGroups };
