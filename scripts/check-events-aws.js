#!/usr/bin/env node
'use strict';

/**
 * Layer 3 checks against the deployed event path. Needs AWS credentials, and:
 *   STUDENT_EMAIL STUDENT_PASSWORD STAFF_EMAIL STAFF_PASSWORD
 *
 *   node scripts/check-events-aws.js live    WebSocket sign-in and status pushes
 *   node scripts/check-events-aws.js stale   a gone connection is removed (410)
 *   node scripts/check-events-aws.js broken  orders still work with the notifier
 *                                            switched off; it is switched back on
 * Every test order is moved to Collected at the end. Tokens are never printed.
 */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const https = require('node:https');
const net = require('node:net');
const { createChecks } = require('./lib/ui-harness');

// Node gives each server address 250 ms to connect before trying the next, which
// is less than one round trip from Bhutan to us-east-1.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const REGION = 'us-east-1';
const TABLE = 'cafe-connections';
const checks = createChecks();
const { check } = checks;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(11, 23);

const aws = (...args) => {
  const out = execFileSync('aws', [...args, '--region', REGION, '--output', 'json'], { encoding: 'utf8' });
  return out.trim() ? JSON.parse(out) : null;
};
const exported = (name) => aws('cloudformation', 'list-exports', '--query', `Exports[?Name=='${name}'].Value | [0]`);
const env = (name) => {
  if (!process.env[name]) throw new Error(`set ${name}`);
  return process.env[name];
};

const URL_BASE = exported('cafe-cloudfront-url');
const WS_URL = exported('cafe-ws-url');
const CLIENT_ID = exported('cafe-user-pool-client-id');

async function signIn(role) {
  const res = await fetch(`https://cognito-idp.${REGION}.amazonaws.com/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' },
    body: JSON.stringify({
      ClientId: CLIENT_ID,
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: env(`${role}_EMAIL`), PASSWORD: env(`${role}_PASSWORD`) },
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${role} sign-in failed: ${data.__type}`);
  const id = data.AuthenticationResult.IdToken;
  const { sub } = JSON.parse(Buffer.from(id.split('.')[1], 'base64url'));
  return { id, access: data.AuthenticationResult.AccessToken, sub };
}

async function api(user, method, path, body) {
  const res = await fetch(`${URL_BASE}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${user.id}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const place = (user) => api(user, 'POST', '/orders', { items: [{ itemId: 'suja', qty: 1 }] });
const move = (staff, orderId, status) => api(staff, 'PATCH', `/orders/${orderId}/status`, { status });

/** The HTTP status of a WebSocket handshake: 101 means accepted. */
function handshake(token) {
  const url = new URL(WS_URL.replace(/^wss:/, 'https:'));
  if (token !== null) url.searchParams.set('token', token);
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      headers: {
        connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13',
        'sec-websocket-key': crypto.randomBytes(16).toString('base64'),
      },
    });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('error', () => reject(new Error('handshake failed')));
    req.setTimeout(20_000, () => req.destroy());
    req.end();
  });
}

function connect(label, user) {
  const socket = new WebSocket(`${WS_URL}?token=${encodeURIComponent(user.id)}`);
  const messages = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    messages.push({ ...message, at: Date.now() });
    console.log(`      ${stamp()} ${label} received ${message.type} ${message.order?.pickupCode} ${message.order?.status}`);
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} did not connect`)), 20_000);
    socket.onopen = () => { clearTimeout(timer); resolve({ socket, messages }); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error(`${label} was refused`)); };
  });
}

async function until(test, timeout = 30_000, every = 100) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > end) return null;
    await sleep(every);
  }
}

const rows = () => aws('dynamodb', 'scan', '--table-name', TABLE, '--consistent-read').Items.map((i) => ({
  connectionId: i.connectionId.S, userId: i.userId.S, role: i.role.S, expiresAt: Number(i.expiresAt.N),
}));
const showRows = (title, list) => {
  console.log(`      ${title}: ${list.length} row(s)`);
  for (const r of list) {
    console.log(`        connectionId=${r.connectionId} userId=${r.userId.slice(0, 8)}… role=${r.role} expiresAt=${r.expiresAt} (in ${Math.round(r.expiresAt - Date.now() / 1000)} s)`);
  }
};

async function pushed(conn, orderId, type, status, since, timeout) {
  return until(() => conn.messages.find((m) => m.type === type && m.order.orderId === orderId
    && m.order.status === status && m.at >= since), timeout, 20);
}

async function live(student, staff) {
  console.log('== Tokens that must be refused');
  const [head, payload, signature] = student.id.split('.');
  const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  for (const [label, token] of [
    ['no token', null],
    ['not a token', 'not-a-token'],
    ['ID token with an altered signature', `${head}.${payload}.${flipped}`],
    ['access token instead of ID token', student.access],
  ]) {
    const status = await handshake(token);
    check(`${label} is rejected`, status === 401 || status === 403, `HTTP ${status}`);
  }

  console.log('== Valid ID tokens connect');
  const s = await connect('student', student);
  check('student connects with a valid ID token', true);
  const t = await connect('staff', staff);
  check('staff connects with a valid ID token', true);
  const open = await until(() => { const r = rows(); return r.length >= 2 && r; }, 15_000, 1000) || rows();
  showRows('cafe-connections', open);
  const mine = open.find((r) => r.userId === student.sub);
  check('a student row is saved with role student', mine?.role === 'student');
  check('a staff row is saved with role staff', open.some((r) => r.userId === staff.sub && r.role === 'staff'));
  check('rows expire in about 2 hours', Math.abs(mine.expiresAt - Date.now() / 1000 - 7200) < 120);

  console.log('== Order and status pushes (timed from sending the request)');
  let since = Date.now();
  const order = await place(student);
  check('student places an order', order.status === 201, `${order.status} ${order.data?.pickupCode}`);
  const { orderId } = order.data;
  let got = await pushed(t, orderId, 'order.created', 'Placed', since);
  check('staff receive order.created', Boolean(got), got ? `${got.at - since} ms` : 'nothing in 30 s');
  for (const status of ['Preparing', 'Ready']) {
    await sleep(1500);
    since = Date.now();
    const res = await move(staff, orderId, status);
    check(`staff move the order to ${status}`, res.status === 200, `${res.status}`);
    got = await pushed(s, orderId, 'order.status', status, since);
    check(`student receives ${status} within 3 s`, Boolean(got) && got.at - since <= 3000, got ? `${got.at - since} ms` : 'nothing in 30 s');
    const board = await pushed(t, orderId, 'order.status', status, since, 5000);
    check(`staff receive ${status}`, Boolean(board));
  }
  check('the student is not sent order.created', s.messages.every((m) => m.type === 'order.status'));
  console.log('      last message the student received:');
  console.log(`      ${JSON.stringify({ ...s.messages.at(-1), at: undefined })}`);
  await move(staff, orderId, 'Collected');
  await sleep(2000);

  console.log('== Disconnect');
  s.socket.close();
  t.socket.close();
  const left = await until(() => { const r = rows(); return r.length === 0 && 'none'; }, 30_000, 1000);
  showRows('cafe-connections after closing', rows());
  check('disconnect removes the rows', left === 'none');
}

async function stale(student, staff) {
  console.log('== Make a stale row: connect, close, then put the row back');
  const before = new Set(rows().map((r) => r.connectionId));
  const conn = await connect('student', student);
  const row = await until(() => rows().find((r) => !before.has(r.connectionId)), 15_000, 1000);
  conn.socket.close();
  await until(() => !rows().some((r) => r.connectionId === row.connectionId), 30_000, 1000);
  aws('dynamodb', 'put-item', '--table-name', TABLE, '--item', JSON.stringify({
    connectionId: { S: row.connectionId }, userId: { S: row.userId }, role: { S: row.role }, expiresAt: { N: String(row.expiresAt) },
  }));
  showRows('stale row written', rows());
  check('the closed connection is back in the table', rows().some((r) => r.connectionId === row.connectionId));

  console.log('== A status change makes the notifier try it');
  const order = await place(student);
  const { orderId } = order.data;
  await move(staff, orderId, 'Preparing');
  const gone = await until(() => !rows().some((r) => r.connectionId === row.connectionId), 45_000, 1000);
  showRows('after the notifier ran', rows());
  check('the notifier deleted the gone connection', Boolean(gone));
  const logged = await until(() => aws('logs', 'filter-log-events', '--log-group-name', '/aws/lambda/cafe-notifier',
    '--filter-pattern', `"removed gone connection" "${row.connectionId}"`, '--query', 'events[0].message'), 60_000, 3000);
  if (logged) console.log(`      ${logged.trim()}`);
  check('the notifier logged the removal', Boolean(logged));
  for (const status of ['Ready', 'Collected']) await move(staff, orderId, status);
}

async function broken(student, staff) {
  const mapping = aws('lambda', 'list-event-source-mappings', '--function-name', 'cafe-notifier').EventSourceMappings[0].UUID;
  const state = () => aws('lambda', 'get-event-source-mapping', '--uuid', mapping).State;
  const setEnabled = async (on) => {
    await until(() => ['Enabled', 'Disabled'].includes(state()), 90_000, 3000);
    aws('lambda', 'update-event-source-mapping', '--uuid', mapping, on ? '--enabled' : '--no-enabled');
    return until(() => state() === (on ? 'Enabled' : 'Disabled'), 120_000, 3000);
  };
  const queueUrl = aws('sqs', 'get-queue-url', '--queue-name', 'cafe-notify.fifo').QueueUrl;
  const queued = () => Number(aws('sqs', 'get-queue-attributes', '--queue-url', queueUrl, '--attribute-names',
    'ApproximateNumberOfMessages').Attributes.ApproximateNumberOfMessages);

  const s = await connect('student', student);
  const t = await connect('staff', staff);
  let orderId;
  try {
    console.log('== Break the notify path: switch off the notifier\'s queue trigger');
    check('the trigger is Disabled', Boolean(await setEnabled(false)), state());
    // Lambda can report Disabled while its pollers are still delivering, so probe
    // with throwaway orders until one is not pushed.
    const began = Date.now();
    let quiet = false;
    for (let attempt = 0; attempt < 10 && !quiet; attempt += 1) {
      const from = Date.now();
      const probe = await place(student);
      quiet = !(await pushed(t, probe.data.orderId, 'order.created', 'Placed', from, 20_000));
      for (const status of ['Preparing', 'Ready', 'Collected']) await move(staff, probe.data.orderId, status);
    }
    check('delivery has really stopped', quiet, `${Math.round((Date.now() - began) / 1000)} s after Disabled`);
    const since = Date.now();
    const order = await place(student);
    check('order-service still returns 201', order.status === 201, `${order.status} ${order.data?.pickupCode}`);
    orderId = order.data.orderId;
    const res = await move(staff, orderId, 'Preparing');
    check('staff can still change the status', res.status === 200, `${res.status}`);
    const waiting = await until(() => queued() >= 2 && queued(), 60_000, 3000);
    check('the changes wait in the queue', Boolean(waiting), `${waiting} message(s)`);
    await sleep(8000);
    const seen = () => [...s.messages, ...t.messages].filter((m) => m.order.orderId === orderId);
    check('nothing about this order is pushed while it is off', seen().length === 0, `${seen().length} message(s)`);
    const peek = aws('sqs', 'receive-message', '--queue-url', queueUrl, '--max-number-of-messages', '1',
      '--visibility-timeout', '0', '--attribute-names', 'All');
    const [message] = peek?.Messages ?? [];
    if (message) {
      console.log(`      group id ${message.Attributes.MessageGroupId}, deduplication id ${message.Attributes.MessageDeduplicationId}`);
      console.log(`      body as EventBridge Pipes sent it:\n${JSON.stringify(JSON.parse(message.Body))}`);
    }
    check('a queued message can be inspected', Boolean(message));

    console.log('== Restore');
    check('still nothing just before restoring', seen().length === 0, `${seen().length} message(s)`);
    const restored = Date.now();
    check('the trigger is Enabled again', Boolean(await setEnabled(true)), state());
    const got = await pushed(s, orderId, 'order.status', 'Preparing', restored, 240_000);
    check('the held status change is delivered after recovery', Boolean(got), got ? `${Math.round((got.at - restored) / 1000)} s after re-enabling began` : 'nothing');
    check('the queue is empty again', Boolean(await until(() => queued() === 0, 60_000, 3000)));
  } finally {
    // Never leave the trigger switched off.
    if (state() !== 'Enabled') await setEnabled(true);
    console.log(`      trigger state at exit: ${state()}`);
    if (orderId) for (const status of ['Preparing', 'Ready', 'Collected']) await move(staff, orderId, status);
    s.socket.close();
    t.socket.close();
  }
}

async function run() {
  const mode = { live, stale, broken }[process.argv[2]];
  if (!mode) throw new Error('use: live, stale or broken');
  console.log(`Layer 3 check "${process.argv[2]}" at ${new Date().toISOString()}`);
  console.log(`API ${URL_BASE}\nWebSocket ${WS_URL}`);
  const [student, staff] = [await signIn('STUDENT'), await signIn('STAFF')];
  await mode(student, staff);
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => process.exit(checks.summary() ? 0 : 1));
