#!/usr/bin/env node
'use strict';

/**
 * Menu photo upload on the deployed site. Staff add a test item with a photo in a
 * real browser, a student sees it through CloudFront, and the refusals are
 * checked against the API and against S3 itself. The test items and their
 * photos are deleted at the end, also when a check fails. Reads from the
 * environment:
 *   CAFE_URL, STUDENT_EMAIL, STUDENT_PASSWORD, STAFF_EMAIL, STAFF_PASSWORD
 *   EVIDENCE_DIR and STAMP (optional) to save screenshots
 */
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { createChecks } = require('./lib/ui-harness');

// See check-events-aws.js: the default connect attempt time is too short from here.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const env = (name) => {
  if (!process.env[name]) throw new Error(`set ${name}`);
  return process.env[name];
};
const checks = createChecks();
const { check } = checks;
const TWO_MB = 2 * 1024 * 1024;
const PREFIX = 'Upload Test';
const aws = (...args) => execFileSync('aws', [...args, '--region', 'us-east-1', '--output', 'text'], { encoding: 'utf8' }).trim();

async function run() {
  const url = env('CAFE_URL');
  const config = await (await fetch(`${url}/config.json`)).json();
  const bucket = `cafe-menu-images-${aws('sts', 'get-caller-identity', '--query', 'Account')}-us-east-1`;

  const token = async (role) => {
    const res = await fetch(`https://cognito-idp.${config.cognito.region}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' },
      body: JSON.stringify({
        ClientId: config.cognito.clientId,
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: env(`${role}_EMAIL`), PASSWORD: env(`${role}_PASSWORD`) },
      }),
    });
    const data = await res.json();
    if (!data.AuthenticationResult) throw new Error(`sign in failed for ${role}: ${data.message || data.__type}`);
    return data.AuthenticationResult.IdToken;
  };
  const staffToken = await token('STAFF');
  const studentToken = await token('STUDENT');
  const api = async (who, method, route, body) => {
    const res = await fetch(`${url}/api${route}`, {
      method,
      headers: { ...(who && { authorization: `Bearer ${who}` }), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const menu = async () => (await api(staffToken, 'GET', '/menu')).body.items;
  const objects = () => {
    const keys = aws('s3api', 'list-objects-v2', '--bucket', bucket, '--query', 'Contents[].Key');
    return keys === 'None' ? [] : keys.split(/\s+/);
  };
  /** Send bytes to S3 with a signed form, optionally changing a field. */
  const post = async ({ url: target, fields }, bytes, changes = {}, origin = url) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...fields, ...changes })) form.append(name, value);
    form.append('file', new Blob([bytes]));
    const res = await fetch(target, { method: 'POST', headers: { origin }, body: form });
    return { status: res.status, text: await res.text(), cors: res.headers.get('access-control-allow-origin') };
  };

  const before = await menu();
  const objectsBefore = objects();
  console.log(`Testing ${url}`);
  console.log(`before: ${before.length} menu items, ${objectsBefore.length} photo(s) in the bucket`);

  const browser = await chromium.launch();
  const errors = [];
  const blocked = [];
  const shot = async (page, name) => {
    if (!process.env.EVIDENCE_DIR) return;
    const file = `${process.env.STAMP}-${name}.png`;
    await page.screenshot({
      path: path.join(process.env.EVIDENCE_DIR, file),
      mask: [page.locator('#who'), page.getByText(/^\S+@\S+\.\S+$/)],
      maskColor: '#9aa0a6',
    });
    console.log(`      saved ${file}`);
  };
  const open = async (viewport, address, role) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
    await page.goto(address);
    await page.getByLabel('College email').fill(env(`${role}_EMAIL`));
    await page.getByLabel('Password').fill(env(`${role}_PASSWORD`));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('#app').waitFor();
    return page;
  };
  const name = `${PREFIX} ${Date.now().toString().slice(-6)}`;

  try {
    console.log('== Staff add an item with a photo in the browser');
    const staff = await open({ width: 1280, height: 900 }, `${url}/staff.html`, 'STAFF');
    await staff.locator('#menu-admin .admin-item').first().waitFor();
    // A photo from the repository, enlarged so that the page has to shrink it.
    const source = `data:image/jpeg;base64,${require('node:fs').readFileSync(path.join(__dirname, '..', 'frontend', 'images', 'puta.jpg')).toString('base64')}`;
    const big = await staff.evaluate(async (data) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
      canvas.getContext('2d').drawImage(image, 0, 0, 1600, 1200);
      return canvas.toDataURL('image/png').split(',')[1];
    }, source);
    const file = { name: 'dish.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') };
    await staff.getByLabel('Photo (optional)').setInputFiles(file);
    const caption = staff.locator('#photo-preview figcaption');
    await caption.waitFor();
    check('the preview shows the photo resized to 640 wide', /^640 × 480/.test(await caption.innerText()),
      `${Math.round(file.buffer.length / 1024)} KB picked, ${await caption.innerText()}`);
    await staff.getByLabel('Name').fill(name);
    await staff.getByLabel('Price (Nu)', { exact: true }).fill('45');
    await staff.locator('#add-item').scrollIntoViewIfNeeded();
    await shot(staff, 'aws-staff-photo-preview');
    await staff.getByRole('button', { name: 'Add item' }).click();
    await staff.getByText('Item added with its photo').waitFor();
    check('the upload finishes and the page says so', true);
    await shot(staff, 'aws-staff-item-added');
    const item = (await menu()).find((i) => i.name === name);
    check('the item is saved with its imageUrl', item?.imageUrl === `/images/menu/${item?.itemId}.jpg`);
    check('one new object is in the bucket under menu/', objects().includes(`menu/${item.itemId}.jpg`)
      && objects().length === objectsBefore.length + 1);

    console.log('== Student sees it through CloudFront');
    const student = await open({ width: 1280, height: 900 }, url, 'STUDENT');
    const row = student.locator(`#menu [data-item="${item.itemId}"]`);
    const img = row.locator('.thumb img');
    await img.waitFor();
    const size = await img.evaluate(async (n) => { await n.decode(); return [n.naturalWidth, n.naturalHeight]; });
    check('the student menu shows the uploaded photo', await img.getAttribute('src') === item.imageUrl && size[0] === 640, size.join(' × '));
    await row.scrollIntoViewIfNeeded();
    await shot(student, 'aws-student-sees-uploaded-photo');
    const served = await fetch(`${url}${item.imageUrl}`);
    const header = (h) => served.headers.get(h);
    check('CloudFront serves it as a JPEG', served.status === 200 && header('content-type') === 'image/jpeg'
      && /cloudfront/i.test(header('via') || ''), `${served.status} ${header('content-type')}`);
    check('with the same security headers as the site', ['content-security-policy', 'strict-transport-security', 'x-content-type-options']
      .every((h) => header(h) !== null));
    check('and "no-cache", so a new photo is picked up', header('cache-control') === 'no-cache', header('cache-control'));
    const direct = await fetch(`https://${bucket}.s3.us-east-1.amazonaws.com/menu/${item.itemId}.jpg`);
    check('the bucket cannot be read directly', direct.status === 403, String(direct.status));

    console.log('== Refusals by the service');
    const route = `/menu/${item.itemId}/image-upload`;
    const ask = { contentType: 'image/jpeg', size: 1000 };
    const expect = async (what, status, response) => {
      const res = await response;
      check(what, res.status === status, `${res.status} ${res.body?.error?.message || ''}`.trim());
    };
    await expect('a student cannot call the route', 403, api(studentToken, 'POST', route, ask));
    await expect('without a token it is refused', 401, api(null, 'POST', route, ask));
    await expect('an oversize photo is refused', 413, api(staffToken, 'POST', route, { ...ask, size: TWO_MB + 1 }));
    await expect('a wrong type is refused', 400, api(staffToken, 'POST', route, { ...ask, contentType: 'image/gif' }));
    await expect('a missing item gives 404', 404, api(staffToken, 'POST', '/menu/no-such-item/image-upload', ask));
    await expect('an imageUrl pointing elsewhere is refused', 400,
      api(staffToken, 'PUT', `/menu/${item.itemId}`, { name, priceNu: 45, imageUrl: 'https://example.com/x.jpg' }));

    console.log('== Refusals by S3 itself, with a valid signed form');
    const signed = (await api(staffToken, 'POST', route, ask)).body.upload;
    const small = Buffer.alloc(1000, 1);
    const large = await post(signed, Buffer.alloc(TWO_MB + 1, 1));
    check('a file over 2 MB is refused', large.status === 400 && large.text.includes('EntityTooLarge'), String(large.status));
    const type = await post(signed, small, { 'Content-Type': 'text/html' });
    check('a different content type is refused', type.status === 403, String(type.status));
    const key = await post(signed, small, { key: 'menu/other.jpg' });
    check('a different key is refused', key.status === 403, String(key.status));
    const foreign = await post(signed, small, { 'Content-Type': 'text/html' }, 'https://example.com');
    check('another origin is given no CORS permission', foreign.cors === null);
    check('the refused uploads changed nothing', objects().length === objectsBefore.length + 1
      && (await fetch(`${url}${item.imageUrl}`)).headers.get('content-length') !== '1000');

    console.log('== Deleting the item deletes its photo');
    staff.on('dialog', (d) => d.accept());
    const adminRow = staff.locator(`#menu-admin [data-item="${item.itemId}"]`);
    await adminRow.getByRole('button', { name: 'Delete' }).click();
    await adminRow.waitFor({ state: 'detached' });
    check('the item is gone from the menu', !(await menu()).some((i) => i.itemId === item.itemId));
    check('its photo is gone from the bucket', !objects().includes(`menu/${item.itemId}.jpg`));
    await new Promise((r) => setTimeout(r, 3000));
    const gone = await fetch(`${url}${item.imageUrl}`);
    check('and CloudFront no longer serves it', gone.status === 403, String(gone.status));

    check('no uncaught page errors', errors.length === 0, errors.join('; '));
    check('the content security policy blocked nothing', blocked.length === 0, blocked.slice(0, 2).join('; '));
  } finally {
    // Remove only the items this run made.
    for (const left of (await menu()).filter((i) => i.name === name)) {
      await api(staffToken, 'DELETE', `/menu/${left.itemId}`);
      console.log(`      cleaned up ${left.name}`);
    }
    await browser.close();
    const after = await menu();
    check('the menu is as it was before', JSON.stringify(after) === JSON.stringify(before), `${after.length} items`);
    check('the bucket holds what it held before', JSON.stringify(objects()) === JSON.stringify(objectsBefore), `${objects().length} photo(s)`);
  }
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => { process.exitCode = checks.summary() ? 0 : 1; });
