#!/usr/bin/env node
'use strict';

/**
 * Local development server with no dependencies. It serves frontend/, proxies
 * /api to the docker compose services, and stands in for API Gateway: the "Dev
 * login" identity from the page becomes the AUTH_MODE=local headers.
 *
 * Local use only. Anyone who can reach it can act as staff, so it listens on
 * 127.0.0.1 and refuses other Host names.
 */
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', 'frontend');
const PORT = Number(process.env.PORT || 18430);
const MENU_URL = process.env.MENU_URL || 'http://127.0.0.1:18433';
const ORDER_URL = process.env.ORDER_URL || 'http://127.0.0.1:18432';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': TYPES['.json'] });
  res.end(JSON.stringify(body));
}

const fail = (res, status, message) => sendJson(res, status, { error: { message } });

/** Turn "staff:Dorji" into the headers the services read in local mode. */
function identityHeaders(value) {
  const match = /^(student|staff):(.+)$/.exec(value || '');
  if (!match) return {};
  const [, role, encoded] = match;
  let name;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    return {};
  }
  // Header values must be plain ASCII, so other characters are written as their code.
  const id = name.trim().toLowerCase().replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, (c) => `u${c.codePointAt(0).toString(16)}`);
  if (!id) return {};
  return {
    'x-test-user': `dev-${role}-${id}`,
    'x-test-email': `${id}@rub.edu.bt`,
    ...(role === 'staff' && { 'x-test-groups': 'staff' }),
  };
}

function proxy(req, res, target) {
  // Only these headers go through, so a caller cannot set x-test-* directly.
  const headers = identityHeaders(req.headers['x-dev-identity']);
  for (const name of ['content-type', 'content-length', 'transfer-encoding', 'accept']) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  const url = new URL(target);
  const upstream = http.request(
    { hostname: url.hostname, port: url.port, method: req.method, path: req.url, headers, timeout: 10_000 },
    (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('timed out')));
  upstream.on('error', (err) => {
    console.error(`proxy ${req.method} ${req.url} failed: ${err.message}`);
    if (res.headersSent) res.destroy();
    else fail(res, 502, 'The local service is not reachable. Is docker compose up?');
  });
  req.pipe(upstream);
}

/** The list of menu photos, which the publish script writes for the real site. */
async function photoList(res) {
  const names = await fs.readdir(path.join(ROOT, 'images')).catch(() => []);
  sendJson(res, 200, { photos: names.filter((n) => n.endsWith('.jpg')).sort() });
}

async function serveFile(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
  let name;
  try {
    name = decodeURIComponent(pathname);
  } catch {
    return fail(res, 400, 'Bad path');
  }
  if (name === '/') name = '/index.html';
  // Locally the page gets the local settings under the production file name.
  if (name === '/config.json') name = '/config.local.json';
  if (name === '/images/index.json') return photoList(res);
  const file = path.join(ROOT, path.normalize(name));
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(ROOT + path.sep) || !type) return fail(res, 404, 'Not found');
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    fail(res, 404, 'Not found');
  }
}

function handle(req, res) {
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  if (host !== '127.0.0.1' && host !== 'localhost') return fail(res, 403, 'Local use only');

  const pathname = req.url.split('?')[0];
  // The same routing as the load balancer: /api/menu* to menu, the rest to order.
  if (pathname.startsWith('/api/menu')) return proxy(req, res, MENU_URL);
  if (pathname.startsWith('/api/')) return proxy(req, res, ORDER_URL);
  return serveFile(req, res, pathname);
}

http.createServer(handle).listen(PORT, '127.0.0.1', () => {
  console.log(`Cafe dev server on http://127.0.0.1:${PORT}`);
});
