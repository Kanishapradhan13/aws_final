#!/usr/bin/env node
'use strict';

/**
 * Browser checks for the parts that cannot run locally: Cognito sign-in and the
 * WebSocket client. Cognito, the API and the socket are all faked in the browser,
 * so this proves the page's behaviour, not the AWS services.
 *
 *   node scripts/check-ui-mocked.js
 */
const { chromium } = require('playwright');
const { startDevServer, createChecks } = require('./lib/ui-harness');

const checks = createChecks();
const { check } = checks;
const POLL_MS = 1500;
const CONFIG = {
  apiBase: '/api',
  wsUrl: 'wss://ws.cafe.test/prod',
  pollIntervalMs: POLL_MS,
  cognito: { region: 'us-east-1', userPoolId: 'us-east-1_test', clientId: 'client-1' },
};

let serial = 0;
function jwt(claims, lifetime = 3600) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  serial += 1;
  return `${part({ alg: 'RS256' })}.${part({ ...claims, jti: serial, exp: Math.floor(Date.now() / 1000) + lifetime })}.sig`;
}

const order = (status) => ({
  orderId: 'o1', pickupCode: 'A-007', status, totalNu: 80, createdAt: new Date().toISOString(),
  studentEmail: 's@rub.edu.bt', items: [{ itemId: 'x', name: 'Ema Datshi', qty: 1, priceNu: 80 }],
});

/** A fake backend for one browser page. */
async function fakeBackend(page, { groups, challenge = false, lifetime = 3600 } = {}) {
  const state = { cognito: [], api: [], sockets: [], status: 'Placed', orders: true, idTokens: [] };
  const idToken = () => {
    const token = jwt({ email: 's@rub.edu.bt', sub: 'u1', 'cognito:groups': groups }, lifetime);
    state.idTokens.push(token);
    return token;
  };

  await page.route('**/config.json', (route) => route.fulfill({ json: CONFIG }));
  await page.route('https://cognito-idp.us-east-1.amazonaws.com/', async (route) => {
    const operation = route.request().headers()['x-amz-target'].split('.')[1];
    const body = JSON.parse(route.request().postData());
    state.cognito.push({ operation, body });
    const reply = (json, status = 200) => route.fulfill({ status, contentType: 'application/x-amz-json-1.1', body: JSON.stringify(json) });
    if (operation === 'SignUp' && !body.Username.endsWith('@rub.edu.bt')) {
      return reply({ __type: 'UserLambdaValidationException', message: 'PreSignUp failed with error Sign up needs a college email address ending in @rub.edu.bt.' }, 400);
    }
    if (operation === 'InitiateAuth' && body.AuthFlow === 'USER_PASSWORD_AUTH') {
      if (body.AuthParameters.PASSWORD === 'wrong-password') {
        return reply({ __type: 'NotAuthorizedException', message: 'Incorrect username or password.' }, 400);
      }
      if (challenge) return reply({ ChallengeName: 'NEW_PASSWORD_REQUIRED', Session: 'sess-1' });
    }
    if (['InitiateAuth', 'RespondToAuthChallenge'].includes(operation)) {
      return reply({ AuthenticationResult: {
        IdToken: idToken(), AccessToken: 'ACCESS-TOKEN',
        ...(body.AuthFlow !== 'REFRESH_TOKEN_AUTH' && { RefreshToken: 'refresh-1' }),
      } });
    }
    return reply({});
  });

  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    state.api.push({ path: url.pathname, at: Date.now(), authorization: route.request().headers().authorization });
    if (url.pathname === '/api/menu') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ json: { orders: state.orders ? [order(state.status)] : [] } });
  });

  await page.routeWebSocket(/ws\.cafe\.test/, (ws) => state.sockets.push({ ws, url: ws.url() }));
  return state;
}

async function waitFor(condition, timeout = 8000) {
  const end = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return true;
}

const polls = (state, path, since) => state.api.filter((c) => c.path === path && c.at >= since).length;

async function signIn(page, password = 'Password123!') {
  await page.getByLabel('College email').fill('s@rub.edu.bt');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function run() {
  const server = await startDevServer(Number(process.env.CHECK_PORT || 18435));
  const browser = await chromium.launch();
  const errors = [];
  const open = async (options) => {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const state = await fakeBackend(page, options);
    return { page, state };
  };

  try {
    console.log('== Sign up, confirm and sign in');
    const { page, state } = await open();
    await page.goto(server.url);
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await page.getByLabel('College email').fill('s@gmail.com');
    await page.getByLabel('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.getByRole('alert').getByText(/^Sign up needs a college email/).waitFor();
    check('the sign-up Lambda message is shown without the Cognito prefix', true);
    await page.getByLabel('College email').fill('s@rub.edu.bt');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.getByLabel('Confirmation code').fill('123456');
    await page.getByRole('button', { name: 'Confirm' }).click();
    await page.locator('#app').waitFor();
    const ops = state.cognito.map((c) => c.operation);
    check('SignUp, ConfirmSignUp, InitiateAuth are called in order',
      ops.join() === 'SignUp,SignUp,ConfirmSignUp,InitiateAuth', ops.join());
    check('InitiateAuth uses USER_PASSWORD_AUTH',
      state.cognito.at(-1).body.AuthFlow === 'USER_PASSWORD_AUTH');
    await waitFor(() => state.api.length >= 2);
    check('the API gets the ID token, not the access token',
      state.api.every((c) => c.authorization === `Bearer ${state.idTokens.at(-1)}`));
    const stored = await page.evaluate(() => ({ session: sessionStorage.getItem('cafe.session'), local: localStorage.length }));
    check('tokens are kept in sessionStorage only', stored.session.includes('refresh-1')
      && !stored.session.includes('ACCESS-TOKEN') && stored.local === 0);

    console.log('== WebSocket');
    check('the socket connects with ?token= the ID token', await waitFor(() => state.sockets.length === 1)
      && new URL(state.sockets[0].url).searchParams.get('token') === state.idTokens.at(-1));
    await page.locator('#connection.live').waitFor();
    await page.waitForTimeout(500);
    let since = Date.now();
    await page.waitForTimeout(POLL_MS * 2);
    check('no polling while the socket is up', polls(state, '/api/orders/mine', since) === 0);
    state.status = 'Ready';
    since = Date.now();
    state.sockets[0].ws.send(JSON.stringify({ type: 'order.status', order: order('Ready') }));
    await page.locator('#ready-banner').waitFor({ timeout: 1000 });
    check('a pushed order.status shows the banner without polling', polls(state, '/api/orders/mine', since) === 0,
      `${Date.now() - since} ms`);
    state.sockets[0].ws.send('not json');
    state.sockets[0].ws.send(JSON.stringify({ type: 'order.status', order: order('Preparing') }));
    await page.waitForTimeout(200);
    check('a late older status is ignored', await page.locator('#orders .status').innerText() === 'Ready');
    since = Date.now();
    state.sockets[0].ws.close();
    await page.locator('#connection:not(.live)').waitFor();
    check('polling resumes when the socket drops', await waitFor(() => polls(state, '/api/orders/mine', since) >= 1));
    check('the socket reconnects on its own', await waitFor(() => state.sockets.length === 2));
    await page.locator('#connection.live').waitFor();
    check('the page goes live again', true);

    await page.reload();
    await page.locator('#app').waitFor();
    check('a reload stays signed in', await page.locator('#auth').isHidden());
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    check('sign out clears the session',
      await page.evaluate(() => sessionStorage.getItem('cafe.session')) === null);
    await signIn(page, 'wrong-password');
    await page.getByRole('alert').getByText('Wrong email or password.').waitFor();
    check('a wrong password gives a plain message', true);

    console.log('== Token refresh');
    const short = await open({ lifetime: 30 });
    await short.page.goto(server.url);
    await signIn(short.page);
    check('an expiring ID token is refreshed with REFRESH_TOKEN_AUTH', await waitFor(() => short.state.cognito
      .some((c) => c.body.AuthFlow === 'REFRESH_TOKEN_AUTH' && c.body.AuthParameters.REFRESH_TOKEN === 'refresh-1')));

    console.log('== Staff account created by an admin');
    const chef = await open({ groups: ['staff'], challenge: true });
    chef.state.orders = false;
    await chef.page.goto(`${server.url}/staff.html`);
    await signIn(chef.page);
    await chef.page.getByLabel('Password').waitFor();
    await chef.page.getByRole('heading', { name: 'Choose a new password' }).waitFor();
    await chef.page.getByLabel('Password').fill('NewPassword123!');
    await chef.page.getByRole('button', { name: 'Save password' }).click();
    await chef.page.locator('.board').waitFor();
    check('first sign-in sets a new password', chef.state.cognito.at(-1).operation === 'RespondToAuthChallenge');
    await chef.page.locator('#connection.live').waitFor();
    await chef.page.waitForTimeout(500);
    since = Date.now();
    chef.state.sockets[0].ws.send(JSON.stringify({ type: 'order.created', order: order('Placed') }));
    await chef.page.locator('.column[data-status="Placed"] article', { hasText: 'A-007' }).waitFor({ timeout: 1000 });
    check('a pushed order.created appears on the board without polling', polls(chef.state, '/api/orders', since) === 0);

    check('no uncaught page errors', errors.length === 0, errors.join('; '));
  } finally {
    await browser.close();
    server.stop();
  }
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => { process.exitCode = checks.summary() ? 0 : 1; });
