#!/usr/bin/env node
'use strict';

/**
 * Browser checks for the parts that cannot run locally: Cognito sign-in, the
 * WebSocket client and photo upload. Cognito, the API, the socket and the photo
 * bucket are all faked in the browser,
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

const BUCKET_URL = 'https://cafe-menu-images-test.s3.us-east-1.amazonaws.com/';

/** A fake menu and photo bucket on top of fakeBackend (later routes win). */
async function fakeMenu(page, shop) {
  await page.route('**/api/menu**', (route) => {
    const request = route.request();
    const [, , , id, action] = new URL(request.url()).pathname.split('/');
    const body = request.postData() ? JSON.parse(request.postData()) : null;
    shop.calls.push({ method: request.method(), id, action, body });
    if (request.method() === 'GET') return route.fulfill({ json: { items: shop.items } });
    if (request.method() === 'POST' && !id) {
      const item = { itemId: `item-${shop.items.length + 1}`, available: true, ...body };
      shop.items.push(item);
      return route.fulfill({ status: 201, json: { item } });
    }
    if (action === 'image-upload') {
      return route.fulfill({ json: {
        upload: { url: BUCKET_URL, fields: { key: `menu/${id}.jpg`, 'Content-Type': body.contentType, Policy: 'signed' } },
        imageUrl: `/images/menu/${id}.jpg`,
      } });
    }
    const item = shop.items.find((i) => i.itemId === id);
    Object.assign(item, body);
    return route.fulfill({ json: { item } });
  });
  await page.route(`${BUCKET_URL}**`, (route) => {
    shop.uploads.push({ method: route.request().method(), headers: route.request().headers() });
    return route.fulfill({ status: shop.refuse ? 403 : 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await page.route('**/images/menu/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop().replace('.jpg', '');
    if (!shop.photos.has(id)) return route.fulfill({ status: 403, body: 'AccessDenied' });
    return route.fulfill({ contentType: 'image/jpeg', body: shop.photos.get(id) });
  });
}

/** An image made by the browser itself, as a file to pick. */
async function picture(page, type, width, height) {
  const data = await page.evaluate(([t, w, h]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#1F6F78';
    draw.fillRect(0, 0, w, h);
    draw.fillStyle = '#E8A93A';
    draw.arc(w / 2, h / 2, h / 3, 0, 7);
    draw.fill();
    return canvas.toDataURL(t).split(',')[1];
  }, [type, width, height]);
  return { name: `photo.${type.split('/')[1]}`, mimeType: type, buffer: Buffer.from(data, 'base64') };
}

async function checkPhotoUpload(server, open) {
  console.log('== Photo upload');
  const shop = { items: [], calls: [], uploads: [], photos: new Map(), refuse: false };
  const { page, state } = await open({ groups: ['staff'] });
  state.orders = false;
  await fakeMenu(page, shop);
  await page.goto(`${server.url}/staff.html`);
  await signIn(page);
  await page.getByText('Nothing is on the menu yet.').waitFor();
  const file = page.getByLabel('Photo (optional)');
  const add = page.getByRole('button', { name: 'Add item' });
  const alert = page.getByRole('alert');
  const fill = async (name) => {
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Price (Nu)', { exact: true }).fill('45');
  };
  const writes = () => shop.calls.filter((c) => c.method !== 'GET').length;

  await file.setInputFiles({ name: 'a.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await alert.getByText(/Wrong file type/).waitFor();
  check('a wrong file type is refused with a clear message', await file.inputValue() === '' && writes() === 0);
  await file.setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(11 * 1024 * 1024) });
  await alert.getByText(/too large/).waitFor();
  check('a file over 10 MB is refused before resizing', writes() === 0);
  await file.setInputFiles({ name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') });
  await alert.getByText(/could not be read/).waitFor();
  check('a damaged photo is refused', writes() === 0);

  await file.setInputFiles(await picture(page, 'image/png', 1600, 1200));
  const caption = page.locator('#photo-preview figcaption');
  await caption.waitFor();
  const text = await caption.innerText();
  check('the preview shows the photo resized to 640 wide', text.startsWith('640 × 480'), text);
  check('the preview is a JPEG', (await page.locator('#photo-preview img').getAttribute('src')).startsWith('data:image/jpeg'));
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/local-upload-preview.png`, fullPage: true });
  await fill('Photo Dish');
  await add.click();
  await page.getByRole('status').getByText('Item added with its photo').waitFor();
  const steps = shop.calls.filter((c) => c.method !== 'GET').map((c) => c.action || c.method).join();
  check('the item is added, a form is requested, then the item is saved', steps === 'POST,image-upload,PUT', steps);
  const asked = shop.calls.find((c) => c.action === 'image-upload').body;
  check('the JPEG type and size are sent to the service', asked.contentType === 'image/jpeg' && asked.size > 0 && asked.size < 2097152, JSON.stringify(asked));
  check('the photo is POSTed to the bucket without the sign-in token', shop.uploads.length === 1
    && shop.uploads[0].method === 'POST' && !shop.uploads[0].headers.authorization
    && shop.uploads[0].headers['content-type'].startsWith('multipart/form-data'));
  check('the saved item points at its own photo', shop.items[0].imageUrl === '/images/menu/item-1.jpg');
  check('the form and preview are cleared', await file.inputValue() === '' && await page.locator('#photo-preview').isHidden()
    && await page.locator('#photo-status').isHidden());

  shop.refuse = true;
  await file.setInputFiles(await picture(page, 'image/webp', 300, 200));
  await caption.getByText(/^300 × 200/).waitFor();
  check('a small WebP keeps its size', true);
  await fill('Refused Dish');
  await add.click();
  await alert.getByText(/added without its photo/).waitFor();
  check('a failed upload says so, and the item has no photo address', shop.items[1].imageUrl === undefined);

  console.log('== Photos on the student menu');
  shop.items.push({ itemId: 'puta', name: 'Puta', priceNu: 50, available: true, imageUrl: '/images/menu/puta.jpg' });
  const jpeg = await picture(page, 'image/jpeg', 640, 480);
  shop.photos.set('item-1', jpeg.buffer);
  const student = await open();
  await fakeMenu(student.page, shop);
  await student.page.goto(server.url);
  await signIn(student.page);
  const thumb = (id) => student.page.locator(`#menu [data-item="${id}"] .thumb`);
  await thumb('item-1').locator('img').waitFor();
  check('an uploaded photo is shown', await thumb('item-1').locator('img').getAttribute('src') === '/images/menu/item-1.jpg');
  await thumb('puta').locator('img').waitFor();
  check('a missing upload falls back to the bundled photo', await thumb('puta').locator('img').getAttribute('src') === 'images/puta.jpg');
  check('with neither, the drawing stays', await thumb('item-2').locator('svg').count() === 1);
  await thumb('item-1').locator('img').evaluate((img) => img.dispatchEvent(new Event('error')));
  check('an image that errors is replaced by the drawing', await thumb('item-1').locator('svg').count() === 1);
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

    await checkPhotoUpload(server, open);

    check('no uncaught page errors', errors.length === 0, errors.join('; '));
  } finally {
    await browser.close();
    server.stop();
  }
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => { process.exitCode = checks.summary() ? 0 : 1; });
