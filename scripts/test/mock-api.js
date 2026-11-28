'use strict';

/** A pretend Cognito and cafe API for testing scripts/smoke.sh. */
const http = require('node:http');

let menuReads = 0;
const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http.createServer((req, res) => {
  let data = '';
  req.on('data', (chunk) => { data += chunk; });
  req.on('end', () => {
    if (req.url === '/cognito') {
      const { AuthParameters: auth } = JSON.parse(data);
      if (auth.PASSWORD !== 'Correct-Horse-1') return send(res, 400, { message: 'Incorrect username or password.' });
      return send(res, 200, { AuthenticationResult: { IdToken: auth.USERNAME.startsWith('staff') ? 'staff' : 'student' } });
    }
    const who = (req.headers.authorization || '').replace('Bearer ', '');
    if (!who) return send(res, 401, { message: 'Unauthorized' });
    if (req.url === '/api/menu') {
      menuReads += 1;
      // MOCK_LIMIT=0 turns throttling off, to prove the check can fail.
      const limit = Number(process.env.MOCK_LIMIT ?? 20);
      if (limit && menuReads > limit) return send(res, 429, { message: 'Too Many Requests' });
      return send(res, 200, { items: [{ itemId: 'suja', available: true }] });
    }
    if (req.method === 'POST') return send(res, 201, { orderId: 'o1', pickupCode: 'A-001' });
    return who === 'staff' ? send(res, 200, {}) : send(res, 403, {});
  });
}).listen(Number(process.env.PORT), '127.0.0.1', () => console.log('ready'));
