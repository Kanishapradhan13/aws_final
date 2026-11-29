#!/usr/bin/env node
'use strict';

/**
 * Phase A checkpoint in a real browser: runs the local stack, places an order as
 * a student, moves it to Ready as staff, and checks that the student's banner
 * appears through polling. Screenshots and a log go to docs/evidence/phase-a/.
 *
 *   node scripts/capture-ui-evidence.js
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startDevServer, createChecks } = require('./lib/ui-harness');
const { pollIntervalMs } = require('../frontend/config.local.json');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'evidence', 'phase-a');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + 'Z';
const lines = [];
const log = (line) => { lines.push(line); console.log(line); };
const checks = createChecks(log);
const { check } = checks;

const compose = (...args) => execFileSync('docker', ['compose', ...args], { cwd: ROOT, stdio: 'inherit' });

/** Record beeps and notifications, and let the script pretend the tab is hidden. */
function observeAlerts() {
  window.__beeps = 0;
  window.__notifications = [];
  window.__hidden = false;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) { window.__beeps += 1; return start.apply(this, args); };
  window.Notification = class {
    static permission = 'granted';
    static requestPermission() { return Promise.resolve('granted'); }
    constructor(title, options) { window.__notifications.push({ title, ...options }); }
  };
  Object.defineProperty(Document.prototype, 'hidden', { get: () => window.__hidden });
}

async function signIn(page, url, name, role) {
  await page.goto(url);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Role').selectOption(role);
  await page.getByRole('button', { name: 'Continue' }).click();
}

const noSideScroll = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function shot(page, name) {
  const file = `${stamp}-${name}.png`;
  // Scroll to the top so the sticky banner sits in its natural place.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  log(`      saved ${file}`);
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  log(`UI checkpoint on the local stack, ${stamp}`);
  log(`commit ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim()}, poll interval ${pollIntervalMs} ms`);
  compose('up', '--build', '-d', '--wait', 'menu-service', 'order-service');
  compose('exec', '-T', 'menu-service', 'node', 'scripts/seed-menu.js');

  const server = await startDevServer(Number(process.env.EVIDENCE_PORT || 18434));
  const browser = await chromium.launch();
  const pageErrors = [];
  try {
    const open = async (viewport) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err.message));
      return page;
    };
    const student = await open({ width: 390, height: 844 });
    await student.addInitScript(observeAlerts);
    const staff = await open({ width: 1280, height: 900 });
    staff.on('dialog', (dialog) => dialog.accept());

    log('== Staff marks an item sold out');
    await signIn(staff, `${server.url}/staff.html`, 'Counter', 'staff');
    const adminRow = (id) => staff.locator(`#menu-admin [data-item="${id}"]`);
    await adminRow('puta').getByRole('button', { name: 'Mark sold out' }).click();
    await adminRow('puta').getByText('Sold out', { exact: true }).waitFor();

    log('== Student menu');
    await signIn(student, server.url, `Pema ${stamp.slice(-7, -1)}`, 'student');
    const item = (id) => student.locator(`#menu [data-item="${id}"]`);
    await item('ema-datshi-rice').waitFor();
    check('menu shows prices in Nu', (await item('ema-datshi-rice').innerText()).includes('Nu 80'));
    check('sold-out item cannot be added', await item('puta').getByRole('button').isDisabled());
    check('student has no staff link', await student.locator('#staff-link').isHidden());
    await student.getByText('You have no orders yet.').waitFor();
    check('empty states are shown', await student.getByText('Your cart is empty.').isVisible());
    check('mobile page has no sideways scroll', await noSideScroll(student));
    await shot(student, 'ui-student-menu-with-prices-and-sold-out');

    log('== Student places an order');
    await item('ema-datshi-rice').getByRole('button').click();
    await item('ema-datshi-rice').getByRole('button').click();
    await item('suja').getByRole('button').click();
    check('cart total is 2 x 80 + 20', (await student.locator('#cart .total').innerText()).includes('Nu 180'));
    await student.getByRole('button', { name: /Place order/ }).click();
    const bigCode = student.locator('#new-order .code');
    await bigCode.waitFor();
    check('the cart is empty as soon as the ticket shows', await student.locator('#cart .cart-line').count() === 0);
    const code = await bigCode.innerText();
    check('pickup code is shown', /^A-\d{3,}$/.test(code), code);
    const size = await bigCode.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    check('pickup code is large', size >= 56, `${size}px`);
    // The newest order is on the ticket; later it is in the list.
    const mine = student.locator('#new-order, #orders article', { hasText: code });
    const listed = student.locator('#orders article', { hasText: code });
    await mine.getByText('Placed', { exact: true }).waitFor();
    await student.getByText('Your new order is on the pickup ticket.').waitFor();
    check('the new order is shown once, on the ticket', await listed.count() === 0);
    await shot(student, 'ui-student-order-placed-with-pickup-code');

    log('== Staff board');
    const card = (status) => staff.locator(`.column[data-status="${status}"] article`, { hasText: code });
    await card('Placed').waitFor({ timeout: pollIntervalMs + 3000 });
    check('new order reaches the open staff board by polling', true);
    await shot(staff, 'ui-staff-board-new-order');
    await card('Placed').getByRole('button', { name: 'Start preparing' }).click();
    await card('Preparing').waitFor();
    check('staff moves the order to Preparing', true);
    await mine.getByText('Preparing', { exact: true }).waitFor({ timeout: pollIntervalMs + 3000 });
    check('banner stays hidden before Ready', await student.locator('#ready-banner').isHidden());

    log('== Ready, seen by the student through polling');
    await student.evaluate(() => { window.__hidden = true; });
    const clicked = Date.now();
    await card('Preparing').getByRole('button', { name: 'Mark ready' }).click();
    const banner = student.locator('#ready-banner');
    await banner.waitFor({ timeout: pollIntervalMs + 3000 });
    const waited = Date.now() - clicked;
    // One second of slack covers the request itself and drawing the page.
    check('green banner appears within the polling interval', waited <= pollIntervalMs + 1000,
      `${waited} ms after the staff click`);
    check('banner names the pickup code', (await banner.innerText()).includes(code));
    const colour = await banner.evaluate((n) => getComputedStyle(n).backgroundColor);
    check('banner is green', colour === 'rgb(23, 112, 58)', colour);
    await mine.getByText('Ready', { exact: true }).waitFor();
    await student.waitForTimeout(pollIntervalMs + 500);
    const alerts = await student.evaluate(() => ({ beeps: window.__beeps, notes: window.__notifications }));
    check('beep plays once (two tones)', alerts.beeps === 2, `${alerts.beeps} tones`);
    check('one browser notification while the tab is hidden',
      alerts.notes.length === 1 && alerts.notes[0].body.includes(code), `${alerts.notes.length}`);
    await student.evaluate(() => { window.__hidden = false; });
    await shot(student, 'ui-student-ready-banner-through-polling');
    await shot(staff, 'ui-staff-board-order-ready');

    await student.reload();
    await student.locator('#ready-banner').waitFor();
    check('reload keeps the sign-in and shows the banner again', true);

    log('== Collected');
    await card('Ready').getByRole('button', { name: 'Mark collected' }).click();
    await card('Ready').waitFor({ state: 'detached' });
    check('collected order leaves the board', true);
    await mine.getByText('Collected', { exact: true }).waitFor({ timeout: pollIntervalMs + 3000 });
    check('banner clears after collection', await student.locator('#ready-banner').isHidden());
    check('the collected order moves from the ticket to the list',
      await listed.count() === 1 && await student.locator('#new-order').isHidden());

    log('== Menu management and escaping');
    const nasty = `<img src=x onerror="window.__xss=1">${stamp}`;
    await staff.getByLabel('Name').fill(nasty);
    await staff.getByLabel('Price (Nu)', { exact: true }).fill('45');
    await staff.getByRole('button', { name: 'Add item' }).click();
    const added = staff.locator('#menu-admin .admin-item', { hasText: nasty });
    await added.waitFor();
    check('staff can add an item', true);
    await student.reload();
    await student.locator('#menu .item', { hasText: nasty }).waitFor();
    const injected = async (page) => page.evaluate(
      // Menu photos from images/ are the only pictures the pages add themselves.
      () => Boolean(window.__xss) || document.querySelectorAll('main img:not([src^="images/"]):not(#photo-preview img)').length > 0);
    check('markup in a name is shown as text', !(await injected(student)) && !(await injected(staff)));
    await added.getByRole('spinbutton').fill('55');
    await added.getByRole('button', { name: 'Save price' }).click();
    await added.getByText('Nu 55').waitFor();
    check('staff can change a price', true);
    await added.getByRole('button', { name: 'Mark sold out' }).click();
    await added.getByRole('button', { name: 'Mark available' }).waitFor();
    check('staff can mark an item sold out', true);
    await added.getByRole('button', { name: 'Delete' }).click();
    await added.waitFor({ state: 'detached' });
    check('staff can delete an item', true);
    await adminRow('puta').getByRole('button', { name: 'Mark available' }).click();
    await adminRow('puta').getByRole('button', { name: 'Mark sold out' }).waitFor();

    log('== Access');
    const other = await open({ width: 390, height: 844 });
    await signIn(other, `${server.url}/staff.html`, 'Visitor', 'student');
    await other.getByRole('heading', { name: 'Staff only' }).waitFor();
    check('a student sees Staff only on the staff page', await other.locator('#app').isHidden());
    check('no uncaught page errors', pageErrors.length === 0, pageErrors.join('; '));
  } finally {
    await browser.close();
    server.stop();
  }
}

run()
  .catch((err) => check('script completed', false, err.message.split('\n')[0]))
  .finally(() => {
    const ok = checks.summary();
    fs.writeFileSync(path.join(OUT, `${stamp}-ui-checkpoint-log.txt`), `${lines.join('\n')}\n`);
    process.exitCode = ok ? 0 : 1;
  });
