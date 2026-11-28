#!/usr/bin/env node
'use strict';

/**
 * Load test of the deployed app through CloudFront. Needs AWS credentials and
 * LOAD_PASSWORD (a throwaway password for the test users) for setup and run.
 *
 *   node scripts/loadtest.js setup     create USERS students and 3 staff
 *   node scripts/loadtest.js run       run the load and sample the ECS task counts
 *   node scripts/loadtest.js watch     sample until both services are back at 1 task
 *   node scripts/loadtest.js cleanup   delete the load test users
 *
 * Settings (environment): USERS 100, DURATION 300 s, RAMP 30 s, THINK_MIN 3 s,
 * THINK_MAX 7 s, ORDER_CHANCE 0.3, ACCOUNTS (virtual users may share accounts;
 * default one each), OUT (file for the raw results as JSON).
 *
 * Each student signs in once, then repeats: read the menu, sometimes place an
 * order, check their orders, pausing between steps. Staff move every order to
 * Collected a few seconds per step.
 */
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');

// The default connect attempt time is shorter than one round trip from Bhutan.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const REGION = 'us-east-1';
const num = (name, fallback) => Number(process.env[name] ?? fallback);
const USERS = num('USERS', 100);
const ACCOUNTS = Math.min(num('ACCOUNTS', USERS), USERS);
const STAFF = 3;
const STAFF_WORKERS = 12;
const DURATION = num('DURATION', 300);
const RAMP = num('RAMP', 30);
const THINK_MIN = num('THINK_MIN', 3);
const THINK_MAX = num('THINK_MAX', 7);
const ORDER_CHANCE = num('ORDER_CHANCE', 0.3);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const between = (a, b) => a + Math.random() * (b - a);
const student = (i) => `cafe.load.${String(i).padStart(3, '0')}@example.com`;
const staffer = (i) => `cafe.load.staff.${i}@example.com`;

function aws(args, input) {
  return new Promise((resolve, reject) => {
    if (input === undefined) {
      execFile('aws', [...args, '--region', REGION, '--output', 'json'], { maxBuffer: 20e6 }, (err, out, errOut) => {
        if (err) return reject(new Error(errOut.trim()));
        resolve(out.trim() ? JSON.parse(out) : null);
      });
      return;
    }
    // The password is read from stdin, so it never appears on a command line.
    const child = spawn('aws', [...args, '--region', REGION], { stdio: ['pipe', 'ignore', 'pipe'] });
    let errOut = '';
    child.stderr.on('data', (d) => { errOut += d; });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(errOut.trim()))));
    child.stdin.end(input);
  });
}
const exported = (name) => aws(['cloudformation', 'list-exports', '--query', `Exports[?Name=='${name}'].Value | [0]`]);
const password = () => {
  if (!process.env.LOAD_PASSWORD) throw new Error('set LOAD_PASSWORD');
  return process.env.LOAD_PASSWORD;
};

async function inParallel(items, limit, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

async function setup() {
  const pool = await exported('cafe-user-pool-id');
  const secret = password();
  const wanted = [
    ...Array.from({ length: ACCOUNTS }, (_, i) => [student(i + 1), 'student']),
    ...Array.from({ length: STAFF }, (_, i) => [staffer(i + 1), 'staff']),
  ];
  let done = 0;
  await inParallel(wanted, 8, async ([email, group]) => {
    const base = ['--user-pool-id', pool, '--username', email];
    try {
      await aws(['cognito-idp', 'admin-create-user', ...base, '--message-action', 'SUPPRESS',
        '--user-attributes', `Name=email,Value=${email}`, 'Name=email_verified,Value=true']);
    } catch (err) {
      if (!err.message.includes('UsernameExistsException')) throw err;
    }
    await aws(['cognito-idp', 'admin-set-user-password', ...base, '--permanent', '--password', 'file:///dev/stdin'], secret);
    await aws(['cognito-idp', 'admin-add-user-to-group', ...base, '--group-name', group]);
    done += 1;
    if (done % 20 === 0 || done === wanted.length) console.log(`${done}/${wanted.length} users ready`);
  });
}

async function cleanup() {
  const pool = await exported('cafe-user-pool-id');
  const found = await aws(['cognito-idp', 'list-users', '--user-pool-id', pool,
    '--filter', 'email ^= "cafe.load."', '--query', 'Users[].Username']);
  await inParallel(found, 8, (name) => aws(['cognito-idp', 'admin-delete-user', '--user-pool-id', pool, '--username', name]));
  const left = await aws(['cognito-idp', 'list-users', '--user-pool-id', pool,
    '--filter', 'email ^= "cafe.load."', '--query', 'length(Users)']);
  console.log(`deleted ${found.length} load test users, ${left} left`);
}

async function taskCounts() {
  const data = await aws(['ecs', 'describe-services', '--cluster', 'cafe-cluster',
    '--services', 'cafe-menu-service', 'cafe-order-service']);
  const by = Object.fromEntries(data.services.map((s) => [s.serviceName.split('-')[1], s]));
  const pick = (s) => ({ desired: s.desiredCount, running: s.runningCount });
  return { at: new Date().toISOString(), menu: pick(by.menu), order: pick(by.order) };
}
const countsLine = (c) => `${c.at.slice(11, 19)}  menu desired ${c.menu.desired} running ${c.menu.running}   order desired ${c.order.desired} running ${c.order.running}`;

async function watch() {
  const end = Date.now() + num('WATCH_MINUTES', 40) * 60_000;
  let last = '';
  while (Date.now() < end) {
    const c = await taskCounts();
    const line = countsLine(c);
    if (line.slice(8) !== last) console.log(line);
    last = line.slice(8);
    if ([c.menu, c.order].every((s) => s.desired === 1 && s.running === 1)) {
      console.log(`${c.at.slice(11, 19)}  both services are back at 1 task`);
      return;
    }
    await sleep(30);
  }
  throw new Error('the services did not return to 1 task in time');
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null;
}
function stats(list) {
  const ms = list.map((r) => r.ms).sort((a, b) => a - b);
  const count = (test) => list.filter(test).length;
  return {
    requests: list.length,
    ok: count((r) => r.status >= 200 && r.status < 300),
    throttled429: count((r) => r.status === 429),
    conflict409: count((r) => r.status === 409),
    server5xx: count((r) => r.status >= 500),
    network: count((r) => r.status === 0),
    other4xx: count((r) => r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 409),
    p50: percentile(ms, 50), p95: percentile(ms, 95), p99: percentile(ms, 99), max: ms.at(-1) ?? null,
  };
}

async function run() {
  const [url, clientId] = [await exported('cafe-cloudfront-url'), await exported('cafe-user-pool-client-id')];
  const secret = password();
  const results = [];
  const signIns = [];
  const queue = [];
  const tokens = new Map();
  const started = Date.now();
  const end = started + DURATION * 1000;
  let placed = 0;
  let collected = 0;

  async function signIn(email) {
    for (let attempt = 1; ; attempt += 1) {
      const t = Date.now();
      const res = await fetch(`https://cognito-idp.${REGION}.amazonaws.com/`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' },
        body: JSON.stringify({ ClientId: clientId, AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: email, PASSWORD: secret } }),
        signal: AbortSignal.timeout(20_000),
      }).catch(() => null);
      const data = res && await res.json().catch(() => null);
      if (data?.AuthenticationResult) {
        signIns.push({ ms: Date.now() - t, attempts: attempt });
        return data.AuthenticationResult.IdToken;
      }
      if (attempt >= 5) throw new Error(`sign-in failed: ${data?.__type ?? 'network'}`);
      await sleep(attempt);
    }
  }

  async function call(token, route, method, path, body) {
    const at = Date.now();
    let status = 0;
    let data = null;
    try {
      const res = await fetch(`${url}/api${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      data = await res.json().catch(() => null);
    } catch { /* counted as a network error */ }
    // Requests after the end (staff finishing off) are not part of the result.
    if (at < end) results.push({ route, status, ms: Date.now() - at, t: (at - started) / 1000 });
    return { status, data };
  }

  async function studentLoop(i) {
    await sleep((RAMP * i) / USERS);
    // One sign-in per account, shared by the virtual users that use it.
    const email = student((i % ACCOUNTS) + 1);
    if (!tokens.has(email)) tokens.set(email, signIn(email));
    const token = await tokens.get(email);
    let open = 0;
    const think = () => sleep(between(THINK_MIN, THINK_MAX));
    while (Date.now() < end) {
      const menu = await call(token, 'GET /menu', 'GET', '/menu');
      const available = (menu.data?.items ?? []).filter((m) => m.available);
      await think();
      if (Date.now() >= end) break;
      if (open < 3 && available.length && Math.random() < ORDER_CHANCE) {
        const item = available[Math.floor(Math.random() * available.length)];
        const res = await call(token, 'POST /orders', 'POST', '/orders', { items: [{ itemId: item.itemId, qty: 1 }] });
        if (res.status === 201 && res.data) {
          placed += 1;
          open += 1;
          queue.push({ orderId: res.data.orderId, steps: ['Preparing', 'Ready', 'Collected'], due: Date.now() + between(3, 8) * 1000 });
        }
        await think();
      }
      if (Date.now() >= end) break;
      const mine = await call(token, 'GET /orders/mine', 'GET', '/orders/mine');
      // A response cut off on the way has a status but no body.
      if (mine.data?.orders) open = mine.data.orders.filter((o) => o.status !== 'Collected').length;
      await think();
    }
  }

  async function staffWorker(tokens, n) {
    const token = tokens[n % tokens.length];
    for (;;) {
      const i = queue.findIndex((o) => o.due <= Date.now());
      if (i === -1) {
        if (Date.now() > end && queue.length === 0) return;
        await sleep(0.2);
        continue;
      }
      const [order] = queue.splice(i, 1);
      const next = order.steps[0];
      const res = await call(token, 'PATCH /orders/{id}/status', 'PATCH', `/orders/${order.orderId}/status`, { status: next });
      // 409 means an earlier try already moved it.
      if (res.status === 200 || res.status === 409) order.steps.shift();
      if (next === 'Collected' && !order.steps.length) collected += 1;
      if (order.steps.length) {
        // Hurry after the end so that no order is left open.
        order.due = Date.now() + (Date.now() > end ? 300 : between(4, 10) * 1000);
        queue.push(order);
      }
    }
  }

  console.log(`Load test of ${url} at ${new Date().toISOString()}`);
  console.log(`${USERS} students (${ACCOUNTS} accounts) and ${STAFF} staff, ${DURATION} s, ramp ${RAMP} s, think ${THINK_MIN} to ${THINK_MAX} s, order chance ${ORDER_CHANCE}`);
  const staffTokens = [];
  for (let i = 1; i <= STAFF; i += 1) staffTokens.push(await signIn(staffer(i)));
  signIns.length = 0;

  const timeline = [];
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      try {
        const c = await taskCounts();
        timeline.push(c);
        console.log(`${countsLine(c)}   requests so far ${results.length}`);
      } catch { /* try again */ }
      await sleep(15);
    }
  })();

  const students = Array.from({ length: USERS }, (_, i) => studentLoop(i).catch((err) => {
    console.log(`user ${i + 1} stopped: ${err.message}`);
    return 'failed';
  }));
  const staff = Array.from({ length: STAFF_WORKERS }, (_, n) => staffWorker(staffTokens, n));
  const outcomes = await Promise.all(students);
  await Promise.all(staff);
  sampling = false;
  await sampler;

  const routes = [...new Set(results.map((r) => r.route))].sort();
  const summary = {
    started: new Date(started).toISOString(),
    settings: { USERS, ACCOUNTS, DURATION, RAMP, THINK_MIN, THINK_MAX, ORDER_CHANCE },
    signIns: { succeeded: signIns.length, failedUsers: outcomes.filter((o) => o === 'failed').length, ...(() => {
      const ms = signIns.map((s) => s.ms).sort((a, b) => a - b);
      return { p50: percentile(ms, 50), p95: percentile(ms, 95), retried: signIns.filter((s) => s.attempts > 1).length };
    })() },
    all: stats(results),
    afterRamp: stats(results.filter((r) => r.t >= RAMP)),
    routes: Object.fromEntries(routes.map((name) => [name, stats(results.filter((r) => r.route === name))])),
    every30s: Array.from({ length: Math.ceil(DURATION / 30) }, (_, i) => {
      const s = stats(results.filter((r) => r.t >= i * 30 && r.t < (i + 1) * 30));
      return { from: i * 30, perSecond: Math.round(s.requests / 30), p95: s.p95, throttled429: s.throttled429, errors: s.server5xx + s.network + s.other4xx };
    }),
    orders: { placed, collected },
    peakTasks: { menu: Math.max(...timeline.map((c) => c.menu.running)), order: Math.max(...timeline.map((c) => c.order.running)) },
  };
  const a = summary.all;
  summary.errorRatePercent = Number((((a.server5xx + a.network + a.other4xx) / a.requests) * 100).toFixed(3));

  console.log('\n== Results (milliseconds, measured on this machine)');
  console.table({ 'all requests': summary.all, 'after ramp-up': summary.afterRamp, ...summary.routes });
  console.log('== Every 30 seconds');
  console.table(summary.every30s);
  console.log(`sign-ins: ${JSON.stringify(summary.signIns)}`);
  console.log(`orders: placed ${placed}, taken to Collected ${collected}`);
  console.log(`error rate (5xx, network and unexpected 4xx): ${summary.errorRatePercent}%`);
  console.log(`429 throttled: ${a.throttled429} of ${a.requests}`);
  console.log(`409 refused by the 3 open order rule or a repeated step: ${a.conflict409}`);
  console.log(`most tasks running: menu ${summary.peakTasks.menu}, order ${summary.peakTasks.order}`);
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, `${JSON.stringify({ summary, timeline }, null, 1)}\n`);
}

const modes = { setup, run, watch, cleanup };
const mode = modes[process.argv[2]];
if (!mode) {
  console.error('use: setup, run, watch or cleanup');
  process.exit(1);
}
mode().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
